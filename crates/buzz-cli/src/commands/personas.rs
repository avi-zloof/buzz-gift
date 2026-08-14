//! `buzz personas` — create, list, get, and delete kind:30175 agent
//! definitions.
//!
//! A persona is the reusable definition (prompt, runtime, model, behavioral
//! defaults) an agent instance is spawned from. Publishing one here makes it
//! available to the owner's Buzz Desktop; it does NOT start an agent. Launching
//! a running agent mints key material and a NIP-OA auth tag, which stays a
//! Desktop-only operation.

use buzz_core::kind::{KIND_PERSONA, KIND_TEAM};
use buzz_sdk::agent_definitions::{
    build_persona_delete, build_persona_event, event_d_tag, normalize_d_tag,
    persona_content_from_event, team_content_from_event, PersonaEventContent,
};
use buzz_sdk::definition_validation::validate_agent_definition_text;

use super::definitions::{
    fetch_head, list_owned, print_event_json, print_write_response, publish_definition,
    read_body_file, read_snapshot,
};
use crate::client::BuzzClient;
use crate::error::CliError;
use crate::validate::sdk_err;
use crate::{PersonaCreateArgs, PersonasCmd};

/// Snapshot envelope written by Buzz Desktop's single-agent export.
const AGENT_SNAPSHOT_FORMAT: &str = "buzz-agent-snapshot";

/// Longest inline SVG avatar Buzz Desktop renders off a persona head.
const MAX_INLINE_SVG_LEN: usize = 8 * 1024;

/// Longest inline raster avatar Buzz Desktop renders off a persona head.
const MAX_INLINE_RASTER_LEN: usize = 256 * 1024;

/// Relay ceiling on event content, mirroring `MAX_EVENT_CONTENT_BYTES` in
/// `buzz-relay`'s ingest path.
const MAX_EVENT_CONTENT_LEN: usize = 256 * 1024;

/// Raster MIME types that survive both a Blossom upload and Desktop's inline
/// avatar reader.
const AVATAR_RASTER_MIMES: &[&str] = &["image/png", "image/jpeg", "image/gif", "image/webp"];

/// What to do with an avatar before publishing the persona.
#[derive(Debug)]
enum AvatarPlan {
    /// Carry this value in the event verbatim.
    Publish(String),
    /// Send these bytes to media storage; the returned URL is what publishes.
    Upload(Vec<u8>),
}

/// Decide how `value` reaches the persona event, given the content bytes still
/// available under the relay's cap.
///
/// Buzz Desktop renders a bounded inline avatar directly off a persona head, so
/// a small image is carried as-is rather than paying an upload round trip. Past
/// either that bound or `inline_budget`, a raster is uploaded and the event
/// carries the URL instead.
fn plan_avatar(value: &str, inline_budget: usize) -> Result<AvatarPlan, CliError> {
    let Some(rest) = value.strip_prefix("data:") else {
        // A plain URL is already the by-reference shape; nothing to decide.
        return Ok(AvatarPlan::Publish(value.to_owned()));
    };

    // Emoji avatars are percent-encoded SVG rather than base64. They are
    // self-contained and tiny, but SVG is not an uploadable Blossom type, so an
    // oversized one has no fallback path.
    if rest.starts_with("image/svg+xml,") {
        if value.len() > MAX_INLINE_SVG_LEN.min(inline_budget) {
            return Err(CliError::Usage(format!(
                "SVG avatar is too large to publish ({} bytes, max {MAX_INLINE_SVG_LEN}); \
                 supply a raster image instead",
                value.len()
            )));
        }
        return Ok(AvatarPlan::Publish(value.to_owned()));
    }

    let mime = rest.split(';').next().unwrap_or_default();
    let Some(payload) = rest.strip_prefix(&format!("{mime};base64,")) else {
        return Err(CliError::Usage(format!(
            "unsupported avatar data URL: expected `data:<image mime>;base64,…` or \
             `data:image/svg+xml,…`, got '{}…'",
            value.chars().take(32).collect::<String>()
        )));
    };
    if !AVATAR_RASTER_MIMES.contains(&mime) {
        return Err(CliError::Usage(format!(
            "unsupported avatar type '{mime}' (expected one of {})",
            AVATAR_RASTER_MIMES.join(", ")
        )));
    }

    // Decode before deciding, even when the value would fit inline: Desktop
    // renders an inline avatar by base64-decoding it, so publishing one that
    // does not decode reports success and leaves a persona with a broken image.
    let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, payload)
        .map_err(|e| CliError::Usage(format!("avatar data URL is not valid base64: {e}")))?;

    if value.len() <= MAX_INLINE_RASTER_LEN.min(inline_budget) {
        return Ok(AvatarPlan::Publish(value.to_owned()));
    }
    Ok(AvatarPlan::Upload(bytes))
}

/// Name the fix for an upload the media validator refuses.
///
/// Media storage rejects images carrying metadata — EXIF, colour profiles,
/// comments — because they are an identity channel. Desktop strips that before
/// uploading; this CLI does not, so the bare relay 422 is the user's first hint
/// and it says nothing about what to do. Anything else passes through.
fn explain_upload(err: CliError) -> CliError {
    if !err.to_string().contains("metadata") {
        return err;
    }
    CliError::Usage(format!(
        "{err}\n\
         The avatar carries metadata (EXIF, a colour profile, or comments), which \
         media storage refuses. Re-export it without metadata, or pass \
         --avatar-url with an already-hosted image."
    ))
}

/// Replace `content.avatar_url` with a published URL when the value cannot ride
/// along inside the event.
///
/// The budget is whatever the relay's content cap leaves after the rest of the
/// definition, so a long system prompt pushes a borderline avatar to an upload
/// rather than to a rejected write.
async fn finalize_avatar(
    client: &BuzzClient,
    content: &mut PersonaEventContent,
) -> Result<(), CliError> {
    let Some(value) = content.avatar_url.clone() else {
        return Ok(());
    };
    let without_avatar = {
        let mut probe = content.clone();
        probe.avatar_url = None;
        serde_json::to_string(&probe).map(|s| s.len()).unwrap_or(0)
    };
    let budget = MAX_EVENT_CONTENT_LEN.saturating_sub(without_avatar + 64);

    match plan_avatar(&value, budget)? {
        AvatarPlan::Publish(v) => content.avatar_url = Some(v),
        AvatarPlan::Upload(bytes) => {
            eprintln!(
                "note: avatar is {} bytes, past what a persona event carries inline — uploading",
                bytes.len()
            );
            let blob = client.upload_bytes(bytes).await.map_err(explain_upload)?;
            content.avatar_url = Some(blob.url);
        }
    }
    Ok(())
}

/// Read a local image into the data URL form the avatar planner consumes.
fn avatar_file_to_data_url(path: &str) -> Result<String, CliError> {
    let bytes = std::fs::read(path)
        .map_err(|e| CliError::Usage(format!("cannot read avatar file '{path}': {e}")))?;
    let mime = infer::get(&bytes)
        .map(|t| t.mime_type().to_string())
        .ok_or_else(|| CliError::Usage(format!("cannot determine image type of '{path}'")))?;
    if !AVATAR_RASTER_MIMES.contains(&mime.as_str()) {
        return Err(CliError::Usage(format!(
            "'{path}' is {mime}; avatars must be one of {}",
            AVATAR_RASTER_MIMES.join(", ")
        )));
    }
    Ok(format!(
        "data:{mime};base64,{}",
        base64::Engine::encode(&base64::engine::general_purpose::STANDARD, &bytes)
    ))
}

pub async fn dispatch(cmd: PersonasCmd, client: &BuzzClient) -> Result<(), CliError> {
    match cmd {
        PersonasCmd::Create(args) => cmd_create(client, args).await,
        PersonasCmd::List { json } => cmd_list(client, json).await,
        PersonasCmd::Get { slug, json } => cmd_get(client, &slug, json).await,
        PersonasCmd::Delete { slug } => cmd_delete(client, &slug).await,
    }
}

/// Resolve `--from` and the individual flags into a slug plus content body.
///
/// Flags win over the file so a snapshot can be published under a different
/// name or backbone without editing it.
fn resolve_create(args: &PersonaCreateArgs) -> Result<(String, PersonaEventContent), CliError> {
    let mut content = PersonaEventContent {
        display_name: String::new(),
        system_prompt: None,
        avatar_url: None,
        runtime: None,
        model: None,
        provider: None,
        name_pool: Vec::new(),
        respond_to: None,
        respond_to_allowlist: Vec::new(),
        parallelism: None,
    };
    let mut slug_from_file = None;

    if let Some(path) = &args.from {
        let snapshot = read_snapshot(path, AGENT_SNAPSHOT_FORMAT)?;
        let def = snapshot.get("definition").ok_or_else(|| {
            CliError::Usage(format!("'{path}' has no `definition` object to publish"))
        })?;
        let str_field = |k: &str| def.get(k).and_then(|v| v.as_str()).map(str::to_owned);

        let name = str_field("name")
            .ok_or_else(|| CliError::Usage(format!("'{path}' definition is missing `name`")))?;
        slug_from_file = Some(name.clone());
        content.display_name = name.clone();
        content.system_prompt = str_field("systemPrompt");
        content.runtime = str_field("runtime");
        content.model = str_field("model");
        content.provider = str_field("provider");

        // `allowlist` mode is only usable with a non-empty list: Desktop rejects
        // an empty one at instance mint, so publishing the mode without the
        // pubkeys yields a persona no agent can ever be minted from. Carry the
        // list across, and refuse rather than silently strip it.
        content.respond_to = str_field("respondTo");
        content.respond_to_allowlist = def
            .get("respondToAllowlist")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default();
        match content.respond_to.as_deref() {
            Some("allowlist") if content.respond_to_allowlist.is_empty() => {
                return Err(CliError::Usage(format!(
                    "'{path}' sets respondTo=allowlist but has no `respondToAllowlist` \
                     pubkeys; Buzz Desktop cannot mint an agent from that persona"
                )));
            }
            Some(mode) if !matches!(mode, "owner-only" | "anyone" | "allowlist") => {
                return Err(CliError::Usage(format!(
                    "'{path}' has unknown respondTo '{mode}' \
                     (expected owner-only, anyone, or allowlist)"
                )));
            }
            _ => {}
        }
        content.parallelism = def
            .get("parallelism")
            .and_then(|v| v.as_u64())
            .map(|v| v as u32);
        content.name_pool = def
            .get("namePool")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_else(|| vec![name]);

        // Desktop exports the avatar either by reference or inlined as a data
        // URL, depending on size. Both are shapes a persona event can carry —
        // `finalize_avatar` uploads the inline form only when it is too big to
        // ride along — so take whichever the export used.
        let profile = snapshot.get("profile");
        content.avatar_url = profile
            .and_then(|p| p.get("avatarUrl"))
            .and_then(|v| v.as_str())
            .or_else(|| {
                profile
                    .and_then(|p| p.get("avatarDataUrl"))
                    .and_then(|v| v.as_str())
            })
            .map(str::to_owned);
    }

    // Explicit flags override anything the file supplied.
    if let Some(v) = &args.display_name {
        content.display_name = v.clone();
    }
    if let Some(v) = &args.runtime {
        content.runtime = Some(v.clone());
    }
    if let Some(v) = &args.model {
        content.model = Some(v.clone());
    }
    if let Some(v) = &args.provider {
        content.provider = Some(v.clone());
    }
    match (&args.avatar, &args.avatar_url) {
        (Some(_), Some(_)) => {
            return Err(CliError::Usage(
                "--avatar and --avatar-url are mutually exclusive".into(),
            ))
        }
        (Some(path), None) => content.avatar_url = Some(avatar_file_to_data_url(path)?),
        (None, Some(v)) => content.avatar_url = Some(v.clone()),
        (None, None) => {}
    }
    if let Some(v) = args.respond_to {
        content.respond_to = Some(v.to_wire());
    }
    if let Some(v) = args.parallelism {
        content.parallelism = Some(v);
    }
    match (&args.prompt, &args.prompt_file) {
        (Some(_), Some(_)) => {
            return Err(CliError::Usage(
                "--prompt and --prompt-file are mutually exclusive".into(),
            ))
        }
        (Some(p), None) => content.system_prompt = Some(p.clone()),
        (None, Some(path)) => content.system_prompt = Some(read_body_file(path, "prompt")?),
        (None, None) => {}
    }

    if content.display_name.trim().is_empty() {
        return Err(CliError::Usage(
            "--display-name is required (or supply --from with a definition name)".into(),
        ));
    }
    // Same gate Buzz Desktop applies before it will mint an agent. Publishing
    // past it produces a definition that lands on the relay and then fails to
    // launch, which reads as a Desktop bug rather than a bad definition.
    validate_agent_definition_text(
        &content.display_name,
        content.system_prompt.as_deref().unwrap_or_default(),
    )
    .map_err(CliError::Usage)?;
    if content.name_pool.is_empty() {
        content.name_pool = vec![content.display_name.clone()];
    }

    let raw_slug = args
        .slug
        .clone()
        .or(slug_from_file)
        .unwrap_or_else(|| content.display_name.clone());
    Ok((normalize_d_tag(&raw_slug), content))
}

async fn cmd_create(client: &BuzzClient, args: PersonaCreateArgs) -> Result<(), CliError> {
    let (slug, mut content) = resolve_create(&args)?;

    let head = fetch_head(client, KIND_PERSONA, &slug).await?;
    if head.is_some() && !args.replace {
        return Err(CliError::Conflict(format!(
            "persona '{slug}' already exists — pass --replace to overwrite it"
        )));
    }

    // After the conflict check: an upload that a rejected write would strand
    // leaves an orphan blob in media storage.
    finalize_avatar(client, &mut content).await?;

    let builder = build_persona_event(&slug, &content, args.shared).map_err(sdk_err)?;
    let (event, response) = publish_definition(client, builder, head.as_ref()).await?;

    let verb = if head.is_some() {
        "replaced"
    } else {
        "created"
    };
    eprintln!(
        "{verb} persona {slug} ({}) — event {}",
        content.display_name,
        event.id.to_hex()
    );
    print_write_response(response, "slug", &slug);
    Ok(())
}

async fn cmd_list(client: &BuzzClient, json: bool) -> Result<(), CliError> {
    let events = list_owned(client, KIND_PERSONA).await?;
    if json {
        let items: Vec<serde_json::Value> = events
            .iter()
            .map(|e| {
                serde_json::json!({
                    "slug": event_d_tag(e),
                    "event_id": e.id.to_hex(),
                    "created_at": e.created_at.as_secs(),
                    "content": persona_content_from_event(e).ok(),
                })
            })
            .collect();
        println!(
            "{}",
            serde_json::to_string_pretty(&items)
                .map_err(|e| CliError::Other(format!("failed to render JSON: {e}")))?
        );
        return Ok(());
    }

    if events.is_empty() {
        eprintln!("no personas published by this identity");
        return Ok(());
    }
    for event in &events {
        let slug = event_d_tag(event).unwrap_or("<no d-tag>");
        match persona_content_from_event(event) {
            Ok(c) => println!(
                "{slug:<24} {:<24} {:<12} {:<24} {} chars",
                c.display_name,
                c.runtime.unwrap_or_else(|| "-".into()),
                c.model.unwrap_or_else(|| "-".into()),
                c.system_prompt.map_or(0, |p| p.len())
            ),
            Err(e) => println!("{slug:<24} <unparseable content: {e}>"),
        }
    }
    Ok(())
}

async fn cmd_get(client: &BuzzClient, slug: &str, json: bool) -> Result<(), CliError> {
    let slug = normalize_d_tag(slug);
    let event = fetch_head(client, KIND_PERSONA, &slug)
        .await?
        .ok_or_else(|| CliError::NotFound(format!("no persona '{slug}' for this identity")))?;
    if json {
        return print_event_json(&event);
    }

    let c = persona_content_from_event(&event).map_err(sdk_err)?;
    println!("slug:         {slug}");
    println!("display_name: {}", c.display_name);
    println!("runtime:      {}", c.runtime.unwrap_or_else(|| "-".into()));
    println!("model:        {}", c.model.unwrap_or_else(|| "-".into()));
    println!("provider:     {}", c.provider.unwrap_or_else(|| "-".into()));
    println!(
        "respond_to:   {}",
        c.respond_to.unwrap_or_else(|| "-".into())
    );
    println!(
        "parallelism:  {}",
        c.parallelism.map_or("-".into(), |p| p.to_string())
    );
    println!("event:        {}", event.id.to_hex());
    if let Some(prompt) = c.system_prompt {
        println!("\n{prompt}");
    }
    Ok(())
}

/// Warn about published teams that list `slug` as a member.
///
/// Deleting a persona does not rewrite the teams referencing it, so those teams
/// keep a member id that resolves to nothing. Advisory only: a listing failure
/// must not block the delete the caller asked for.
async fn warn_dangling_team_refs(client: &BuzzClient, slug: &str) {
    let events = match list_owned(client, KIND_TEAM).await {
        Ok(events) => events,
        Err(e) => {
            eprintln!("warning: could not check teams for references to '{slug}': {e}");
            return;
        }
    };
    let referencing: Vec<&str> = events
        .iter()
        .filter(|event| {
            team_content_from_event(event)
                .ok()
                .and_then(|c| c.persona_ids)
                .is_some_and(|ids| ids.iter().any(|id| id == slug))
        })
        .filter_map(event_d_tag)
        .collect();
    if !referencing.is_empty() {
        eprintln!(
            "warning: team(s) {} still list '{slug}' as a member; rerun `buzz teams create` \
             for each with the remaining members",
            referencing.join(", ")
        );
    }
}

async fn cmd_delete(client: &BuzzClient, slug: &str) -> Result<(), CliError> {
    let slug = normalize_d_tag(slug);
    let head = fetch_head(client, KIND_PERSONA, &slug).await?;
    if head.is_none() {
        return Err(CliError::NotFound(format!(
            "no persona '{slug}' for this identity"
        )));
    }
    warn_dangling_team_refs(client, &slug).await;
    let builder =
        build_persona_delete(&slug, &client.keys().public_key().to_hex()).map_err(sdk_err)?;
    // NIP-09 scopes an `a`-tag delete to versions at or before the tombstone's
    // own created_at, so the tombstone must outrank the head it targets. A
    // persona replaced within this same second carries a bumped created_at, and
    // a tombstone stamped with a bare `now` would be silently ignored.
    let (event, response) = publish_definition(client, builder, head.as_ref()).await?;

    // The relay accepts a tombstone that deletes nothing and only debug-logs the
    // miss, so acceptance is not evidence. Re-read the coordinate to confirm.
    //
    // Only a head NEWER than the tombstone is a real race. This read can land on
    // a lagging replica, where buzz-db documents that "stale deletions can
    // briefly inflate the result set" — that returns the same head we just
    // deleted (created_at <= tombstone), which must not be reported as a
    // conflict on an operation that actually succeeded.
    if let Some(survivor) = fetch_head(client, KIND_PERSONA, &slug).await? {
        if survivor.created_at > event.created_at {
            return Err(CliError::Conflict(format!(
                "persona '{slug}' still exists (head at {}); a concurrent write raced the delete",
                survivor.created_at.as_secs()
            )));
        }
    }

    eprintln!("deleted persona {slug} — tombstone {}", event.id.to_hex());
    print_write_response(response, "slug", &slug);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args() -> PersonaCreateArgs {
        PersonaCreateArgs {
            slug: None,
            display_name: None,
            prompt: None,
            prompt_file: None,
            runtime: None,
            model: None,
            provider: None,
            avatar: None,
            avatar_url: None,
            respond_to: None,
            parallelism: None,
            shared: false,
            from: None,
            replace: false,
        }
    }

    fn snapshot_file(body: &str) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "buzz-personas-{}-{}",
            super::super::definitions::now_secs(),
            body.len()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("agent.json");
        std::fs::write(&path, body).unwrap();
        (dir, path)
    }

    #[test]
    fn display_name_is_required() {
        let err = resolve_create(&args()).unwrap_err();
        assert!(
            err.to_string().contains("--display-name is required"),
            "{err}"
        );
    }

    /// The CLI must refuse what Desktop refuses, or it publishes definitions
    /// that only fail later, at launch.
    #[test]
    fn desktop_definition_text_rules_are_enforced() {
        let hidden = resolve_create(&PersonaCreateArgs {
            display_name: Some("Review\u{200B}er".into()),
            ..args()
        })
        .unwrap_err();
        assert!(hidden.to_string().contains("U+200B"), "{hidden}");

        let long = resolve_create(&PersonaCreateArgs {
            display_name: Some("a".repeat(129)),
            ..args()
        })
        .unwrap_err();
        assert!(long.to_string().contains("too long"), "{long}");

        // Rendered emoji still pass — the rule targets invisible characters.
        assert!(resolve_create(&PersonaCreateArgs {
            display_name: Some("Code Reviewer 👩‍💻".into()),
            ..args()
        })
        .is_ok());
    }

    #[test]
    fn slug_defaults_to_the_normalized_display_name() {
        let (slug, content) = resolve_create(&PersonaCreateArgs {
            display_name: Some("Code Reviewer".into()),
            ..args()
        })
        .unwrap();
        assert_eq!(slug, "code-reviewer");
        // An absent name pool falls back to the display name so instances have
        // something to be called.
        assert_eq!(content.name_pool, vec!["Code Reviewer"]);
    }

    #[test]
    fn explicit_slug_is_normalized_to_the_relay_grammar() {
        let (slug, _) = resolve_create(&PersonaCreateArgs {
            slug: Some("_Ops".into()),
            display_name: Some("Ops".into()),
            ..args()
        })
        .unwrap();
        assert_eq!(slug, "a_ops");
    }

    #[test]
    fn prompt_and_prompt_file_conflict() {
        let err = resolve_create(&PersonaCreateArgs {
            display_name: Some("X".into()),
            prompt: Some("a".into()),
            prompt_file: Some("b".into()),
            ..args()
        })
        .unwrap_err();
        assert!(err.to_string().contains("mutually exclusive"), "{err}");
    }

    /// `--from` must reproduce a Desktop export, since that is the artifact
    /// users actually have on disk.
    #[test]
    fn from_reads_a_desktop_agent_snapshot() {
        let (dir, path) = snapshot_file(
            r#"{
              "format": "buzz-agent-snapshot",
              "version": 1,
              "definition": {
                "name": "Herring",
                "sourceIsBuiltin": false,
                "systemPrompt": "You own output quality.",
                "runtime": "buzz-agent",
                "model": "databricks-kimi-3",
                "parallelism": 24,
                "namePool": ["Herring"]
              },
              "profile": {"displayName": "Herring"},
              "memory": {"level": "none"}
            }"#,
        );
        let (slug, content) = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap();

        assert_eq!(slug, "herring");
        assert_eq!(content.display_name, "Herring");
        assert_eq!(
            content.system_prompt.as_deref(),
            Some("You own output quality.")
        );
        assert_eq!(content.runtime.as_deref(), Some("buzz-agent"));
        assert_eq!(content.model.as_deref(), Some("databricks-kimi-3"));
        assert_eq!(content.parallelism, Some(24));
        assert_eq!(content.name_pool, vec!["Herring"]);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// A flag must beat the file, so one snapshot can be republished under a
    /// different backbone without editing it.
    #[test]
    fn flags_override_the_snapshot() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring","model":"databricks-kimi-3","runtime":"buzz-agent"}}"#,
        );
        let (slug, content) = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            slug: Some("skeptic".into()),
            model: Some("claude-opus-5[1m]".into()),
            runtime: Some("claude".into()),
            ..args()
        })
        .unwrap();

        assert_eq!(slug, "skeptic");
        assert_eq!(content.model.as_deref(), Some("claude-opus-5[1m]"));
        assert_eq!(content.runtime.as_deref(), Some("claude"));
        assert_eq!(
            content.display_name, "Herring",
            "file supplies what flags omit"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Desktop inlines an exported avatar as a data URL and renders that same
    /// form off a persona head, so carry it rather than dropping the image.
    #[test]
    fn inlined_avatar_is_carried_from_the_snapshot() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring"},
                "profile":{"displayName":"Herring","avatarDataUrl":"data:image/png;base64,AAAA"}}"#,
        );
        let (_, content) = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap();
        assert_eq!(
            content.avatar_url.as_deref(),
            Some("data:image/png;base64,AAAA")
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// An explicit `--avatar-url` is the caller's stated intent and must win
    /// over whatever the snapshot happened to inline.
    #[test]
    fn avatar_url_flag_overrides_an_inlined_snapshot_avatar() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring"},
                "profile":{"avatarDataUrl":"data:image/png;base64,AAAA"}}"#,
        );
        let (_, content) = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            avatar_url: Some("https://example.test/h.png".into()),
            ..args()
        })
        .unwrap();
        assert_eq!(
            content.avatar_url.as_deref(),
            Some("https://example.test/h.png")
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    // ── avatar planning ──────────────────────────────────────────────────────

    const BUDGET: usize = 190 * 1024;

    fn raster_data_url(payload_len: usize) -> String {
        format!("data:image/png;base64,{}", "A".repeat(payload_len))
    }

    #[test]
    fn a_plain_url_publishes_verbatim() {
        let url = "https://example.test/h.png";
        assert!(matches!(
            plan_avatar(url, BUDGET).unwrap(),
            AvatarPlan::Publish(v) if v == url
        ));
    }

    /// Small enough for Desktop to render straight off the persona head, so an
    /// upload would be a pointless round trip.
    #[test]
    fn a_small_inline_raster_publishes_verbatim() {
        let url = raster_data_url(64);
        assert!(matches!(
            plan_avatar(&url, BUDGET).unwrap(),
            AvatarPlan::Publish(v) if v == url
        ));
    }

    /// Emoji avatars are percent-encoded SVG, not base64, and are the one
    /// `data:` form Desktop keeps as-is.
    #[test]
    fn an_emoji_svg_avatar_publishes_verbatim() {
        let url = "data:image/svg+xml,%3Csvg%3E%3C/svg%3E";
        assert!(matches!(
            plan_avatar(url, BUDGET).unwrap(),
            AvatarPlan::Publish(v) if v == url
        ));
    }

    /// SVG is not an uploadable Blossom type, so an oversized one has no
    /// fallback — say so instead of publishing something Desktop drops.
    #[test]
    fn an_oversized_svg_avatar_is_refused() {
        let url = format!("data:image/svg+xml,{}", "%20".repeat(MAX_INLINE_SVG_LEN));
        let err = plan_avatar(&url, BUDGET).unwrap_err();
        assert!(err.to_string().contains("SVG avatar is too large"), "{err}");
    }

    /// Past what Desktop reads inline, the bytes go to media storage and the
    /// event carries the URL.
    #[test]
    fn a_raster_beyond_the_inline_bound_is_uploaded() {
        let url = raster_data_url(MAX_INLINE_RASTER_LEN + 4);
        assert!(matches!(
            plan_avatar(&url, usize::MAX).unwrap(),
            AvatarPlan::Upload(bytes) if !bytes.is_empty()
        ));
    }

    /// Desktop would read it, but it does not leave room for the rest of the
    /// content under the relay's cap — upload rather than get rejected.
    #[test]
    fn a_raster_beyond_the_content_budget_is_uploaded() {
        let url = raster_data_url(4 * 1024);
        assert!(matches!(
            plan_avatar(&url, 1024).unwrap(),
            AvatarPlan::Upload(bytes) if !bytes.is_empty()
        ));
    }

    /// 1x1 transparent PNG.
    fn png_bytes() -> Vec<u8> {
        base64::Engine::decode(
            &base64::engine::general_purpose::STANDARD,
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
        )
        .unwrap()
    }

    fn temp_file(name: &str, bytes: &[u8]) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!(
            "buzz-avatar-{}-{name}",
            super::super::definitions::now_secs()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, bytes).unwrap();
        (dir, path)
    }

    #[test]
    fn avatar_file_becomes_a_publishable_data_url() {
        let (dir, path) = temp_file("h.png", &png_bytes());
        let (_, content) = resolve_create(&PersonaCreateArgs {
            display_name: Some("Herring".into()),
            avatar: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap();
        let avatar = content.avatar_url.expect("avatar set");
        assert!(avatar.starts_with("data:image/png;base64,"), "{avatar}");
        assert!(matches!(
            plan_avatar(&avatar, BUDGET).unwrap(),
            AvatarPlan::Publish(_)
        ));
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Blossom rejects a non-image, and Desktop would not render one — catch it
    /// locally rather than after a round trip.
    #[test]
    fn a_non_image_avatar_file_is_refused() {
        let (dir, path) = temp_file("notes.txt", b"not an image");
        let err = resolve_create(&PersonaCreateArgs {
            display_name: Some("Herring".into()),
            avatar: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap_err();
        assert!(err.to_string().contains("image type"), "{err}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn avatar_and_avatar_url_conflict() {
        let err = resolve_create(&PersonaCreateArgs {
            display_name: Some("Herring".into()),
            avatar: Some("h.png".into()),
            avatar_url: Some("https://example.test/h.png".into()),
            ..args()
        })
        .unwrap_err();
        assert!(err.to_string().contains("mutually exclusive"), "{err}");
    }

    #[test]
    fn an_unsupported_data_mime_is_refused() {
        let err = plan_avatar("data:application/pdf;base64,AAAA", BUDGET).unwrap_err();
        assert!(err.to_string().contains("unsupported avatar"), "{err}");
    }

    #[test]
    fn malformed_base64_is_refused() {
        let url = format!(
            "data:image/png;base64,{}",
            "!".repeat(MAX_INLINE_RASTER_LEN)
        );
        let err = plan_avatar(&url, BUDGET).unwrap_err();
        assert!(err.to_string().contains("not valid base64"), "{err}");
    }

    /// A short malformed payload takes the inline branch, which skipped the
    /// decode — create reported success and Desktop got an unrenderable avatar.
    #[test]
    fn malformed_base64_is_refused_even_when_it_would_fit_inline() {
        let err = plan_avatar("data:image/png;base64,not-base64!", BUDGET).unwrap_err();
        assert!(err.to_string().contains("not valid base64"), "{err}");
    }

    /// The error preview truncates at a byte offset; a multibyte character
    /// straddling it used to panic instead of reporting a usage error.
    #[test]
    fn an_unsupported_data_url_with_a_multibyte_char_at_the_cut_reports_usage() {
        // Places 'é' across bytes 31-32, so the 32-byte cut lands mid-character.
        let value = format!("data:image/png{}éllo", "x".repeat(17));
        assert!(
            !value.is_char_boundary(32),
            "test needs a split multibyte char"
        );
        let err = plan_avatar(&value, BUDGET).unwrap_err();
        assert!(err.to_string().contains("unsupported avatar"), "{err}");
    }

    #[test]
    fn a_metadata_rejection_names_the_fix() {
        let raw = CliError::Relay {
            status: 422,
            body: r#"{"error":"media contains metadata or a non-canonical metadata channel"}"#
                .into(),
        };
        let err = explain_upload(raw).to_string();
        assert!(err.contains("Re-export it without metadata"), "{err}");
        assert!(err.contains("--avatar-url"), "{err}");
    }

    /// Only the metadata rejection gets rewritten — an unrelated upload failure
    /// must not be relabelled as a user error the user cannot act on.
    #[test]
    fn an_unrelated_upload_failure_passes_through() {
        let raw = CliError::Relay {
            status: 503,
            body: "upstream unavailable".into(),
        };
        let err = explain_upload(raw);
        assert!(matches!(err, CliError::Relay { .. }), "{err}");
        assert!(!err.to_string().contains("Re-export"), "{err}");
    }

    #[test]
    fn from_rejects_a_team_snapshot() {
        let (dir, path) = snapshot_file(r#"{"format":"buzz-team-snapshot","version":1}"#);
        let err = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap_err();
        assert!(
            err.to_string().contains("expected 'buzz-agent-snapshot'"),
            "{err}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Publishing allowlist mode without pubkeys yields a persona Desktop
    /// refuses to mint an agent from, so it must fail here instead.
    #[test]
    fn allowlist_without_pubkeys_is_refused() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring","respondTo":"allowlist"}}"#,
        );
        let err = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap_err();
        assert!(err.to_string().contains("respondToAllowlist"), "{err}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn allowlist_pubkeys_are_carried_across() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring","respondTo":"allowlist",
                "respondToAllowlist":["aa","bb"]}}"#,
        );
        let (_, content) = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap();
        assert_eq!(content.respond_to.as_deref(), Some("allowlist"));
        assert_eq!(content.respond_to_allowlist, vec!["aa", "bb"]);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn unknown_respond_to_mode_is_refused() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring","respondTo":"everyone"}}"#,
        );
        let err = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap_err();
        assert!(
            err.to_string().contains("unknown respondTo 'everyone'"),
            "{err}"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// A by-reference avatar URL is the shape a persona event carries; dropping
    /// it silently would publish an avatarless persona.
    #[test]
    fn snapshot_avatar_url_is_published() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":1,
                "definition":{"name":"Herring"},
                "profile":{"avatarUrl":"https://example.test/a.png"}}"#,
        );
        let (_, content) = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap();
        assert_eq!(
            content.avatar_url.as_deref(),
            Some("https://example.test/a.png")
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn future_snapshot_version_is_refused() {
        let (dir, path) = snapshot_file(
            r#"{"format":"buzz-agent-snapshot","version":2,
                "definition":{"name":"Herring"}}"#,
        );
        let err = resolve_create(&PersonaCreateArgs {
            from: Some(path.to_str().unwrap().into()),
            ..args()
        })
        .unwrap_err();
        assert!(err.to_string().contains("snapshot version 2"), "{err}");
        std::fs::remove_dir_all(&dir).ok();
    }
}
