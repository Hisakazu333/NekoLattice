//! Tauri commands run on Tokio workers. Blocking transfers use the sync transport
//! adapter, which may enter iroh's own runtime and wait for a peer's decision.
pub(super) async fn transfer_io<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::transfer_io;
    use nekolattice_network::iroh_transport::IrohServer;

    #[test]
    fn desktop_async_command_can_enter_the_sync_iroh_adapter() {
        // Mimic a Tauri async command, not a plain synchronous CLI call.
        let id = tauri::async_runtime::block_on(async {
            transfer_io(|| {
                let receiver = IrohServer::bind_direct_only().map_err(|error| error.to_string())?;
                Ok(receiver.node_id_hex())
            })
            .await
        })
        .expect("binding from a Tauri command must not nest two runtimes");
        assert!(!id.is_empty());
    }
}
