//! Thin kind:30351 device push endpoint validation and persistence.

use std::sync::Arc;

use buzz_core::device_push::validate_device_push_endpoint_content;
use buzz_core::kind::KIND_DEVICE_PUSH_ENDPOINT;
use buzz_db::event::extract_d_tag;
use nostr::Event;

use crate::state::AppState;
use buzz_core::tenant::TenantContext;

/// Validate and persist one kind:30351 device push endpoint event.
pub async fn accept_device_push_endpoint(
    tenant: &TenantContext,
    state: &Arc<AppState>,
    event: &Event,
) -> Result<(), String> {
    if buzz_core::kind::event_kind_u32(event) != KIND_DEVICE_PUSH_ENDPOINT {
        return Err("wrong event kind".into());
    }

    let installation_id = extract_d_tag(event).ok_or_else(|| "missing d tag".to_string())?;
    if installation_id.is_empty() || installation_id.len() > 64 {
        return Err("invalid installation id".into());
    }

    let content = validate_device_push_endpoint_content(&event.content)?;

    state
        .db
        .upsert_device_push_endpoint(
            tenant.community(),
            event.pubkey.as_bytes(),
            &installation_id,
            &content.transport,
            &content.token,
            &content.topic,
        )
        .await
        .map_err(|e| format!("database error: {e}"))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use nostr::{EventBuilder, Keys, Kind, Tag};

    #[test]
    fn missing_d_tag_is_empty_for_plain_event() {
        let keys = Keys::generate();
        let event = EventBuilder::new(Kind::Custom(KIND_DEVICE_PUSH_ENDPOINT as u16), "{}")
            .sign_with_keys(&keys)
            .unwrap();
        assert!(extract_d_tag(&event).unwrap_or_default().is_empty());
    }

    #[test]
    fn installation_id_comes_from_d_tag() {
        let keys = Keys::generate();
        let event = EventBuilder::new(Kind::Custom(KIND_DEVICE_PUSH_ENDPOINT as u16), "{}")
            .tags([Tag::parse(["d", "install-abc"]).unwrap()])
            .sign_with_keys(&keys)
            .unwrap();
        assert_eq!(extract_d_tag(&event).as_deref(), Some("install-abc"));
    }
}
