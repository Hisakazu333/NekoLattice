//! Check for silent drops of segmented UDP sends on Windows direct endpoints.
//! A successful socket call alone doesn't establish delivery. Exercise the
//! same iroh stack in both directions over loopback only.

use std::future::Future;
use std::net::Ipv4Addr;
use std::time::Duration;

use iroh::endpoint::{presets, Connection};
use iroh::{Endpoint, EndpointAddr, RelayMode};
use tokio::sync::OnceCell;
use tokio::task::JoinSet;
use tokio::time::timeout;

const ALPN: &[u8] = b"nekolattice/local-gso-check";
const PROBE_TIMEOUT: Duration = Duration::from_millis(200);
// Binding can take longer than the exchange. Once connected, don't spend
// the remaining startup budget waiting for a dropped batch.
const ECHO_TIMEOUT: Duration = Duration::from_millis(40);
const PAYLOAD_LEN: usize = 32 * 1024 + 1;

type ProbeResult<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub(super) async fn supported() -> bool {
    // This checks the local stack once per process. It cannot predict loss
    // on a particular remote route.
    static SUPPORTED: OnceCell<bool> = OnceCell::const_new();
    cached_result(&SUPPORTED, round_trip).await
}

async fn cached_result<F>(result: &OnceCell<bool>, probe: impl FnOnce() -> F) -> bool
where
    F: Future<Output = ProbeResult<bool>> + Send + 'static,
{
    *result
        .get_or_init(|| async {
            // Binding can block before yielding. Time the wait for a separate task
            // so a slow bind cannot hold up the caller. Dropping the set aborts it.
            let mut task = JoinSet::new();
            let check = probe();
            task.spawn(async move { check.await.unwrap_or(false) });
            matches!(
                timeout(PROBE_TIMEOUT, task.join_next()).await,
                Ok(Some(Ok(true)))
            )
        })
        .await
}

async fn local_endpoint() -> ProbeResult<Endpoint> {
    Ok(Endpoint::builder(presets::Minimal)
        .clear_ip_transports()
        .bind_addr((Ipv4Addr::LOCALHOST, 0))?
        .relay_mode(RelayMode::Disabled)
        .alpns(vec![ALPN.to_vec()])
        .bind()
        .await?)
}

async fn round_trip() -> ProbeResult<bool> {
    let (server, client) = tokio::try_join!(local_endpoint(), local_endpoint())?;
    let addr = server
        .bound_sockets()
        .into_iter()
        .find(|addr| addr.ip().is_loopback())
        .ok_or("no loopback socket")?;
    let target = EndpointAddr::new(server.id()).with_ip_addr(addr);
    let accept = async {
        let incoming = server.accept().await.ok_or("probe endpoint closed")?;
        ProbeResult::Ok(incoming.await?)
    };
    let connect = async { ProbeResult::Ok(client.connect(target, ALPN).await?) };
    let (sender, receiver) = tokio::try_join!(connect, accept)?;
    if receiver.remote_id() != client.id() {
        return Ok(false);
    }

    timeout(ECHO_TIMEOUT, exchange(&sender, &receiver)).await?
}

async fn exchange(sender: &Connection, receiver: &Connection) -> ProbeResult<bool> {
    // A small echo can fit in one datagram and miss the stall entirely.
    let payload: Vec<_> = (0..=u8::MAX).cycle().take(PAYLOAD_LEN).collect();
    let (mut upload, mut reply) = sender.open_bi().await?;
    upload.write_all(&payload).await?;
    upload.finish()?;
    let (mut echo, mut request) = receiver.accept_bi().await?;
    let bytes = request.read_to_end(PAYLOAD_LEN).await?;
    if bytes != payload {
        return Ok(false);
    }
    echo.write_all(&bytes).await?;
    echo.finish()?;
    // Retransmission can mask a dropped batch.
    Ok(reply.read_to_end(PAYLOAD_LEN).await? == payload
        && sender.stats().lost_packets == 0
        && receiver.stats().lost_packets == 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::oneshot;

    #[tokio::test(start_paused = true)]
    async fn only_a_successful_probe_allows_offload() {
        assert!(cached_result(&OnceCell::new(), async || Ok(true)).await);
        assert!(!cached_result(&OnceCell::new(), async || Ok(false)).await);
        let unavailable = async || Err("loopback unavailable".into());
        assert!(!cached_result(&OnceCell::new(), unavailable).await);
    }

    #[tokio::test(start_paused = true)]
    async fn concurrent_binds_share_the_timeout_and_keep_the_fallback() {
        let result = OnceCell::new();
        let (mut sender, receiver) = oneshot::channel();
        let stalled = || async move { Ok(receiver.await?) };
        let (first, second) = tokio::join!(
            biased;
            cached_result(&result, stalled),
            cached_result(&result, async || Ok(true)),
        );
        assert!(!first && !second);
        timeout(PROBE_TIMEOUT, sender.closed()).await.unwrap();
        assert!(!cached_result(&result, async || Ok(true)).await);
    }
}
