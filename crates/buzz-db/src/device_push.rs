//! Thin Eitan device push endpoint persistence and APNs outbox.

use buzz_core::CommunityId;
use chrono::{DateTime, Utc};
use sqlx::{PgPool, Row};
use uuid::Uuid;

use crate::error::Result;

/// Maximum delivery attempts before a job is marked failed.
pub const MAX_DEVICE_PUSH_ATTEMPTS: i32 = 8;

/// Upsert one kind:30351 endpoint row from validated fields.
pub async fn upsert_device_push_endpoint(
    pool: &PgPool,
    community: CommunityId,
    pubkey: &[u8],
    installation_id: &str,
    transport: &str,
    token: &str,
    topic: &str,
) -> Result<()> {
    sqlx::query(
        "INSERT INTO device_push_endpoints \
         (community_id, pubkey, installation_id, transport, token, topic, updated_at) \
         VALUES ($1, $2, $3, $4, $5, $6, now()) \
         ON CONFLICT (community_id, pubkey, installation_id) DO UPDATE \
         SET transport = EXCLUDED.transport, \
             token = EXCLUDED.token, \
             topic = EXCLUDED.topic, \
             updated_at = now()",
    )
    .bind(community.as_uuid())
    .bind(pubkey)
    .bind(installation_id)
    .bind(transport)
    .bind(token)
    .bind(topic)
    .execute(pool)
    .await?;
    Ok(())
}

/// One pending APNs delivery job.
#[derive(Debug, Clone)]
pub struct DevicePushOutboxJob {
    pub community: CommunityId,
    pub id: Uuid,
    pub claim_id: Uuid,
    pub attempt: i32,
    pub pubkey: Vec<u8>,
    pub installation_id: String,
    pub token: String,
    pub topic: String,
    pub collapse_id: String,
    pub title: String,
    pub body: String,
    pub payload: Option<serde_json::Value>,
}

/// Enqueue APNs jobs for every active endpoint of each recipient pubkey.
#[allow(clippy::too_many_arguments)]
pub async fn enqueue_device_push_jobs(
    pool: &PgPool,
    community: CommunityId,
    recipients: &[[u8; 32]],
    collapse_id: &str,
    title: &str,
    body: &str,
    payload: Option<serde_json::Value>,
    event_id: Option<&[u8]>,
) -> Result<u64> {
    if recipients.is_empty() {
        return Ok(0);
    }
    let mut inserted = 0u64;
    for recipient in recipients {
        let rows = sqlx::query(
            "INSERT INTO device_push_outbox \
             (community_id, pubkey, installation_id, token, topic, collapse_id, title, body, payload, event_id) \
             SELECT community_id, pubkey, installation_id, token, topic, $4, $5, $6, $7, $8 \
             FROM device_push_endpoints \
             WHERE community_id = $1 AND pubkey = $2 \
             ON CONFLICT (community_id, pubkey, collapse_id, event_id) DO NOTHING \
             RETURNING id",
        )
        .bind(community.as_uuid())
        .bind(recipient.as_slice())
        .bind(collapse_id)
        .bind(title)
        .bind(body)
        .bind(payload.clone())
        .bind(event_id)
        .fetch_all(pool)
        .await?;
        inserted += rows.len() as u64;
    }
    Ok(inserted)
}

/// Claim due outbox rows for delivery.
pub async fn claim_due_device_push_jobs(
    pool: &PgPool,
    limit: i64,
    claim_until: DateTime<Utc>,
) -> Result<Vec<DevicePushOutboxJob>> {
    let claim_id = Uuid::new_v4();
    let rows = sqlx::query(
        "UPDATE device_push_outbox \
         SET state = 'sending', claim_id = $1, attempts = attempts + 1 \
         WHERE (community_id, id) IN ( \
             SELECT community_id, id FROM device_push_outbox \
             WHERE state = 'pending' AND next_attempt_at <= now() \
             ORDER BY next_attempt_at \
             LIMIT $2 \
             FOR UPDATE SKIP LOCKED \
         ) \
         RETURNING community_id, id, claim_id, attempts, pubkey, installation_id, \
                   token, topic, collapse_id, title, body, payload",
    )
    .bind(claim_id)
    .bind(limit)
    .fetch_all(pool)
    .await?;

    let mut jobs = Vec::with_capacity(rows.len());
    for row in rows {
        jobs.push(DevicePushOutboxJob {
            community: CommunityId::from_uuid(row.try_get("community_id")?),
            id: row.try_get("id")?,
            claim_id: row.try_get("claim_id")?,
            attempt: row.try_get("attempts")?,
            pubkey: row.try_get("pubkey")?,
            installation_id: row.try_get("installation_id")?,
            token: row.try_get("token")?,
            topic: row.try_get("topic")?,
            collapse_id: row.try_get("collapse_id")?,
            title: row.try_get("title")?,
            body: row.try_get("body")?,
            payload: row.try_get("payload")?,
        });
    }
    let _ = claim_until;
    Ok(jobs)
}

/// Mark one outbox row delivered.
pub async fn complete_device_push_job(
    pool: &PgPool,
    community: CommunityId,
    id: Uuid,
    claim_id: Uuid,
) -> Result<bool> {
    let result = sqlx::query(
        "UPDATE device_push_outbox SET state = 'delivered' \
         WHERE community_id = $1 AND id = $2 AND claim_id = $3 AND state = 'sending'",
    )
    .bind(community.as_uuid())
    .bind(id)
    .bind(claim_id)
    .execute(pool)
    .await?;
    Ok(result.rows_affected() > 0)
}

/// Mark one outbox row permanently failed.
pub async fn fail_device_push_job(
    pool: &PgPool,
    community: CommunityId,
    id: Uuid,
    claim_id: Uuid,
) -> Result<bool> {
    let result = sqlx::query(
        "UPDATE device_push_outbox SET state = 'failed' \
         WHERE community_id = $1 AND id = $2 AND claim_id = $3 AND state = 'sending'",
    )
    .bind(community.as_uuid())
    .bind(id)
    .bind(claim_id)
    .execute(pool)
    .await?;
    Ok(result.rows_affected() > 0)
}

/// Retry a claimed job with backoff.
pub async fn retry_device_push_job(
    pool: &PgPool,
    community: CommunityId,
    id: Uuid,
    claim_id: Uuid,
    next_attempt_at: DateTime<Utc>,
) -> Result<bool> {
    let result = sqlx::query(
        "UPDATE device_push_outbox \
         SET state = 'pending', claim_id = NULL, next_attempt_at = $4 \
         WHERE community_id = $1 AND id = $2 AND claim_id = $3 AND state = 'sending'",
    )
    .bind(community.as_uuid())
    .bind(id)
    .bind(claim_id)
    .bind(next_attempt_at)
    .execute(pool)
    .await?;
    Ok(result.rows_affected() > 0)
}

/// Remove an invalid APNs endpoint after a permanent token rejection.
pub async fn delete_device_push_endpoint(
    pool: &PgPool,
    community: CommunityId,
    pubkey: &[u8],
    installation_id: &str,
) -> Result<()> {
    sqlx::query(
        "DELETE FROM device_push_endpoints \
         WHERE community_id = $1 AND pubkey = $2 AND installation_id = $3",
    )
    .bind(community.as_uuid())
    .bind(pubkey)
    .bind(installation_id)
    .execute(pool)
    .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn max_attempts_is_positive() {
        assert!(MAX_DEVICE_PUSH_ATTEMPTS > 0);
    }
}
