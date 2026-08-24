//! Atlas agent App tunnel provision + register (NIP-98 authenticated).

use reqwest::Method;

use crate::app_state::AppState;
use crate::managed_agents::agent_app_connector::write_connector_token;
use crate::managed_agents::agent_app_tunnel_verify::verify_tunnel_serves_local_origin;
use crate::relay::build_nip98_auth_header;

const TUNNEL_PROVISION_URL: &str = "https://atlas.aviz.co.il/api/tunnel/provision";
const TUNNEL_REGISTER_URL: &str = "https://atlas.aviz.co.il/api/tunnel/register";

fn owner_pubkey_hex(state: &AppState) -> Result<String, String> {
    let keys = state.keys.lock().map_err(|error| error.to_string())?;
    Ok(keys.public_key().to_hex())
}

/// First 8 hex chars of a Nostr pubkey (lowercase).
pub fn owner_prefix8(pubkey: &str) -> String {
    let normalized: String = pubkey
        .chars()
        .filter(|character| character.is_ascii_hexdigit())
        .collect();
    let lower = normalized.to_ascii_lowercase();
    lower.chars().take(8).collect()
}

/// Collision-safe intranet hostname: `buzz-app-{slug}-{owner8}.aviz.co.il`.
pub fn intended_tunnel_hostname(title: &str, owner_pubkey: &str) -> String {
    let slug = title
        .trim()
        .to_lowercase()
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .chars()
        .take(48)
        .collect::<String>();
    let slug = if slug.is_empty() {
        "agent-app".to_string()
    } else {
        slug
    };
    let owner8 = owner_prefix8(owner_pubkey);
    format!("https://buzz-app-{slug}-{owner8}.aviz.co.il")
}

async fn atlas_post_json(
    state: &AppState,
    url: &str,
    payload: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let body_bytes =
        serde_json::to_vec(payload).map_err(|error| format!("encode body failed: {error}"))?;
    let auth = build_nip98_auth_header(&Method::POST, url, &body_bytes, state)?;
    let response = state
        .http_client
        .post(url)
        .header("Authorization", auth)
        .header("Content-Type", "application/json")
        .body(body_bytes)
        .send()
        .await
        .map_err(|error| format!("Atlas request failed: {error}"))?;
    let status = response.status();
    let payload: serde_json::Value = response
        .json()
        .await
        .map_err(|error| format!("Atlas response parse failed: {error}"))?;
    if !status.is_success() {
        let error = payload
            .get("error")
            .and_then(|value| value.as_str())
            .unwrap_or("unknown error");
        return Err(format!("Atlas returned {status}: {error}"));
    }
    Ok(payload)
}

/// Create or look up the owner's tunnel and persist the connector token locally.
pub async fn ensure_owner_tunnel_provisioned(state: &AppState) -> Result<(), String> {
    let owner_pubkey = owner_pubkey_hex(state)?;
    let payload = serde_json::json!({ "ownerPubkey": owner_pubkey });
    let response = atlas_post_json(state, TUNNEL_PROVISION_URL, &payload).await?;
    let connector_token = response
        .get("connectorToken")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| "Atlas provision response missing connectorToken".to_string())?;
    write_connector_token(connector_token)?;
    Ok(())
}

/// Register a hostname on the owner's tunnel; verify tunnel serves local origin before success.
pub async fn register_tunnel_hostname(
    state: &AppState,
    owner_pubkey: &str,
    hostname: &str,
    local_url: &str,
    agent_name: &str,
) -> Result<String, String> {
    ensure_owner_tunnel_provisioned(state).await?;
    let payload = serde_json::json!({
        "ownerPubkey": owner_pubkey,
        "hostname": hostname,
        "localUrl": local_url,
        "agentName": agent_name,
    });
    let response = atlas_post_json(state, TUNNEL_REGISTER_URL, &payload).await?;
    let tunnel_url = response
        .get("tunnelUrl")
        .and_then(|value| value.as_str())
        .map(str::trim)
        .filter(|url| !url.is_empty())
        .ok_or_else(|| "Atlas register response missing tunnelUrl".to_string())?
        .to_string();
    verify_tunnel_serves_local_origin(&state.http_client, local_url, &tunnel_url)
        .await
        .map_err(|error| {
            format!("Atlas reported success but tunnel verification failed: {error}")
        })?;
    Ok(tunnel_url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn intended_tunnel_hostname_includes_owner_prefix() {
        assert_eq!(
            intended_tunnel_hostname("Luf App 1542", "70e4fe10deadbeef"),
            "https://buzz-app-luf-app-1542-70e4fe10.aviz.co.il"
        );
    }

    #[test]
    fn owner_prefix8_normalizes_hex() {
        assert_eq!(owner_prefix8("70E4FE10ABCD"), "70e4fe10");
    }
}
