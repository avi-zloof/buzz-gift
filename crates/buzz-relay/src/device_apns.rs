//! Thin Eitan APNs delivery worker (kind:30351 endpoints).

use std::{fs::File, sync::Arc, time::Duration};

use a2::{
    client::{Client, ClientConfig, Endpoint},
    request::notification::{CollapseId, NotificationOptions, Priority},
    DefaultNotificationBuilder, ErrorReason, NotificationBuilder,
};
use buzz_core::device_push::{
    inbox_push_alert_for_kind, is_device_push_inbox_kind, resolve_inbox_push_recipients,
};
use buzz_core::kind::event_kind_u32;
use chrono::{TimeDelta, Utc};
use nostr::Event;
use tracing::{error, info, warn};

use crate::state::AppState;
use buzz_core::tenant::TenantContext;

const CLAIM_BATCH: i64 = 32;
const IDLE_POLL_FLOOR: Duration = Duration::from_millis(500);
const IDLE_POLL_CEILING: Duration = Duration::from_secs(2);
const MAX_ATTEMPTS: i32 = buzz_db::device_push::MAX_DEVICE_PUSH_ATTEMPTS;

/// Enqueue APNs outbox rows for one newly stored inbox-worthy event.
pub async fn enqueue_inbox_device_push(
    tenant: &TenantContext,
    state: &Arc<AppState>,
    event: &Event,
    channel_id: Option<uuid::Uuid>,
) {
    if state.config.device_apns.is_none() {
        return;
    }
    let kind = event_kind_u32(event);
    if !is_device_push_inbox_kind(kind) {
        return;
    }

    let channel_is_dm = match channel_id {
        Some(id) => match state.db.get_channel(tenant.community(), id).await {
            Ok(ch) => ch.channel_type == "dm",
            Err(_) => false,
        },
        None => false,
    };

    let dm_members = if channel_is_dm {
        let Some(id) = channel_id else {
            return;
        };
        state
            .db
            .get_members(tenant.community(), id)
            .await
            .unwrap_or_default()
            .into_iter()
            .filter_map(|member| {
                let bytes = member.pubkey;
                if bytes.len() == 32 {
                    Some(bytes.try_into().ok()?)
                } else {
                    None
                }
            })
            .collect::<Vec<[u8; 32]>>()
    } else {
        Vec::new()
    };

    let recipients = resolve_inbox_push_recipients(
        event,
        event.pubkey.as_bytes(),
        channel_is_dm,
        &dm_members,
    );
    if recipients.is_empty() {
        return;
    }

    let (title, body) = inbox_push_alert_for_kind(kind);
    let mut payload = serde_json::Map::new();
    if let Some(channel) = channel_id {
        payload.insert(
            "channel_id".into(),
            serde_json::Value::String(channel.to_string()),
        );
    }
    payload.insert(
        "message_id".into(),
        serde_json::Value::String(event.id.to_hex()),
    );
    payload.insert("kind".into(), serde_json::Value::Number(kind.into()));

    for recipient in &recipients {
        let collapse_id = hex::encode(recipient);
        if let Err(e) = state
            .db
            .enqueue_device_push_jobs(
                tenant.community(),
                std::slice::from_ref(recipient),
                &collapse_id,
                title,
                body,
                Some(serde_json::Value::Object(payload.clone())),
                Some(event.id.as_bytes()),
            )
            .await
        {
            warn!(event_id = %event.id, recipient = %collapse_id, "device push enqueue failed: {e}");
        }
    }
}

/// Continuously claim and deliver pending APNs jobs.
pub async fn run_device_apns_worker(state: Arc<AppState>) {
    let Some(config) = state.config.device_apns.clone() else {
        return;
    };

    let client = match build_apns_client(&config) {
        Ok(client) => client,
        Err(e) => {
            error!("device APNs client init failed: {e}");
            return;
        }
    };
    info!("thin device APNs worker started");

    let mut idle_delay = IDLE_POLL_FLOOR;
    loop {
        let jobs = match state
            .db
            .claim_due_device_push_jobs(CLAIM_BATCH, Utc::now() + TimeDelta::seconds(30))
            .await
        {
            Ok(jobs) => jobs,
            Err(e) => {
                error!("device push claim failed: {e}");
                tokio::time::sleep(Duration::from_secs(2)).await;
                continue;
            }
        };

        if jobs.is_empty() {
            tokio::time::sleep(idle_delay).await;
            idle_delay = (idle_delay * 2).min(IDLE_POLL_CEILING);
            continue;
        }
        idle_delay = IDLE_POLL_FLOOR;

        for job in jobs {
            deliver_one(&state, &client, job).await;
        }
    }
}

async fn deliver_one(
    state: &AppState,
    client: &Client,
    job: buzz_db::device_push::DevicePushOutboxJob,
) {
    let collapse_id = CollapseId::new(&job.collapse_id).ok();
    let mut payload = DefaultNotificationBuilder::new()
        .set_title(&job.title)
        .set_body(&job.body)
        .build(
            &job.token,
            NotificationOptions {
                apns_topic: Some(job.topic.as_str()),
                apns_priority: Some(Priority::High),
                apns_collapse_id: collapse_id,
                ..Default::default()
            },
        );

    if let Some(custom) = job.payload.clone() {
        if let Err(e) = payload.add_custom_data("buzz", &custom) {
            warn!(job = %job.id, "device push payload encode failed: {e}");
        }
    }

    match client.send(payload).await {
        Ok(response) if response.code == 200 => {
            let _ = state
                .db
                .complete_device_push_job(job.community, job.id, job.claim_id)
                .await;
        }
        Ok(response)
            if response.code == 410
                || matches!(
                    response.error.as_ref().map(|e| &e.reason),
                    Some(ErrorReason::BadDeviceToken) | Some(ErrorReason::Unregistered)
                ) =>
        {
            warn!(
                job = %job.id,
                code = ?response.code,
                "device push token invalid — removing endpoint"
            );
            let _ = state
                .db
                .delete_device_push_endpoint(
                    job.community,
                    &job.pubkey,
                    &job.installation_id,
                )
                .await;
            let _ = state
                .db
                .fail_device_push_job(job.community, job.id, job.claim_id)
                .await;
        }
        Ok(response) => {
            warn!(job = %job.id, code = ?response.code, "device push send rejected");
            retry_or_fail(state, &job, 2).await;
        }
        Err(e) => {
            warn!(job = %job.id, "device push transport error: {e}");
            retry_or_fail(state, &job, 2).await;
        }
    }
}

async fn retry_or_fail(state: &AppState, job: &buzz_db::device_push::DevicePushOutboxJob, delay: i64) {
    if job.attempt >= MAX_ATTEMPTS {
        let _ = state
            .db
            .fail_device_push_job(job.community, job.id, job.claim_id)
            .await;
        return;
    }
    let secs = delay * (1_i64 << (job.attempt - 1).clamp(0, 6));
    let _ = state
        .db
        .retry_device_push_job(
            job.community,
            job.id,
            job.claim_id,
            Utc::now() + TimeDelta::seconds(secs),
        )
        .await;
}

fn build_apns_client(config: &crate::config::DeviceApnsConfig) -> anyhow::Result<Client> {
    let mut key_file = File::open(&config.key_path)?;
    let endpoint = if config.production {
        Endpoint::Production
    } else {
        Endpoint::Sandbox
    };
    let client_config = ClientConfig {
        endpoint,
        ..Default::default()
    };
    Client::token(
        &mut key_file,
        &config.key_id,
        &config.team_id,
        client_config,
    )
    .map_err(|e| anyhow::anyhow!("apns client: {e}"))
}
