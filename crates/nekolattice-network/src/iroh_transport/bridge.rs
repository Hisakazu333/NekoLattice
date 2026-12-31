//! A synchronous socket plus the task forwarding its writes to QUIC.
use std::io::{self, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::time::Duration;

use iroh::endpoint::{RecvStream, SendStream};
use nekolattice_core::NekoDropResult;
use tokio::io::AsyncWriteExt;
use tokio::task::JoinHandle;

use super::{network_error, runtime};
use crate::transport::{TransportStream, TCP_IO_STALL_TIMEOUT};

pub(crate) struct Bridge {
    socket: TcpStream,
    sending: JoinHandle<NekoDropResult<SendStream>>,
}

impl Bridge {
    pub(super) async fn start(mut send: SendStream, mut recv: RecvStream) -> NekoDropResult<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").map_err(network_error)?;
        let addr = listener.local_addr().map_err(network_error)?;
        let bridge = tokio::net::TcpStream::connect(addr)
            .await
            .map_err(network_error)?;
        let (mut socket, _) = listener.accept().map_err(network_error)?;
        socket.set_nodelay(true).map_err(network_error)?;
        socket.set_io_timeout(TCP_IO_STALL_TIMEOUT)?;

        let (mut reader, mut writer) = bridge.into_split();
        let sending = tokio::spawn(async move {
            tokio::io::copy(&mut reader, &mut send)
                .await
                .map_err(network_error)?;
            send.finish().map_err(network_error)?;
            Ok(send)
        });
        tokio::spawn(async move {
            let _ = tokio::io::copy(&mut recv, &mut writer).await;
            let _ = writer.shutdown().await;
        });
        Ok(Self { socket, sending })
    }

    pub(super) fn into_socket(self) -> TcpStream {
        self.socket
    }

    async fn wait_for_delivery(
        mut sending: JoinHandle<NekoDropResult<SendStream>>,
    ) -> NekoDropResult<()> {
        let drain = async {
            let send = (&mut sending).await.map_err(network_error)??;
            // finish() queues a FIN. Only stopped() distinguishes acknowledgment
            // of every byte from an explicit STOP_SENDING or a lost connection.
            if let Some(code) = send.stopped().await.map_err(network_error)? {
                return Err(network_error(format!(
                    "peer stopped the send stream: {code}"
                )));
            }
            Ok(())
        };
        tokio::time::timeout(TCP_IO_STALL_TIMEOUT, drain)
            .await
            .map_err(|_| {
                sending.abort();
                network_error("timed out waiting for send acknowledgment")
            })?
    }
}

impl Read for Bridge {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        self.socket.read(buf)
    }
}

impl Write for Bridge {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.socket.write(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.socket.flush()
    }
}

impl TransportStream for Bridge {
    fn set_io_timeout(&mut self, timeout: Duration) -> NekoDropResult<()> {
        self.socket.set_io_timeout(timeout)
    }

    fn finish_send(self: Box<Self>) -> NekoDropResult<()> {
        self.socket
            .shutdown(Shutdown::Write)
            .map_err(network_error)?;
        runtime().block_on(Self::wait_for_delivery(self.sending))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::iroh_transport::IrohServer;

    #[tokio::test(start_paused = true)]
    async fn a_stalled_forwarder_is_cancelled_at_the_deadline() {
        let task = tokio::spawn(std::future::pending());
        let handle = task.abort_handle();
        let start = tokio::time::Instant::now();
        let result = Bridge::wait_for_delivery(task).await;
        assert!(result.is_err());
        assert!(start.elapsed() >= TCP_IO_STALL_TIMEOUT);
        tokio::task::yield_now().await;
        assert!(handle.is_finished());
    }

    #[test]
    fn peer_stop_is_not_a_successful_send() {
        let server = IrohServer::bind_direct_only().unwrap();
        let target = server.ticket_endpoint(false).unwrap();
        // Refuse the stream before the sender queues its FIN. Keep the
        // connection alive so this tests a stream stop, not a disconnect.
        let peer = runtime().spawn(async move {
            let incoming = server.endpoint.accept().await.unwrap();
            let connection = incoming.accept().unwrap().await.unwrap();
            let (mut reply, mut request) = connection.accept_bi().await.unwrap();
            request.stop(42u32.into()).unwrap();
            reply.write_all(b"stopped").await.unwrap();
            (server, connection, reply)
        });
        let mut client = crate::connect_endpoint(&target).unwrap();
        client.write_all(b"start").unwrap();
        let mut reply = [0; 7];
        client.read_exact(&mut reply).unwrap();
        let _peer = runtime().block_on(peer).unwrap();
        assert_eq!(&reply, b"stopped");
        assert!(client.finish_send().is_err());
    }
}
