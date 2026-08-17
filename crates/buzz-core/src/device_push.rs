//! Thin device push helpers for Eitan relay APNs delivery (kind:30351).
//!
//! Distinct from NIP-PL push leases — these functions resolve which pubkeys
//! should receive inbox alerts for durable events.

use nostr::Event;
use serde::Deserialize;

use crate::kind::{
    event_kind_u32, KIND_GIFT_WRAP, KIND_JOB_RESULT, KIND_STREAM_MESSAGE,
    KIND_STREAM_MESSAGE_V2, KIND_WORKFLOW_APPROVAL_REQUESTED,
};

/// Event kinds that may enqueue thin device push notifications.
pub const DEVICE_PUSH_INBOX_KINDS: &[u32] = &[
    KIND_STREAM_MESSAGE,
    KIND_STREAM_MESSAGE_V2,
    KIND_GIFT_WRAP,
    KIND_WORKFLOW_APPROVAL_REQUESTED,
    KIND_JOB_RESULT,
];

/// Parsed kind:30351 plaintext envelope.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct DevicePushEndpointContent {
    /// Schema version — must be `1`.
    pub v: u64,
    /// Transport identifier — only `"apns"` is accepted today.
    pub transport: String,
    /// Hex-encoded APNs device token.
    pub token: String,
    /// APNs topic (bundle id).
    pub topic: String,
}

/// Generic alert title/body for a push-worthy event kind.
pub fn inbox_push_alert_for_kind(kind: u32) -> (&'static str, &'static str) {
    match kind {
        KIND_JOB_RESULT => ("Buzz", "Agent finished a job"),
        KIND_WORKFLOW_APPROVAL_REQUESTED => ("Buzz", "Needs action"),
        KIND_GIFT_WRAP => ("Buzz", "New direct message"),
        KIND_STREAM_MESSAGE | KIND_STREAM_MESSAGE_V2 => ("Buzz", "New mention in Buzz"),
        _ => ("Buzz", "New activity in Buzz"),
    }
}

/// Returns `true` when [kind] may enqueue thin device push delivery.
pub fn is_device_push_inbox_kind(kind: u32) -> bool {
    DEVICE_PUSH_INBOX_KINDS.contains(&kind)
}

/// Decode valid lowercase hex pubkeys from `#p` tags on [event].
pub fn extract_p_tag_pubkeys(event: &Event) -> Vec<[u8; 32]> {
    let mut out = Vec::new();
    for tag in event.tags.iter() {
        let parts = tag.as_slice();
        if parts.len() < 2 || parts[0].as_str() != "p" {
            continue;
        }
        if let Some(bytes) = decode_pubkey_hex(parts[1].as_str()) {
            if !out.contains(&bytes) {
                out.push(bytes);
            }
        }
    }
    out
}

fn decode_pubkey_hex(raw: &str) -> Option<[u8; 32]> {
    if raw.len() != 64 || !raw.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let bytes = hex::decode(raw).ok()?;
    bytes.try_into().ok()
}

fn is_author(pubkey: &[u8; 32], author: &[u8]) -> bool {
    author.len() == 32 && author == pubkey.as_slice()
}

/// Resolve recipient pubkeys for a newly stored inbox-worthy event.
///
/// * Channel messages (`9`, `40002`): `#p` mentions, excluding the author.
/// * Gift wraps (`1059`): `#p` recipient, excluding the author.
/// * Needs-action (`46010`) and job results (`43004`): `#p` targets, excluding
///   the author.
/// * DM channel messages (`9`, `40002` in a DM channel): all channel members
///   except the author (when [channel_is_dm] is true).
pub fn resolve_inbox_push_recipients(
    event: &Event,
    author_pubkey: &[u8],
    channel_is_dm: bool,
    dm_member_pubkeys: &[[u8; 32]],
) -> Vec<[u8; 32]> {
    let kind = event_kind_u32(event);
    if !is_device_push_inbox_kind(kind) {
        return Vec::new();
    }

    let mut recipients = Vec::new();
    let mut consider = |pubkey: [u8; 32]| {
        if is_author(&pubkey, author_pubkey) {
            return;
        }
        if !recipients.contains(&pubkey) {
            recipients.push(pubkey);
        }
    };

    match kind {
        KIND_STREAM_MESSAGE | KIND_STREAM_MESSAGE_V2 if channel_is_dm => {
            for member in dm_member_pubkeys {
                consider(*member);
            }
        }
        KIND_STREAM_MESSAGE | KIND_STREAM_MESSAGE_V2 => {
            for pubkey in extract_p_tag_pubkeys(event) {
                consider(pubkey);
            }
        }
        KIND_GIFT_WRAP | KIND_WORKFLOW_APPROVAL_REQUESTED | KIND_JOB_RESULT => {
            for pubkey in extract_p_tag_pubkeys(event) {
                consider(pubkey);
            }
        }
        _ => {}
    }

    recipients
}

/// Validate kind:30351 JSON content and normalize fields.
pub fn validate_device_push_endpoint_content(raw: &str) -> Result<DevicePushEndpointContent, String> {
    if raw.len() > 4096 {
        return Err("content too long".into());
    }
    let parsed: DevicePushEndpointContent =
        serde_json::from_str(raw).map_err(|_| "invalid json".to_string())?;
    if parsed.v != 1 {
        return Err("unsupported schema version".into());
    }
    if parsed.transport != "apns" {
        return Err("unsupported transport".into());
    }
    let token = parsed.token.trim();
    if token.is_empty() || token.len() > 256 {
        return Err("invalid token".into());
    }
    if !token.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("token must be hex".into());
    }
    let topic = parsed.topic.trim();
    if topic.is_empty() || topic.len() > 128 {
        return Err("invalid topic".into());
    }
    Ok(DevicePushEndpointContent {
        v: parsed.v,
        transport: parsed.transport,
        token: token.to_ascii_lowercase(),
        topic: topic.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use nostr::{EventBuilder, Keys, Kind, Tag};

    fn signed(kind: u32, tags: Vec<Tag>, author: &Keys) -> Event {
        EventBuilder::new(Kind::Custom(kind as u16), "payload")
            .tags(tags)
            .sign_with_keys(author)
            .unwrap()
    }

    #[test]
    fn mention_recipients_exclude_author() {
        let author = Keys::generate();
        let mentioned = Keys::generate();
        let event = signed(
            KIND_STREAM_MESSAGE,
            vec![Tag::public_key(mentioned.public_key())],
            &author,
        );
        let recipients = resolve_inbox_push_recipients(
            &event,
            author.public_key().as_bytes(),
            false,
            &[],
        );
        assert_eq!(recipients.len(), 1);
        assert_eq!(recipients[0], mentioned.public_key().to_bytes());
    }

    #[test]
    fn dm_channel_notifies_other_members() {
        let author = Keys::generate();
        let peer = Keys::generate();
        let event = signed(KIND_STREAM_MESSAGE, vec![], &author);
        let recipients = resolve_inbox_push_recipients(
            &event,
            author.public_key().as_bytes(),
            true,
            &[author.public_key().to_bytes(), peer.public_key().to_bytes()],
        );
        assert_eq!(recipients, vec![peer.public_key().to_bytes()]);
    }

    #[test]
    fn job_result_targets_p_tag() {
        let agent = Keys::generate();
        let owner = Keys::generate();
        let event = signed(
            KIND_JOB_RESULT,
            vec![Tag::public_key(owner.public_key())],
            &agent,
        );
        let recipients = resolve_inbox_push_recipients(
            &event,
            agent.public_key().as_bytes(),
            false,
            &[],
        );
        assert_eq!(recipients, vec![owner.public_key().to_bytes()]);
    }

    #[test]
    fn endpoint_content_validation_accepts_apns() {
        let raw = r#"{"v":1,"transport":"apns","token":"abcd0123","topic":"com.eitanmedical.buzz"}"#;
        let parsed = validate_device_push_endpoint_content(raw).unwrap();
        assert_eq!(parsed.transport, "apns");
        assert_eq!(parsed.token, "abcd0123");
    }

    #[test]
    fn endpoint_content_rejects_non_apns_transport() {
        let raw = r#"{"v":1,"transport":"fcm","token":"abcd","topic":"com.example"}"#;
        assert!(validate_device_push_endpoint_content(raw).is_err());
    }
}
