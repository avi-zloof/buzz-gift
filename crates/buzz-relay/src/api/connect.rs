//! Web SSO (`POST /connect/email`, `POST /connect/verify`).
//!
//! The browser never talks to Atrium. These handlers proxy the Teams authorize
//! flow and, on a successful 6-digit verify, derive a stable Nostr identity
//! from `HMAC-SHA256(BUZZ_SSO_PEPPER, lowercase(email))`. The nsec is returned
//! once so the same-origin SPA can import it — it must never be logged.

use std::sync::Arc;
use std::time::Duration;

use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use hmac::{Hmac, KeyInit, Mac};
use nostr::{Keys, SecretKey, ToBech32};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::Sha256;

use crate::state::AppState;

use super::api_error;

const DEFAULT_ATRIUM_BASE: &str = "https://atrium.deveitaninsights.com";
const ATRIUM_TIMEOUT: Duration = Duration::from_secs(30);

type HmacSha256 = Hmac<Sha256>;

/// JSON body for `POST /connect/email`.
#[derive(Debug, Deserialize)]
pub struct ConnectEmailRequest {
    email: String,
    #[serde(default)]
    #[allow(dead_code)]
    sid: Option<String>,
}

/// JSON body for `POST /connect/verify`.
#[derive(Debug, Deserialize)]
pub struct ConnectVerifyRequest {
    email: String,
    code: String,
    #[serde(default)]
    #[allow(dead_code)]
    sid: Option<String>,
}

/// JSON body returned by `POST /connect/email` on success.
#[derive(Debug, Serialize)]
pub struct ConnectOk {
    ok: bool,
}

/// JSON body returned by `POST /connect/verify` on success.
///
/// `nsec` is a one-time handoff to the same-origin SPA. Callers must not log it.
#[derive(Debug, Serialize)]
pub struct ConnectVerifyOk {
    ok: bool,
    reused: bool,
    display_name: String,
    redirect: String,
    nsec: String,
    pubkey: String,
}

/// `POST /connect/email` — send a 6-digit Atrium code to the work email.
pub async fn connect_email(
    Json(body): Json<ConnectEmailRequest>,
) -> Result<Json<ConnectOk>, (StatusCode, Json<Value>)> {
    let pepper = sso_pepper_from_env();
    require_sso_pepper(pepper.as_deref())?;
    let email = normalize_email(&body.email)?;
    atrium_run("teams-authorize", serde_json::json!({ "name": email })).await?;
    Ok(Json(ConnectOk { ok: true }))
}

/// `POST /connect/verify` — check the 6-digit code and return a reusable identity.
pub async fn connect_verify(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<ConnectVerifyRequest>,
) -> Result<Json<ConnectVerifyOk>, (StatusCode, Json<Value>)> {
    let pepper = sso_pepper_from_env();
    let pepper = require_sso_pepper(pepper.as_deref())?;
    let email = normalize_email(&body.email)?;
    let code = normalize_code(&body.code)?;

    let atrium_body = atrium_run(
        "teams-authorize-verify",
        serde_json::json!({ "name": email, "code": code }),
    )
    .await?;

    let (nsec, pubkey, pubkey_bytes) = derive_identity(pepper.as_bytes(), &email)?;
    let reused = pubkey_already_known(&state, &headers, &pubkey_bytes).await;
    let display_name = display_name_from_atrium(&atrium_body, &email);

    tracing::info!(
        pubkey_prefix = %&pubkey[..8.min(pubkey.len())],
        reused,
        "web sso verify ok"
    );

    Ok(Json(ConnectVerifyOk {
        ok: true,
        reused,
        display_name,
        redirect: "/".to_string(),
        nsec,
        pubkey,
    }))
}

fn sso_pepper_from_env() -> Option<String> {
    std::env::var("BUZZ_SSO_PEPPER")
        .ok()
        .filter(|value| !value.is_empty())
}

fn non_empty_env(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
}

/// Atrium origin for web SSO proxy (`POST /graphOps/api/run`).
///
/// Prefers `BUZZ_ATRIUM_BASE` so relay SSO stays independent of `ATRIUM_BASE`,
/// which agents and `atrium-connect` use for their own Atrium sessions.
fn atrium_base_from_env() -> String {
    non_empty_env("BUZZ_ATRIUM_BASE")
        .or_else(|| non_empty_env("ATRIUM_BASE"))
        .unwrap_or_else(|| DEFAULT_ATRIUM_BASE.to_string())
}

fn atrium_run_url(base: &str) -> String {
    format!("{}/graphOps/api/run", base.trim_end_matches('/'))
}

/// Returns the normalized email or a 400.
pub(crate) fn normalize_email(raw: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let email = raw.trim().to_lowercase();
    if !is_plausible_email(&email) {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Enter a valid work email",
        ));
    }
    Ok(email)
}

/// Returns the 6-digit code or a 400.
pub(crate) fn normalize_code(raw: &str) -> Result<String, (StatusCode, Json<Value>)> {
    let code = raw.trim();
    if !is_six_digit_code(code) {
        return Err(api_error(StatusCode::BAD_REQUEST, "Enter the 6-digit code"));
    }
    Ok(code.to_string())
}

pub(crate) fn require_sso_pepper(
    pepper: Option<&str>,
) -> Result<String, (StatusCode, Json<Value>)> {
    match pepper {
        Some(value) if !value.is_empty() => Ok(value.to_string()),
        _ => Err(api_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "SSO is not configured",
        )),
    }
}

pub(crate) fn is_plausible_email(email: &str) -> bool {
    if email.len() < 3 || email.len() > 254 || email.contains(' ') {
        return false;
    }
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.is_empty() {
        return false;
    }
    if domain.starts_with('.') || domain.ends_with('.') || !domain.contains('.') {
        return false;
    }
    !local.contains('@') && !domain.contains('@')
}

pub(crate) fn is_six_digit_code(code: &str) -> bool {
    code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit())
}

/// HMAC-SHA256(pepper, normalized email) → 32-byte secret key.
pub(crate) fn derive_sso_secret(pepper: &[u8], email: &str) -> Result<[u8; 32], String> {
    let mut mac = HmacSha256::new_from_slice(pepper).map_err(|e| e.to_string())?;
    mac.update(email.as_bytes());
    let bytes = mac.finalize().into_bytes();
    let mut secret = [0u8; 32];
    secret.copy_from_slice(&bytes);
    Ok(secret)
}

fn derive_identity(
    pepper: &[u8],
    email: &str,
) -> Result<(String, String, [u8; 32]), (StatusCode, Json<Value>)> {
    let secret_bytes = derive_sso_secret(pepper, email).map_err(|_| {
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not complete sign-in",
        )
    })?;
    let secret_key = SecretKey::from_slice(&secret_bytes).map_err(|_| {
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not complete sign-in",
        )
    })?;
    let keys = Keys::new(secret_key);
    let nsec = keys.secret_key().to_bech32().map_err(|_| {
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not complete sign-in",
        )
    })?;
    let pubkey = keys.public_key().to_hex();
    Ok((nsec, pubkey, keys.public_key().to_bytes()))
}

fn local_part(email: &str) -> String {
    email
        .split_once('@')
        .map(|(local, _)| local.to_string())
        .filter(|local| !local.is_empty())
        .unwrap_or_else(|| "member".to_string())
}

/// Prefer a real name from Atrium; never echo the full email address.
pub(crate) fn display_name_from_atrium(payload: &Value, email: &str) -> String {
    if let Some(name) = find_display_name(payload, email) {
        return name;
    }
    local_part(email)
}

fn find_display_name(value: &Value, email: &str) -> Option<String> {
    match value {
        Value::String(raw) => {
            if let Ok(parsed) = serde_json::from_str::<Value>(raw) {
                return find_display_name(&parsed, email);
            }
            None
        }
        Value::Object(map) => {
            for key in [
                "display_name",
                "displayName",
                "full_name",
                "fullName",
                "name",
            ] {
                if let Some(Value::String(candidate)) = map.get(key) {
                    if let Some(clean) = usable_display_name(candidate, email) {
                        return Some(clean);
                    }
                }
            }
            for nested in [
                "output", "stdout", "result", "data", "payload", "user", "whoami",
            ] {
                if let Some(child) = map.get(nested) {
                    if let Some(found) = find_display_name(child, email) {
                        return Some(found);
                    }
                }
            }
            None
        }
        Value::Array(items) => items.iter().find_map(|item| find_display_name(item, email)),
        _ => None,
    }
}

fn usable_display_name(raw: &str, email: &str) -> Option<String> {
    let name = raw.trim();
    if name.is_empty() || name.contains('@') || name.eq_ignore_ascii_case(email) {
        return None;
    }
    Some(name.to_string())
}

fn atrium_payload_error(body: &Value) -> Option<String> {
    if let Some(Value::String(err)) = body.get("error") {
        if !err.is_empty() {
            return Some(err.clone());
        }
    }
    if body.get("ok") == Some(&Value::Bool(false)) {
        return Some("rejected".to_string());
    }
    if let Some(Value::Number(code)) = body.get("code") {
        if code.as_i64().is_some_and(|n| n != 0) {
            return Some("rejected".to_string());
        }
    }
    None
}

async fn atrium_run(cmd: &str, args: Value) -> Result<Value, (StatusCode, Json<Value>)> {
    let url = atrium_run_url(&atrium_base_from_env());
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(ATRIUM_TIMEOUT)
        .build()
        .map_err(|_| {
            api_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the sign-in service",
            )
        })?;

    let response = client
        .post(&url)
        .json(&serde_json::json!({ "cmd": cmd, "args": args }))
        .send()
        .await
        .map_err(|_| {
            api_error(
                StatusCode::BAD_GATEWAY,
                "Could not reach the sign-in service",
            )
        })?;

    let status = response.status();
    let body = response.json::<Value>().await.unwrap_or(Value::Null);
    if !status.is_success() || atrium_payload_error(&body).is_some() {
        let message = if cmd == "teams-authorize-verify" {
            "Wrong code"
        } else {
            "Could not send code"
        };
        return Err(api_error(StatusCode::BAD_REQUEST, message));
    }
    Ok(body)
}

async fn pubkey_already_known(state: &AppState, headers: &HeaderMap, pubkey_bytes: &[u8]) -> bool {
    let raw_host = headers
        .get(axum::http::header::HOST)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    let Ok(tenant) = crate::tenant::bind_community(&state.db, raw_host).await else {
        return false;
    };
    matches!(
        state.db.get_user(tenant.community(), pubkey_bytes).await,
        Ok(Some(_))
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    // Mutex to serialize tests that mutate process environment variables.
    static ENV_MUTEX: Mutex<()> = Mutex::new(());

    fn restore_env(name: &str, previous: Option<std::ffi::OsString>) {
        if let Some(value) = previous {
            std::env::set_var(name, value);
        } else {
            std::env::remove_var(name);
        }
    }

    #[test]
    fn rejects_implausible_email() {
        assert!(normalize_email("").is_err());
        assert!(normalize_email("not-an-email").is_err());
        assert!(normalize_email("missing-domain@").is_err());
        assert!(normalize_email("@missing-local.com").is_err());
        assert!(normalize_email("spaces emma.t@example.net").is_err());
        assert!(normalize_email("nodot@localhost").is_err());
    }

    #[test]
    fn accepts_and_normalizes_email() {
        let email = normalize_email("  Avi.Zloof@EitanMedical.com  ").expect("valid");
        assert_eq!(email, "avi.zloof@eitanmedical.com");
    }

    #[test]
    fn rejects_non_six_digit_codes() {
        assert!(normalize_code("").is_err());
        assert!(normalize_code("12").is_err());
        assert!(normalize_code("12345").is_err());
        assert!(normalize_code("0421").is_err());
        assert!(normalize_code("12a456").is_err());
        assert!(normalize_code("12 456").is_err());
    }

    #[test]
    fn accepts_six_digit_code() {
        assert_eq!(normalize_code("042199").expect("valid"), "042199");
    }

    #[test]
    fn missing_pepper_disables_sso() {
        let (status, Json(body)) = require_sso_pepper(None).expect_err("unset pepper");
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(body["error"], "SSO is not configured");
        assert!(require_sso_pepper(Some("")).is_err());
    }

    #[test]
    fn present_pepper_enables_sso() {
        assert_eq!(require_sso_pepper(Some("secret")).expect("ok"), "secret");
    }

    #[test]
    fn same_email_derives_same_secret_and_pubkey() {
        let pepper = b"unit-test-pepper";
        let email = "avi.zloof@eitanmedical.com";
        let a = derive_sso_secret(pepper, email).expect("hmac");
        let b = derive_sso_secret(pepper, email).expect("hmac");
        assert_eq!(a, b);

        let (nsec_a, pubkey_a, _) = derive_identity(pepper, email).expect("keys");
        let (nsec_b, pubkey_b, _) = derive_identity(pepper, email).expect("keys");
        assert_eq!(nsec_a, nsec_b);
        assert_eq!(pubkey_a, pubkey_b);
        assert!(nsec_a.starts_with("nsec1"));
        assert_eq!(pubkey_a.len(), 64);
    }

    #[test]
    fn different_emails_derive_different_secrets() {
        let pepper = b"unit-test-pepper";
        let a = derive_sso_secret(pepper, "one@eitanmedical.com").expect("hmac");
        let b = derive_sso_secret(pepper, "two@eitanmedical.com").expect("hmac");
        assert_ne!(a, b);
    }

    #[test]
    fn display_name_prefers_atrium_name_not_email() {
        let email = "avi.zloof@eitanmedical.com";
        let payload = serde_json::json!({
            "ok": true,
            "result": { "name": "Avi Zloof", "email": email }
        });
        assert_eq!(display_name_from_atrium(&payload, email), "Avi Zloof");
    }

    #[test]
    fn display_name_falls_back_to_local_part() {
        let email = "avi.zloof@eitanmedical.com";
        let payload = serde_json::json!({ "ok": true, "name": email });
        assert_eq!(display_name_from_atrium(&payload, email), "avi.zloof");
    }

    #[test]
    fn display_name_parses_nested_json_string() {
        let email = "avi.zloof@eitanmedical.com";
        let payload = serde_json::json!({
            "code": 0,
            "output": "{\"ok\":true,\"display_name\":\"Avi Zloof\"}"
        });
        assert_eq!(display_name_from_atrium(&payload, email), "Avi Zloof");
    }

    #[test]
    fn atrium_run_url_strips_trailing_slash() {
        assert_eq!(
            atrium_run_url("https://atrium.deveitaninsights.com/"),
            "https://atrium.deveitaninsights.com/graphOps/api/run"
        );
    }

    #[test]
    fn atrium_base_env_precedence() {
        let _guard = ENV_MUTEX.lock().unwrap();
        let previous_buzz = std::env::var_os("BUZZ_ATRIUM_BASE");
        let previous_atrium = std::env::var_os("ATRIUM_BASE");

        std::env::set_var("BUZZ_ATRIUM_BASE", "https://buzz-atrium.example");
        std::env::set_var("ATRIUM_BASE", "http://127.0.0.1:18771");
        assert_eq!(
            atrium_base_from_env(),
            "https://buzz-atrium.example"
        );

        std::env::remove_var("BUZZ_ATRIUM_BASE");
        std::env::set_var("ATRIUM_BASE", "http://127.0.0.1:18771");
        assert_eq!(atrium_base_from_env(), "http://127.0.0.1:18771");

        std::env::remove_var("BUZZ_ATRIUM_BASE");
        std::env::remove_var("ATRIUM_BASE");
        assert_eq!(atrium_base_from_env(), DEFAULT_ATRIUM_BASE);

        restore_env("BUZZ_ATRIUM_BASE", previous_buzz);
        restore_env("ATRIUM_BASE", previous_atrium);
    }
}
