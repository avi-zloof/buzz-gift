use futures_util::StreamExt;
use serde::Serialize;
use serde_json::Value;
use std::net::IpAddr;
use std::time::Duration;
use url::Url;

const CONNECT_SSO_REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_CONNECT_SSO_RESPONSE_BYTES: usize = 64 * 1024;
const PUBLIC_IP_REQUEST_TIMEOUT: Duration = Duration::from_secs(8);
const PUBLIC_EGRESS_IP_URL: &str = "https://api.ipify.org";

fn connect_sso_url(relay_url: &str, path: &str) -> Result<Url, String> {
    if path != "/connect/email" && path != "/connect/verify" {
        return Err("unsupported connect path".to_string());
    }

    let mut url = Url::parse(relay_url.trim()).map_err(|_| "invalid relay URL".to_string())?;
    let http_scheme = match url.scheme() {
        "wss" => "https",
        "ws" => "http",
        _ => return Err("relay URL must use ws:// or wss://".to_string()),
    };
    url.set_scheme(http_scheme)
        .map_err(|_| "invalid relay URL scheme".to_string())?;

    if !url.username().is_empty() || url.password().is_some() {
        return Err("relay URL must not contain credentials".to_string());
    }

    let base_path = url.path().trim_end_matches('/');
    url.set_path(&format!("{base_path}{path}"));
    url.set_query(None);
    url.set_fragment(None);
    Ok(url)
}

fn connect_sso_network_error(path: &str) -> String {
    if path == "/connect/email" {
        "Could not send code".to_string()
    } else {
        "Could not complete sign-in".to_string()
    }
}

fn parse_public_egress_ip(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    trimmed
        .parse::<IpAddr>()
        .map(|ip| ip.to_string())
        .map_err(|_| "Could not determine public IP".to_string())
}

#[derive(Debug, Serialize)]
pub struct ConnectSsoHttpResult {
    pub status: u16,
    pub body: Value,
}

/// POST `/connect/email` or `/connect/verify` through native networking.
///
/// Desktop WebKit is `https://tauri.localhost`, so webview `fetch` hits CORS
/// on a restrictive relay allowlist. The response JSON is returned as-is
/// (including a one-time `nsec` on verify). Callers must not log the body.
#[tauri::command]
pub async fn connect_sso_http(
    relay_url: String,
    path: String,
    body: Value,
) -> Result<ConnectSsoHttpResult, String> {
    let url = connect_sso_url(&relay_url, &path)?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| connect_sso_network_error(&path))?;
    let response = client
        .post(url)
        .timeout(CONNECT_SSO_REQUEST_TIMEOUT)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .json(&body)
        .send()
        .await
        .map_err(|_| connect_sso_network_error(&path))?;

    let status = response.status().as_u16();
    let parsed = read_connect_sso_json(response, &path).await?;
    Ok(ConnectSsoHttpResult {
        status,
        body: parsed,
    })
}

async fn read_connect_sso_json(response: reqwest::Response, path: &str) -> Result<Value, String> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_CONNECT_SSO_RESPONSE_BYTES as u64)
    {
        return Err(connect_sso_network_error(path));
    }

    let mut stream = response.bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|_| connect_sso_network_error(path))?;
        if bytes.len().saturating_add(chunk.len()) > MAX_CONNECT_SSO_RESPONSE_BYTES {
            return Err(connect_sso_network_error(path));
        }
        bytes.extend_from_slice(&chunk);
    }

    if bytes.is_empty() {
        return Ok(Value::Object(serde_json::Map::new()));
    }
    Ok(serde_json::from_slice(&bytes).unwrap_or_else(|_| Value::Object(serde_json::Map::new())))
}

/// Public egress IP this machine uses for allowlist debug. Never logs secrets.
#[tauri::command]
pub async fn fetch_public_egress_ip() -> Result<String, String> {
    fetch_public_egress_ip_from(PUBLIC_EGRESS_IP_URL).await
}

async fn fetch_public_egress_ip_from(url: &str) -> Result<String, String> {
    let parsed = Url::parse(url).map_err(|_| "Could not determine public IP".to_string())?;
    if parsed.scheme() != "https" && parsed.scheme() != "http" {
        return Err("Could not determine public IP".to_string());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not determine public IP".to_string())?;
    let response = client
        .get(parsed)
        .timeout(PUBLIC_IP_REQUEST_TIMEOUT)
        .send()
        .await
        .map_err(|_| "Could not determine public IP".to_string())?;
    if !response.status().is_success() {
        return Err("Could not determine public IP".to_string());
    }
    let text = response
        .text()
        .await
        .map_err(|_| "Could not determine public IP".to_string())?;
    parse_public_egress_ip(&text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        extract::Json,
        http::StatusCode,
        response::Redirect,
        routing::{get, post},
        Router,
    };

    async fn test_http_server(router: Router) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        });
        format!("{address}")
    }

    #[test]
    fn converts_relay_urls_to_connect_paths() {
        assert_eq!(
            connect_sso_url("wss://buzz2.aviz.co.il", "/connect/email")
                .unwrap()
                .as_str(),
            "https://buzz2.aviz.co.il/connect/email"
        );
        assert_eq!(
            connect_sso_url("ws://localhost:3000/", "/connect/verify")
                .unwrap()
                .as_str(),
            "http://localhost:3000/connect/verify"
        );
    }

    #[test]
    fn rejects_non_connect_paths_schemes_and_credentials() {
        assert!(connect_sso_url("wss://buzz2.aviz.co.il", "/events").is_err());
        assert!(connect_sso_url("https://buzz2.aviz.co.il", "/connect/email").is_err());
        assert!(connect_sso_url("wss://user:secret@buzz2.aviz.co.il", "/connect/email").is_err());
    }

    #[test]
    fn maps_network_errors_to_existing_copy() {
        assert_eq!(
            connect_sso_network_error("/connect/email"),
            "Could not send code"
        );
        assert_eq!(
            connect_sso_network_error("/connect/verify"),
            "Could not complete sign-in"
        );
    }

    #[test]
    fn parses_plain_public_ip() {
        assert_eq!(
            parse_public_egress_ip(" 203.0.113.10 \n").unwrap(),
            "203.0.113.10"
        );
        assert!(parse_public_egress_ip("not-an-ip").is_err());
        assert!(parse_public_egress_ip("").is_err());
    }

    #[tokio::test]
    async fn posts_connect_email_without_webview_cors() {
        let address = test_http_server(Router::new().route(
            "/connect/email",
            post(|Json(body): Json<Value>| async move {
                assert_eq!(body["email"], "ada@company.com");
                Json(serde_json::json!({ "ok": true }))
            }),
        ))
        .await;

        let result = connect_sso_http(
            format!("ws://{address}"),
            "/connect/email".to_string(),
            serde_json::json!({ "email": "ada@company.com" }),
        )
        .await
        .unwrap();
        assert_eq!(result.status, 200);
        assert_eq!(result.body["ok"], true);
    }

    #[tokio::test]
    async fn returns_json_error_body_for_wrong_code() {
        let address = test_http_server(Router::new().route(
            "/connect/verify",
            post(|| async {
                (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({ "error": "Wrong code" })),
                )
            }),
        ))
        .await;

        let result = connect_sso_http(
            format!("ws://{address}"),
            "/connect/verify".to_string(),
            serde_json::json!({ "email": "ada@company.com", "code": "000000" }),
        )
        .await
        .unwrap();
        assert_eq!(result.status, 400);
        assert_eq!(result.body["error"], "Wrong code");
        assert!(result.body.get("nsec").is_none());
    }

    #[tokio::test]
    async fn refuses_connect_redirects() {
        let address = test_http_server(Router::new().route(
            "/connect/email",
            post(|| async { Redirect::temporary("http://127.0.0.1:1/private") }),
        ))
        .await;

        let result = connect_sso_http(
            format!("ws://{address}"),
            "/connect/email".to_string(),
            serde_json::json!({ "email": "ada@company.com" }),
        )
        .await
        .unwrap();
        assert_eq!(result.status, 307);
    }

    #[tokio::test]
    async fn maps_unreachable_relay_to_send_code_copy() {
        let error = connect_sso_http(
            "ws://127.0.0.1:1".to_string(),
            "/connect/email".to_string(),
            serde_json::json!({ "email": "ada@company.com" }),
        )
        .await
        .unwrap_err();
        assert_eq!(error, "Could not send code");
    }

    #[tokio::test]
    async fn reads_public_egress_ip_without_webview_cors() {
        let address =
            test_http_server(Router::new().route("/", get(|| async { "203.0.113.10\n" }))).await;

        let ip = fetch_public_egress_ip_from(&format!("http://{address}/"))
            .await
            .unwrap();
        assert_eq!(ip, "203.0.113.10");
    }
}
