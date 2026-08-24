//! Verify a public tunnel URL serves the same content as a local loopback origin.

use std::time::{Duration, Instant};

use reqwest::Client;
use sha2::{Digest, Sha256};

const VERIFY_TIMEOUT: Duration = Duration::from_secs(90);
const VERIFY_POLL: Duration = Duration::from_secs(3);

fn sha256_hex(body: &[u8]) -> String {
    hex::encode(Sha256::digest(body))
}

async fn fetch_body(client: &Client, url: &str) -> Result<Vec<u8>, String> {
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("GET {url} failed: {e}"))?;
    let status = response.status();
    let body = response
        .bytes()
        .await
        .map_err(|e| format!("read body from {url}: {e}"))?
        .to_vec();
    if !status.is_success() {
        return Err(format!("HTTP {status}"));
    }
    Ok(body)
}

/// Poll until tunnel and local loopback return identical SHA-256 response bodies.
pub async fn verify_tunnel_serves_local_origin(
    client: &Client,
    local_url: &str,
    tunnel_url: &str,
) -> Result<(), String> {
    let deadline = Instant::now() + VERIFY_TIMEOUT;
    let mut last_tunnel_error = "tunnel not reachable".to_string();

    while Instant::now() < deadline {
        let local_body = fetch_body(client, local_url).await.map_err(|e| {
            format!("local loopback origin is not reachable at {local_url} ({e})")
        })?;
        match fetch_body(client, tunnel_url).await {
            Ok(tunnel_body) => {
                let local_hash = sha256_hex(&local_body);
                let tunnel_hash = sha256_hex(&tunnel_body);
                if local_hash == tunnel_hash {
                    return Ok(());
                }
                last_tunnel_error = format!(
                    "tunnel body SHA-256 ({}) does not match local loopback ({}) — wrong connector or ingress not on this machine",
                    &tunnel_hash[..8.min(tunnel_hash.len())],
                    &local_hash[..8.min(local_hash.len())]
                );
            }
            Err(error) => {
                last_tunnel_error = format!("tunnel {tunnel_url} returned {error}");
            }
        }
        tokio::time::sleep(VERIFY_POLL).await;
    }

    Err(format!(
        "tunnel did not serve the local origin within {}s. Last check: {last_tunnel_error}. \
         Atlas may have returned success without creating Cloudflare ingress.",
        VERIFY_TIMEOUT.as_secs()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_hex_differs_for_different_bodies() {
        assert_eq!(
            sha256_hex(b"local-page"),
            "5515a23848ba169b5fc78d6618f5923eb6503c69d2592d87fe18f659cc1ff429"
        );
        assert_ne!(sha256_hex(b"local-page"), sha256_hex(b"foreign-page"));
    }
}
