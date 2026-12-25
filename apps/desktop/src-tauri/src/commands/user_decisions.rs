//! User approval is tied to the prompt rendered locally, even if another peer
//! later reuses a wire ID. No wire-format or persisted history changes.
use super::*;
use std::sync::atomic::AtomicU64;

pub(crate) fn next_decision_id() -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

#[tauri::command(async)]
pub fn get_pending_pairing_request(
    state: State<'_, AppState>,
) -> Result<Option<PendingPairingRequestDto>, String> {
    let request = state
        .pending_pairing_request
        .lock()
        .map_err(|error| error.to_string())?;
    Ok(request.as_ref().map(pending_pairing_request_to_dto))
}

#[tauri::command(async)]
pub fn get_pending_receive_offer(
    state: State<'_, AppState>,
) -> Result<Option<PendingReceiveOfferDto>, String> {
    let offer = state
        .pending_receive_offer
        .lock()
        .map_err(|error| error.to_string())?;
    Ok(offer.as_ref().map(pending_offer_to_dto))
}

fn take_pending<T>(
    slot: &Mutex<Option<T>>,
    matches: impl FnOnce(&T) -> bool,
    missing: &str,
    replaced: &str,
) -> Result<T, String> {
    let mut pending = slot.lock().map_err(|error| error.to_string())?;
    if let Some(item) = pending.as_ref() {
        if !matches(item) {
            return Err(replaced.to_string());
        }
    }
    pending.take().ok_or_else(|| missing.to_string())
}

#[tauri::command(async)]
pub fn respond_pairing_request(
    state: State<'_, AppState>,
    decision_id: u64,
    request_id: String,
    accept: bool,
) -> Result<(), String> {
    let request = take_pending(
        &state.pending_pairing_request,
        |request| request.decision_id == decision_id && request.request_id == request_id,
        "当前没有等待确认的配对请求",
        "配对请求已变更或过期，请重新核对",
    )?;
    let (lock, wake) = &*request.decision;
    let mut decision = lock.lock().map_err(|error| error.to_string())?;
    if decision.is_some() {
        return Err("当前没有等待确认的配对请求".to_string());
    }
    *decision = Some(if accept {
        ReceiveDecision::Accept
    } else {
        ReceiveDecision::Decline
    });
    wake.notify_all();
    Ok(())
}

#[tauri::command(async)]
pub fn respond_receive_offer(
    state: State<'_, AppState>,
    decision_id: u64,
    transfer_id: String,
    accept: bool,
) -> Result<(), String> {
    let offer = take_pending(
        &state.pending_receive_offer,
        |offer| offer.decision_id == decision_id && offer.transfer_id == transfer_id,
        "当前没有等待确认的接收请求",
        "该传输请求已变更或过期，请重新确认",
    )?;
    let (lock, wake) = &*offer.decision;
    let mut decision = lock.lock().map_err(|error| error.to_string())?;
    if decision.is_some() {
        return Err("该传输请求已变更或过期，请重新确认".to_string());
    }
    let next = TransferStatusState {
        direction: "receive".to_string(),
        phase: if accept { "accepted" } else { "declined" }.to_string(),
        root_name: Some(offer.root_name),
        file_count: offer.file_count,
        file_index: 0,
        current_file: None,
        bytes_transferred: if accept {
            offer
                .resume_summary
                .map_or(0, |summary| summary.received_bytes)
        } else {
            0
        },
        total_bytes: offer.total_bytes,
        message: if accept {
            "已接受，等待对方开始发送"
        } else {
            "已拒绝这次传输"
        }
        .to_string(),
        updated_at_ms: now_ms(),
    };
    // Ensure the status cannot go backwards if the worker completes immediately.
    receive::publish_receive_status(&state.transfer_status, &state.receive_transfer_status, next);
    *decision = Some(if accept {
        ReceiveDecision::Accept
    } else {
        ReceiveDecision::Decline
    });
    wake.notify_all();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_response_cannot_consume_another_prompt_with_the_same_wire_id() {
        let old = next_decision_id();
        let new = next_decision_id();
        let slot = Mutex::new(Some((new, "same")));
        let answer = |id, wire| take_pending(&slot, |item| *item == (id, wire), "gone", "changed");
        assert_eq!(answer(old, "same").unwrap_err(), "changed");
        assert_eq!(answer(new, "another").unwrap_err(), "changed");
        assert_eq!(answer(new, "same").unwrap(), (new, "same"));
        assert_eq!(answer(new, "same").unwrap_err(), "gone");
    }

    #[test]
    fn concurrent_answers_can_only_consume_one_prompt() {
        let slot = Mutex::new(Some(7));
        let answer = || take_pending(&slot, |value| *value == 7, "gone", "changed").is_ok();
        std::thread::scope(|scope| {
            let other = scope.spawn(answer);
            assert_ne!(answer(), other.join().unwrap());
        });
    }
}
