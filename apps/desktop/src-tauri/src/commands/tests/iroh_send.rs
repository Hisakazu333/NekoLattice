//! Desktop ticket parsing, preflight and authenticated direct transfer over the real transport.
use super::*;
use crate::device_identity::LocalDeviceIdentity;
use nekolattice_network::{iroh_transport::IrohServer, TransportKind};

#[test]
fn only_routable_iroh_tickets_pass_desktop_preflight() {
    let server = IrohServer::bind_direct_only().unwrap();
    let mut target = server.ticket_endpoint(false).unwrap();
    let mut other = target.clone();
    for kind in [TransportKind::Quic, TransportKind::Relay] {
        other.transport = kind;
        assert!(validate_endpoint_for_desktop_send(&other).is_err());
    }
    for addr in ["bad", "0.0.0.0:45", "192.168.1.8:0", "224.0.0.1:45"] {
        target.direct_addrs = vec![addr.to_string()];
        assert!(validate_endpoint_for_desktop_send(&target).is_err());
    }
    target.direct_addrs.clear();
    assert!(validate_endpoint_for_desktop_send(&target).is_err());
    for relay in [
        "",
        "broken",
        "http://relay.example/",
        "https://user@relay.example/",
    ] {
        target.relay_url = Some(relay.to_string());
        assert!(validate_endpoint_for_desktop_send(&target).is_err());
    }
    target.relay_url = Some("https://relay.example/".into());
    validate_endpoint_for_desktop_send(&target).unwrap();
    target.host = "invalid".into();
    assert!(validate_endpoint_for_desktop_send(&target).is_err());
}

#[test]
fn desktop_iroh_ticket_reaches_an_authenticated_receiver_and_verifies_sha256() {
    let sender = LocalDeviceIdentity::generate_for_tests();
    let receiver = LocalDeviceIdentity::generate_for_tests();
    let server = IrohServer::bind_direct_only().unwrap();
    let endpoint = server.ticket_endpoint(false).unwrap();
    assert_eq!(endpoint.transport, TransportKind::Iroh);
    assert!(endpoint.relay_url.is_none());
    assert!(!endpoint.direct_addrs.is_empty());
    let code = ConnectionTicket::new(endpoint)
        .unwrap()
        .with_device_identity(&receiver.public_identity())
        .to_code()
        .unwrap();
    let (endpoint, peer) = endpoint_and_peer_from_connection_input(&code).unwrap();
    validate_endpoint_for_desktop_send(&endpoint)
        .expect("desktop must accept its own iroh ticket format");
    reject_self_peer(&sender.public_identity(), &peer).unwrap();
    assert!(reject_self_peer(&receiver.public_identity(), &peer).is_err());

    let root = fixtures::unique_bundle_temp_dir("desktop-iroh");
    let inbox = root.join("inbox");
    fs::create_dir_all(&inbox).unwrap();
    let src = root.join("星光.txt");
    fs::write(&src, "Desktop · iroh · 局域网\n".repeat(4000)).unwrap();
    let digest = nekolattice_storage::sha256_file(&src).unwrap();
    let plan = create_service_transfer_plan(&[src]).unwrap();
    std::thread::scope(|scope| {
        let incoming = scope.spawn(|| {
            let mut stream = server.accept_transfer_stream_with_deadline(Duration::from_secs(10)).unwrap().expect("direct connection");
            accept_incoming_stream_with_authenticated_control_bundle_staging_peer_verifier_and_cancel(
                &mut stream, &inbox, &root.join("staging"), &receiver.public_identity(),
                |binding| receiver.sign_session_identity_binding(binding).map_err(NekoDropError::Network),
                |identity, signed| {
                    assert_eq!(identity.device_id, sender.public_identity().device_id);
                    verify_incoming_peer_against_trusted_devices(&[], identity, signed)
                        .map(|_| ()).map_err(NekoDropError::Network)
                },
                |_| true,
                |_| PairingDecisionPayload::reject("not a pairing request"),
                |_| {},
                || false,
            ).unwrap()
        });
        let sent = send_plan_with_authenticated_session_peer_verifier_and_cancel(
            &endpoint,
            plan,
            &sender.public_identity(),
            |binding| {
                sender
                    .sign_session_identity_binding(binding)
                    .map_err(NekoDropError::Network)
            },
            |identity, signed| {
                verify_peer_matches_transfer_peer(&peer, identity, signed)
                    .map_err(NekoDropError::Network)
            },
            |_| {},
            || false,
        )
        .unwrap();
        assert_eq!(sent.sent_files.len(), 1);
        let IncomingSessionReport::Transfer(received) = incoming.join().unwrap() else {
            panic!("expected a transfer")
        };
        assert_eq!(
            received.security_mode,
            TransferSecurityMode::AuthenticatedEncryptedSession
        );
        assert_eq!(received.files.len(), 1);
        assert!(received.files[0].verified);
        assert_eq!(
            nekolattice_storage::sha256_file(&received.files[0].path).unwrap(),
            digest
        );
    });
    fs::remove_dir_all(root).unwrap();
}
