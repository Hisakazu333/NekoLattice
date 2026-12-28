//! Only the accepted offer on the current connection can be cancelled by the UI.
use super::*;
use crate::app_state::{ActiveReceive, ReceiveSource};

impl ActiveReceive {
    pub(super) fn new(stream: &std::net::TcpStream) -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            stream: stream.try_clone().ok(),
            source: std::sync::OnceLock::new(),
        }
    }

    pub(super) fn accept(&self, offer: &TransferOffer, host: &str, trust: ReceiveTrustContext) {
        let _ = self.source.set(ReceiveSource {
            // Never use a sender-controlled transfer ID as a local cancellation handle.
            id: next_decision_id(),
            sender_device_id: if trust == ReceiveTrustContext::Untrusted {
                None
            } else {
                offer.sender_device_id.clone()
            },
            sender_device_name: offer.sender_device_name.clone(),
            host: if host.parse::<std::net::IpAddr>().is_ok() {
                host
            } else {
                "iroh"
            }
            .to_string(),
            root_name: offer.root_name.clone(),
            file_count: offer.file_count,
        });
    }

    pub(super) fn stop(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
        // Wake a read blocked on a slow peer, without closing either listener.
        if let Some(stream) = &self.stream {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    pub(super) fn progress(&self, event: TransferProgressEvent) -> Option<TransferStatusState> {
        let source = self.source.get()?;
        let mut status =
            status_from_progress_event("receive", Some(source.root_name.clone()), event)?;
        status.file_count = source.file_count;
        Some(status)
    }
}

fn cancel_matching(active: Option<&ActiveReceive>, id: u64) -> Result<(), String> {
    let active = active
        .filter(|task| task.source.get().is_some_and(|source| source.id == id))
        .ok_or_else(|| "该接收任务已结束或变更".to_string())?;
    active.stop();
    Ok(())
}

#[tauri::command(async)]
pub fn cancel_current_receive(state: State<'_, AppState>, id: u64) -> Result<(), String> {
    let active = state
        .active_receive
        .lock()
        .map_err(|error| error.to_string())?;
    cancel_matching(active.as_deref(), id)
}

pub(crate) fn receive_snapshot(state: &AppState) -> Result<Option<TransferStatusDto>, String> {
    // Keep the connection slot stable while reading its progress snapshot.
    let active = state
        .active_receive
        .lock()
        .map_err(|error| error.to_string())?;
    let progress = state
        .receive_transfer_status
        .lock()
        .map_err(|error| error.to_string())?;
    Ok(progress.as_ref().map(|status| {
        let mut dto = transfer_status_to_dto(status);
        if matches!(
            status.phase.as_str(),
            "accepted" | "auto_accepted" | "transferring" | "verifying"
        ) {
            dto.receive = active.as_ref().and_then(|task| task.source.get().cloned());
        }
        dto
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use std::net::{TcpListener, TcpStream};
    #[test]
    fn only_accepted_current_offer_is_cancellable_and_listener_survives() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let mut peer = TcpStream::connect(addr).unwrap();
        peer.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let (socket, _) = listener.accept().unwrap();
        let transfer = ActiveReceive::new(&socket);
        assert!(cancel_matching(Some(&transfer), 0).is_err());
        let offer = TransferOffer::new("same-id", "photo.jpg", Vec::new());
        transfer.accept(&offer, "127.0.0.1", ReceiveTrustContext::Untrusted);
        let id = transfer.source.get().unwrap().id;
        cancel_matching(Some(&transfer), id).unwrap();
        assert!(transfer.cancelled.load(Ordering::SeqCst));
        assert_eq!(peer.read(&mut [0]).unwrap(), 0);

        let _peer2 = TcpStream::connect(addr).unwrap();
        let (socket2, _) = listener.accept().unwrap();
        let next = ActiveReceive::new(&socket2);
        next.accept(
            &offer,
            "127.0.0.1",
            ReceiveTrustContext::AuthenticatedTrusted,
        );
        assert_ne!(next.source.get().unwrap().id, id);
        assert!(cancel_matching(Some(&next), id).is_err());
        assert!(!next.cancelled.load(Ordering::SeqCst));
        assert!(cancel_matching(None, id).is_err());
    }

    #[test]
    fn progress_retains_offer_name_and_count_through_verification() {
        let task = ActiveReceive {
            cancelled: AtomicBool::new(false),
            stream: None,
            source: std::sync::OnceLock::new(),
        };
        let mut offer = TransferOffer::new("shared", "Photos", Vec::new());
        offer.file_count = 2;
        offer.sender_device_id = Some("studio".into());
        task.accept(
            &offer,
            "127.0.0.1",
            ReceiveTrustContext::AuthenticatedTrusted,
        );
        let status = task
            .progress(TransferProgressEvent::Verifying {
                manifest_path: "Photos/p.png".into(),
                bytes_transferred: 24,
                total_bytes: 48,
            })
            .unwrap();
        assert_eq!(
            task.source.get().unwrap().sender_device_id.as_deref(),
            Some("studio")
        );
        assert_eq!(status.root_name.as_deref(), Some("Photos"));
        assert_eq!(status.file_count, 2);
        assert_eq!(transfer_status_to_dto(&status).progress, 0.5);
    }
}
