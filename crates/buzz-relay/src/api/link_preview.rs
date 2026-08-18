//! NIP-98 authenticated link-preview fetch proxy for the web SPA.
//!
//! Browsers cannot safely unfurl arbitrary HTTPS pages because of CORS. The
//! relay performs the same SSRF-checked fetch the desktop shell uses via Tauri.

use std::{sync::Arc, time::Duration};

use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use buzz_core::network::is_private_ip;
use futures_util::StreamExt;
use reqwest::{header::ACCEPT, redirect::Policy};
use serde::Deserialize;
use serde_json::{json, Value};
use url::Url;

use crate::{
    api::{api_error, bridge::verify_bridge_auth},
    state::AppState,
};

const MAX_PREVIEW_FETCH_BYTES: usize = 256 * 1024;
const MAX_PREVIEW_ASSET_BYTES: usize = 2 * 1024 * 1024;
const PREVIEW_FETCH_TIMEOUT: Duration = Duration::from_secs(4);
const PREVIEW_TOTAL_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_REDIRECTS: usize = 3;

#[derive(Deserialize)]
struct LinkPreviewRequest {
    href: String,
}

fn nip98_url(state: &AppState, tenant: &buzz_core::TenantContext, path: &str) -> String {
    crate::api::bridge::nip98_expected_url(&state.config.relay_url, tenant, path)
}

async fn validate_public_https_url(url: &Url) -> Result<(), String> {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return Err("link previews require an HTTPS URL without credentials".into());
    }
    if url.port().is_some_and(|port| port != 443) {
        return Err("link previews require the default HTTPS port".into());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "link preview URL has no host".to_string())?;
    resolve_public_addresses(host).await.map(|_| ())
}

async fn resolve_public_addresses(host: &str) -> Result<Vec<std::net::IpAddr>, String> {
    let host = host.to_string();
    let addresses = tokio::net::lookup_host((host.as_str(), 443))
        .await
        .map_err(|error| format!("link preview DNS resolution failed: {error}"))?
        .map(|address| address.ip())
        .collect::<Vec<_>>();

    if addresses.is_empty() {
        return Err("link preview DNS resolution returned no addresses".into());
    }
    if addresses.iter().any(is_private_ip) {
        return Err("link preview host resolved to a private or reserved address".into());
    }
    Ok(addresses)
}

async fn send_pinned_request(url: &Url, accept: &str) -> Result<reqwest::Response, String> {
    let host = url
        .host_str()
        .ok_or_else(|| "link preview URL has no host".to_string())?;
    let addresses = resolve_public_addresses(host).await?;
    let socket_addresses = addresses
        .into_iter()
        .map(|address| std::net::SocketAddr::new(address, 443))
        .collect::<Vec<_>>();
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .pool_max_idle_per_host(0)
        .resolve_to_addrs(host, &socket_addresses)
        .build()
        .map_err(|error| format!("link preview client failed: {error}"))?;
    let request = client
        .get(url.as_str())
        .header(ACCEPT, accept)
        .header(reqwest::header::USER_AGENT, "Buzz link preview proxy");

    tokio::time::timeout(PREVIEW_FETCH_TIMEOUT, request.send())
        .await
        .map_err(|_| "link preview request timed out".to_string())?
        .map_err(|error| format!("link preview request failed: {error}"))
}

fn is_html_response(response: &reqwest::Response) -> bool {
    response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(|value| {
            let mime = value.split(';').next().unwrap_or_default().trim();
            mime.eq_ignore_ascii_case("text/html")
                || mime.eq_ignore_ascii_case("application/xhtml+xml")
        })
        .unwrap_or(false)
}

async fn read_bytes_prefix(response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::with_capacity(limit.min(8192));

    while bytes.len() < limit {
        let Some(chunk) = stream.next().await else {
            break;
        };
        let chunk = chunk.map_err(|error| format!("reading link preview failed: {error}"))?;
        let remaining = limit - bytes.len();
        bytes.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
    }
    Ok(bytes)
}

async fn read_limited_bytes(response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|error| format!("reading link preview failed: {error}"))?;
        if bytes.len().saturating_add(chunk.len()) > limit {
            return Err("link preview response exceeded the size limit".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn fetch_html_inner(href: String) -> Result<Option<String>, String> {
    let mut url = Url::parse(href.trim()).map_err(|error| format!("invalid URL: {error}"))?;
    validate_public_https_url(&url).await?;

    for redirect_count in 0..=MAX_REDIRECTS {
        let response = send_pinned_request(&url, "text/html,application/xhtml+xml;q=0.9").await?;

        if response.status().is_redirection() {
            if redirect_count == MAX_REDIRECTS {
                return Ok(None);
            }
            let Some(location) = response.headers().get(reqwest::header::LOCATION) else {
                return Ok(None);
            };
            let location = location
                .to_str()
                .map_err(|_| "link preview redirect has an invalid location".to_string())?;
            url = url
                .join(location)
                .map_err(|error| format!("invalid link preview redirect: {error}"))?;
            validate_public_https_url(&url).await?;
            continue;
        }

        if !response.status().is_success() || !is_html_response(&response) {
            return Ok(None);
        }
        let body = read_bytes_prefix(response, MAX_PREVIEW_FETCH_BYTES).await?;
        return Ok(Some(String::from_utf8_lossy(&body).into_owned()));
    }

    Ok(None)
}

async fn fetch_asset_inner(href: String) -> Result<Option<Vec<u8>>, String> {
    let url = Url::parse(href.trim()).map_err(|error| format!("invalid URL: {error}"))?;
    validate_public_https_url(&url).await?;
    let response = send_pinned_request(&url, "image/*").await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let bytes = read_limited_bytes(response, MAX_PREVIEW_ASSET_BYTES).await?;
    Ok(Some(bytes))
}

async fn bind_tenant(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<buzz_core::TenantContext, (StatusCode, Json<Value>)> {
    let raw_host = headers
        .get(axum::http::header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    crate::tenant::bind_community(&state.db, raw_host)
        .await
        .map_err(|_| {
            api_error(
                StatusCode::NOT_FOUND,
                "relay: no community is configured for this host",
            )
        })
}

/// POST /link-preview — fetch HTML for sender-side link preview resolution.
pub async fn fetch_link_preview_html(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let tenant = bind_tenant(&state, &headers).await?;
    let url = nip98_url(&state, &tenant, "/link-preview");
    let (_pubkey, _event_id) = verify_bridge_auth(
        &headers,
        "POST",
        &url,
        Some(&body),
        state.config.require_auth_token,
    )?;

    let request: LinkPreviewRequest = serde_json::from_slice(&body).map_err(|_| {
        api_error(
            StatusCode::BAD_REQUEST,
            "invalid link preview request body",
        )
    })?;

    let html = tokio::time::timeout(PREVIEW_TOTAL_TIMEOUT, fetch_html_inner(request.href))
        .await
        .map_err(|_| api_error(StatusCode::GATEWAY_TIMEOUT, "link preview request timed out"))?
        .map_err(|error| api_error(StatusCode::BAD_REQUEST, &error))?;

    Ok(Json(json!({ "html": html })))
}

/// POST /link-preview/asset — fetch a preview image/icon with SSRF checks.
pub async fn fetch_link_preview_asset(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: axum::body::Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let tenant = bind_tenant(&state, &headers).await?;
    let url = nip98_url(&state, &tenant, "/link-preview/asset");
    let (_pubkey, _event_id) = verify_bridge_auth(
        &headers,
        "POST",
        &url,
        Some(&body),
        state.config.require_auth_token,
    )?;

    let request: LinkPreviewRequest = serde_json::from_slice(&body).map_err(|_| {
        api_error(
            StatusCode::BAD_REQUEST,
            "invalid link preview request body",
        )
    })?;

    let bytes = tokio::time::timeout(PREVIEW_TOTAL_TIMEOUT, fetch_asset_inner(request.href))
        .await
        .map_err(|_| api_error(StatusCode::GATEWAY_TIMEOUT, "link preview request timed out"))?
        .map_err(|error| api_error(StatusCode::BAD_REQUEST, &error))?;

    let encoded = bytes.map(|data| BASE64.encode(data));
    Ok(Json(json!({ "bytes": encoded })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_non_https_preview_urls() {
        let url = Url::parse("http://example.com").unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let result = runtime.block_on(validate_public_https_url(&url));
        assert!(result.is_err());
    }
}
