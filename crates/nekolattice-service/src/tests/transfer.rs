//! Plain transfer workflow: connection codes, directory transfer, resume, receiver
//! decline and space checks, and the iroh direct loopback transfer.

use super::*;

#[test]
fn creates_and_parses_connection_code() {
    let code = connection_code_for_endpoint(Endpoint::tcp("127.0.0.1", 45821), Some("Desktop PC"))
        .unwrap();
    let endpoint = endpoint_from_connection_code(&code).unwrap();

    assert_eq!(endpoint, Endpoint::tcp("127.0.0.1", 45821));
    assert!(code.contains("name=Desktop%20PC"));
}

#[test]
fn service_sends_selected_directory_and_receiver_writes_verified_files() {
    let dir = unique_temp_dir("service-loopback");
    let source_root = dir.join("source").join("drop");
    let receive_dir = dir.join("receive");
    fs::create_dir_all(source_root.join("nested")).unwrap();
    fs::create_dir_all(&receive_dir).unwrap();
    fs::write(source_root.join("nested").join("one.txt"), b"one").unwrap();
    fs::write(source_root.join("two.txt"), b"two").unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());

    let receiver = thread::spawn({
        let receive_dir = receive_dir.clone();
        move || accept_transfer(&listener, &receive_dir)
    });

    let send_report = send_paths(&endpoint, &[source_root]).unwrap();
    let receive_report = receiver.join().unwrap().unwrap();

    assert_eq!(send_report.plan.file_count(), 2);
    assert_eq!(send_report.sent_files.len(), 2);
    assert_eq!(
        receive_report.security_mode,
        TransferSecurityMode::LegacyPlain
    );
    assert_eq!(receive_report.files.len(), 2);
    assert_eq!(receive_report.bundle, None);
    assert!(receive_report.files.iter().all(|file| file.verified));
    assert_eq!(
        fs::read_to_string(receive_dir.join("drop/nested/one.txt")).unwrap(),
        "one"
    );
    assert_eq!(
        fs::read_to_string(receive_dir.join("drop/two.txt")).unwrap(),
        "two"
    );

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_new_zero_byte_file_and_an_already_present_one_both_transfer_over_tcp() {
    let dir = unique_temp_dir("service-empty-file");
    let source_root = dir.join("source").join("drop");
    let receive_dir = dir.join("receive");
    fs::create_dir_all(source_root.join("folder")).unwrap();
    fs::create_dir_all(&receive_dir).unwrap();
    fs::write(source_root.join("folder/empty.txt"), []).unwrap();
    let dest = receive_dir.join("drop/folder/empty.txt");
    for _ in 0..2 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());
        let receiver = thread::spawn({
            let receive_dir = receive_dir.clone();
            move || accept_transfer(&listener, &receive_dir)
        });
        let sent = send_paths(&endpoint, std::slice::from_ref(&source_root));
        let received = receiver.join().unwrap();
        if sent.is_err() || received.is_err() {
            fs::remove_dir_all(&dir).unwrap();
        }
        let received = received.unwrap();
        assert_eq!(sent.unwrap().sent_files.len(), 1);
        assert_eq!(received.files.len(), 1);
        assert!(received.files[0].verified);
        assert_eq!(received.files[0].bytes_written, 0);
        assert_eq!(
            received.files[0].sha256,
            nekolattice_storage::sha256_file(&dest).unwrap().value
        );
        assert_eq!(fs::metadata(&dest).unwrap().len(), 0);
        assert!(!dest.with_file_name("empty.txt.nekodrop-part").exists());
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn service_resumes_transfer_from_existing_partial_file() {
    let dir = unique_temp_dir("service-resume");
    let source_root = dir.join("source").join("drop");
    let receive_dir = dir.join("receive");
    fs::create_dir_all(&source_root).unwrap();
    fs::create_dir_all(receive_dir.join("drop")).unwrap();
    fs::write(source_root.join("sample.txt"), b"hello world").unwrap();
    fs::write(receive_dir.join("drop/sample.txt.nekodrop-part"), b"hello ").unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());

    let receiver = thread::spawn({
        let receive_dir = receive_dir.clone();
        move || accept_transfer(&listener, &receive_dir)
    });

    let send_report = send_paths(&endpoint, &[source_root]).unwrap();
    let receive_report = receiver.join().unwrap().unwrap();

    assert_eq!(send_report.sent_files.len(), 1);
    assert_eq!(send_report.sent_files[0].bytes_sent, 5);
    assert_eq!(receive_report.files.len(), 1);
    assert_eq!(
        fs::read_to_string(receive_dir.join("drop/sample.txt")).unwrap(),
        "hello world"
    );
    assert!(!receive_dir.join("drop/sample.txt.nekodrop-part").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn resumed_receive_progress_counts_all_chunks_once_on_plain_and_encrypted_connections() {
    for encrypted in [false, true] {
        let dir = unique_temp_dir("cumulative-progress");
        let source = dir.join("src/drop");
        let dest = dir.join("received");
        fs::create_dir_all(&source).unwrap();
        fs::create_dir_all(dest.join("drop")).unwrap();
        let data = vec![49_u8; 512 * 1024 + 31];
        let prefix = 8192;
        for name in ["a.bin", "b.bin"] {
            fs::write(source.join(name), &data).unwrap();
            fs::write(
                dest.join(format!("drop/{name}.nekodrop-part")),
                &data[..prefix],
            )
            .unwrap();
        }
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());
        let receiver = thread::spawn({
            let dest = dest.clone();
            move || {
                let (mut stream, _) = listener.accept().unwrap();
                let mut progress = Vec::new();
                let result = accept_incoming_stream_with_encrypted_control_and_cancel(
                    &mut stream,
                    &dest,
                    &test_identity("receiver", "Receiver"),
                    |_| true,
                    |_| panic!("unexpected pairing"),
                    |event| {
                        if let TransferProgressEvent::Receiving(update) = event {
                            progress.push(update);
                        }
                    },
                    || false,
                );
                (result, progress)
            }
        });
        let sent = if encrypted {
            send_plan_with_encrypted_control_and_cancel(
                &endpoint,
                create_transfer_plan(&[source]).unwrap(),
                &test_identity("sender", "Sender"),
                |_| {},
                || false,
            )
        } else {
            send_paths(&endpoint, &[source])
        };
        let (result, progress) = receiver.join().unwrap();
        let sent = sent.unwrap();
        let IncomingSessionReport::Transfer(report) = result.unwrap() else {
            panic!("expected transfer");
        };
        assert_eq!(report.files.len(), 2);
        assert_eq!(sent.sent_files.len(), 2);
        for file in &report.files {
            assert!(file.verified);
            assert_eq!(
                file.sha256,
                nekolattice_storage::sha256_file(&file.path).unwrap().value
            );
        }
        fs::remove_dir_all(dir).unwrap();
        assert!(progress.len() > 4);
        assert_eq!(progress[0].bytes_transferred, 2 * prefix as u64);
        assert!(progress
            .windows(2)
            .all(|pair| pair[0].bytes_transferred <= pair[1].bytes_transferred));
        for value in &progress {
            let completed = (value.file_index - 1) * (data.len() - prefix);
            let net_bytes = value.file_bytes_transferred - prefix as u64;
            assert_eq!(
                value.bytes_transferred,
                (prefix * 2 + completed) as u64 + net_bytes
            );
            assert_eq!(value.total_bytes, 2 * data.len() as u64);
        }
        assert_eq!(
            progress.last().unwrap().bytes_transferred,
            2 * data.len() as u64
        );
    }
}

#[test]
fn receiver_can_decline_transfer_offer_before_files_are_sent() {
    let dir = unique_temp_dir("service-decline");
    let source_root = dir.join("source").join("drop");
    let receive_dir = dir.join("receive");
    fs::create_dir_all(&source_root).unwrap();
    fs::create_dir_all(&receive_dir).unwrap();
    fs::write(source_root.join("sample.txt"), b"declined").unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());

    let receiver = thread::spawn({
        let receive_dir = receive_dir.clone();
        move || accept_transfer_with_decision(&listener, &receive_dir, |_| false, |_| {})
    });

    let send_result = send_paths(&endpoint, &[source_root]);
    let receive_result = receiver.join().unwrap();

    assert!(send_result.is_err());
    assert!(receive_result.is_err());
    assert!(!receive_dir.join("drop/sample.txt").exists());

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn receiver_declines_transfer_when_receive_space_is_insufficient() {
    let dir = unique_temp_dir("service-space-preflight");
    let receive_dir = dir.join("receive");
    fs::create_dir_all(&receive_dir).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());

    let receiver = thread::spawn({
        let receive_dir = receive_dir.clone();
        move || accept_transfer_with_decision(&listener, &receive_dir, |_| true, |_| {})
    });

    let mut stream = connect_endpoint(&endpoint).unwrap();
    let offer = TransferOffer::new(
        "transfer-huge",
        "huge",
        vec![TransferOfferFile {
            manifest_path: "huge/video.bin".to_string(),
            size: u64::MAX,
            sha256: "0".repeat(64),
        }],
    );
    write_transfer_offer(&mut stream, &offer).unwrap();
    let decision = read_transfer_decision(&mut stream).unwrap();
    drop(stream);
    let receive_result = receiver.join().unwrap();

    assert!(!decision.accepted);
    assert!(decision
        .reason
        .as_deref()
        .unwrap_or_default()
        .contains("insufficient receive space"));
    assert!(receive_result
        .unwrap_err()
        .to_string()
        .contains("insufficient receive space"));

    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn full_transfer_over_iroh_direct_loopback() {
    // iroh 直连（禁中继）全链路：连接码 → 发送 → 接收落盘 + SHA-256 校验
    let server = nekolattice_network::iroh_transport::IrohServer::bind_direct_only().unwrap();
    let endpoint = nekolattice_network::Endpoint {
        host: server.node_id_hex(),
        port: 0,
        transport: nekolattice_network::TransportKind::Iroh,
        relay_url: server.relay_url(),
        direct_addrs: server.direct_addrs(),
    };
    let code = nekolattice_network::ConnectionTicket::new(endpoint)
        .unwrap()
        .to_code()
        .unwrap();
    assert!(code.starts_with("nekodrop-v1;transport=iroh;"));

    let dir = std::env::temp_dir().join(format!("nekodrop-iroh-e2e-{}", std::process::id()));
    let src_dir = dir.join("src");
    let recv_dir = dir.join("recv");
    std::fs::create_dir_all(&src_dir).unwrap();
    std::fs::create_dir_all(&recv_dir).unwrap();
    let payload = src_dir.join("猫掌印.txt");
    std::fs::write(&payload, "iroh service e2e 🐾").unwrap();

    std::thread::scope(|scope| {
        scope.spawn(|| {
            let mut stream = server.accept_transfer_stream().unwrap();
            let report = accept_incoming_stream(
                &mut stream,
                &recv_dir,
                |_| true,
                |_| nekolattice_protocol::PairingDecisionPayload::reject("no pairing in test"),
                |_| {},
            )
            .unwrap();
            match report {
                IncomingSessionReport::Transfer(report) => {
                    assert_eq!(report.files.len(), 1);
                    assert!(report.files[0].verified);
                    assert_eq!(
                        std::fs::read_to_string(&report.files[0].path).unwrap(),
                        "iroh service e2e 🐾"
                    );
                }
                IncomingSessionReport::Pairing(_) => panic!("unexpected pairing"),
            }
        });

        let target = endpoint_from_connection_code(&code).unwrap();
        let report = send_paths(&target, &[payload]).unwrap();
        assert_eq!(report.sent_files.len(), 1);
    });
    let _ = std::fs::remove_dir_all(&dir);
}
