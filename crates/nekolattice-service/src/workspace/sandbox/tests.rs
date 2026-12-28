use super::*;

// Exercise Bollard's real Unix transport without requiring a running daemon.
// A cold container can take longer than a normal engine operation.
#[cfg(unix)]
#[test]
fn a_slow_container_start_has_its_own_deadline() {
    use tokio::{io::AsyncReadExt, net::UnixListener};

    scheduler().unwrap().block_on(async {
        let unique = super::super::token().unwrap();
        let path = std::env::temp_dir().join(format!("nl-{}.sock", &unique[..16]));
        let listener = UnixListener::bind(&path).unwrap();
        let client =
            Docker::connect_with_local(path.to_str().unwrap(), 1, API_DEFAULT_VERSION).unwrap();
        let server = async {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut buf = [0; 1024];
            let mut read = 0;
            while !buf[..read].windows(4).any(|part| part == b"\r\n\r\n") {
                let n = stream.read(&mut buf[read..]).await.unwrap();
                assert!(n > 0);
                read += n;
            }
            let request = String::from_utf8_lossy(&buf[..read]);
            assert!(request.starts_with("POST ") && request.contains("/containers/cold/start"));
            tokio::time::sleep(Duration::from_millis(1200)).await;
            let _ = stream
                .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                .await;
        };
        let (result, served) =
            tokio::join!(start_container(&client, "cold"), timeout(SETUP, server));
        std::fs::remove_file(path).unwrap();
        served.unwrap();
        assert_eq!(result, Ok(()));
        assert_eq!(client.timeout(), Duration::from_secs(1));
    });
}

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
            result = interact(&client, &id, rx, &output) => Err(format!("early exit: {result:?}")),
            ready = timeout(SETUP, active) => ready.map_err(|_| "startup timed out".to_owned()),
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
        assert!(
            ready.is_ok(),
            "the test must lose an active shell: {ready:?}"
        );
        assert!(gone.is_ok(), "no PTY should outlive its target's lease");
    })
}
