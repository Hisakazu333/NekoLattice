use super::*;

#[test]
fn profile_never_mounts_the_host_or_uses_the_network() {
    let container = profile();
    assert_eq!(container.image.as_deref(), Some(IMAGE));
    let pty = shell();
    assert_eq!(pty.user, Some("65534:65534"));
    assert_eq!(pty.tty, Some(true));
    assert_eq!(pty.working_dir, Some("/workspace"));
    assert_eq!(pty.privileged, Some(false));
    assert_eq!(container.user.as_deref(), Some("65533:65533"));
    assert_ne!(container.user.as_deref(), pty.user);
    assert_eq!(container.tty, Some(false));
    assert_eq!(container.network_disabled, Some(true));
    assert!(container.volumes.is_none());
    let host = container.host_config.unwrap();
    assert!(host.mounts.is_none() && host.binds.is_none() && host.volumes_from.is_none());
    assert_eq!(host.cap_drop, Some(vec!["ALL".into()]));
    assert_eq!(host.network_mode.as_deref(), Some("none"));
    assert_eq!(host.readonly_rootfs, Some(true));
    assert_eq!(host.auto_remove, Some(true));
    assert_ne!(host.privileged, Some(true));
    assert_eq!(host.log_config.unwrap().typ.as_deref(), Some("none"));
    assert_eq!(host.security_opt.unwrap(), ["no-new-privileges:true"]);
}

#[test]
fn output_and_input_are_bounded() {
    let mut output = Output::default();
    output.append(&vec![42u8; CHUNK * (LIMIT + 2)]);
    assert_eq!(output.queue.len(), LIMIT);
    let (chunks, lost, ended) = output.drain(2048);
    assert_eq!((chunks.len(), lost, ended), (8, 2 * CHUNK as u64, false));
    assert_eq!(output.drain(1).1, 0);
}

#[test]
#[ignore = "requires a local Docker engine and the documented offline image"]
fn local_container_real_pty_resize_interrupt_exit() {
    use std::time::Instant;
    assert!(available(), "local engine unavailable");
    let pty = Pty::launch().unwrap();
    let wait = |expected: &str| {
        let until = Instant::now() + Duration::from_secs(12);
        let mut message = String::new();
        loop {
            let mut state = pty.state();
            assert!(
                !state.failed,
                "session stopped during {expected}: {message}"
            );
            for chunk in state.drain(8).0 {
                message.push_str(&String::from_utf8_lossy(&chunk.bytes));
            }
            if message.contains(expected) {
                break;
            }
            assert!(Instant::now() < until, "missing {expected} in {message:?}");
            drop(state);
            thread::sleep(Duration::from_millis(30));
        }
    };
    wait("$ ");
    pty.resize(95, 28).unwrap();
    pty.input(b"stty size\r".to_vec()).unwrap();
    wait("28 95");
    pty.input(b"pwd; id -u\r".to_vec()).unwrap();
    wait("65534");
    pty.input(b"ip addr show lo\r".to_vec()).unwrap();
    wait("127.0.0.1");
    pty.input(b"sleep 30\r".to_vec()).unwrap();
    wait("sleep 30");
    pty.input(vec![3]).unwrap();
    wait("$ ");
    pty.input(b"exit\r".to_vec()).unwrap();
    let start = Instant::now();
    while !pty.state().exited {
        assert!(start.elapsed() < Duration::from_secs(6));
        thread::sleep(Duration::from_millis(20));
    }
}

#[test]
#[ignore = "requires a local Docker engine and the documented offline image"]
fn local_container_self_destructs_if_the_target_disappears() {
    scheduler().unwrap().block_on(async {
        let client = engine().await.unwrap();
        let id = client.create_container(None, profile()).await.unwrap().id;
        let (_tx, rx) = mpsc::channel(1);
        let output = Mutex::new(Output::default());
        let active = async {
            loop {
                if output.lock().unwrap().ready {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        };
        // Drop only the Docker streams, as if the app was killed. Do not run
        // the normal Pty::drop + forced removal path before inspecting the lease.
        let ready = tokio::select! {
            _ = interact(&client, &id, rx, &output) => false,
            ready = timeout(SETUP, active) => ready.is_ok(),
        };
        let gone = timeout(Duration::from_secs(20), async {
            loop {
                if matches!(
                    client.inspect_container(&id, None).await,
                    Err(bollard::errors::Error::DockerResponseServerError {
                        status_code: 404,
                        ..
                    })
                ) {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(150)).await;
            }
        })
        .await;
        if gone.is_err() {
            let _ = client
                .remove_container(
                    &id,
                    Some(RemoveContainerOptions {
                        force: true,
                        ..Default::default()
                    }),
                )
                .await;
        }
        assert!(ready, "the test must lose an active shell");
        assert!(gone.is_ok(), "no PTY should outlive its target's lease");
    })
}
