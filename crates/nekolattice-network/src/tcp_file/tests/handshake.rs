//! Device hello, session handshake and identity binding frame tests.

use super::*;

#[test]
fn device_hello_round_trips_without_tcp_specific_stream() {
    let hello = DeviceHello::new(
        DeviceIdentity::new(
            "neko-device-abc123",
            "Hisakazu Mac",
            DeviceKind::Desktop,
            PlatformKind::Macos,
            "sha256:abc123",
            [
                Capability::FileTransfer,
                Capability::FileReceive,
                Capability::DevicePairing,
            ],
        ),
        "NekoDrop",
        "0.1.0",
    );
    let mut buffer = Vec::new();

    write_device_hello(&mut buffer, &hello).unwrap();
    let received = read_device_hello(&mut Cursor::new(buffer)).unwrap();

    assert_eq!(received, hello);
}

#[test]
fn session_handshake_round_trips_through_nekolink_envelopes() {
    let local_identity = DeviceIdentity::new(
        "neko-device-local",
        "Local Mac",
        DeviceKind::Desktop,
        PlatformKind::Macos,
        "sha256:local",
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let peer_identity = DeviceIdentity::new(
        "neko-device-peer",
        "Peer Windows",
        DeviceKind::Desktop,
        PlatformKind::Windows,
        "sha256:peer",
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let hello = SessionHelloPayload::default_crypto(
        "session-1",
        local_identity,
        "base64-local-ephemeral-public-key",
    );
    let ready = SessionReadyPayload::for_hello_with_cipher_preference(
        &hello,
        peer_identity,
        "base64-peer-ephemeral-public-key",
        &default_session_cipher_preference(),
    )
    .unwrap();

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let ready_for_receiver = ready.clone();
    let receiver = thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let received = read_session_hello(&mut stream).unwrap();
        write_session_ready(&mut stream, &ready_for_receiver).unwrap();
        received
    });

    let mut stream = TcpStream::connect(address).unwrap();
    write_session_hello(&mut stream, &hello).unwrap();
    let received_ready = read_verified_session_ready(&mut stream, &hello).unwrap();
    let received_hello = receiver.join().unwrap();

    assert_eq!(received_hello, hello);
    assert_eq!(received_ready, ready);
}

fn session_hello_frame() -> (SessionHelloPayload, Vec<u8>) {
    let identity = DeviceIdentity::new(
        "neko-device-local",
        "Local Mac",
        DeviceKind::Desktop,
        PlatformKind::Macos,
        "sha256:local",
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let hello = SessionHelloPayload::default_crypto(
        "session-1",
        identity,
        "base64-local-ephemeral-public-key",
    );
    let mut buffer = Vec::new();

    write_session_hello(&mut buffer, &hello).unwrap();
    (hello, buffer)
}

#[test]
fn both_readers_accept_a_valid_session_hello() {
    let (hello, frame) = session_hello_frame();
    assert_eq!(read_session_hello(&mut frame.as_slice()).unwrap(), hello);
    assert_eq!(
        read_incoming_control_frame(&mut frame.as_slice()).unwrap(),
        IncomingControlFrame::SessionHello(hello)
    );
}

fn assert_hello_rejected(envelope: &serde_json::Value, case: &str) {
    let mut frame = Vec::new();
    write_json_frame(&mut frame, envelope).unwrap();
    assert!(
        read_incoming_control_frame(&mut frame.as_slice()).is_err(),
        "control reader accepted {case}"
    );
    assert!(
        read_session_hello(&mut frame.as_slice()).is_err(),
        "session reader accepted {case}"
    );
}

#[test]
fn both_readers_reject_invalid_session_hellos() {
    use serde_json::json;

    let (_, frame) = session_hello_frame();
    let hello: serde_json::Value = read_json_frame(&mut frame.as_slice()).unwrap();

    let mut unsupported = hello.clone();
    unsupported["version"] = json!(2);
    assert_hello_rejected(&unsupported, "unsupported version");

    // Check each label on its own, then together with a bad version.
    // The readers can reject the same frame at different stages.
    let mut platform = hello.clone();
    platform["payload"]["identity"]["platform"] = json!("visionos");
    assert_hello_rejected(&platform, "unknown platform");
    platform["version"] = json!(2);
    assert_hello_rejected(&platform, "unknown platform and unsupported version");

    let mut capability = hello;
    capability["capabilities"] = json!(["encrypted_session", "future_sync"]);
    assert_hello_rejected(&capability, "unknown envelope capability");
    capability["version"] = json!(2);
    assert_hello_rejected(
        &capability,
        "unknown envelope capability and unsupported version",
    );
}

#[test]
fn verified_session_ready_rejects_mismatched_transcript_hash() {
    let local_identity = DeviceIdentity::new(
        "neko-device-local",
        "Local Mac",
        DeviceKind::Desktop,
        PlatformKind::Macos,
        "sha256:local",
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let peer_identity = DeviceIdentity::new(
        "neko-device-peer",
        "Peer Windows",
        DeviceKind::Desktop,
        PlatformKind::Windows,
        "sha256:peer",
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let hello = SessionHelloPayload::default_crypto(
        "session-1",
        local_identity,
        "base64-local-ephemeral-public-key",
    );
    let mut ready = SessionReadyPayload::for_hello_with_cipher_preference(
        &hello,
        peer_identity,
        "base64-peer-ephemeral-public-key",
        &default_session_cipher_preference(),
    )
    .unwrap();
    ready.handshake_hash = format!("sha256:{}", "0".repeat(64));

    let mut buffer = Vec::new();
    write_session_ready(&mut buffer, &ready).unwrap();

    let error = read_verified_session_ready(&mut Cursor::new(buffer), &hello).unwrap_err();

    assert!(error.to_string().contains("handshake_hash mismatch"));
}

#[test]
fn session_identity_binding_round_trips_through_nekolink_envelope() {
    let signing_key = DeviceIdentitySigningKey::from_seed([7_u8; 32]);
    let local_identity = DeviceIdentity::new(
        "neko-device-local",
        "Local Mac",
        DeviceKind::Desktop,
        PlatformKind::Macos,
        signing_key.public_key_fingerprint(),
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let peer_key = DeviceIdentitySigningKey::from_seed([8_u8; 32]);
    let peer_identity = DeviceIdentity::new(
        "neko-device-peer",
        "Peer Windows",
        DeviceKind::Desktop,
        PlatformKind::Windows,
        peer_key.public_key_fingerprint(),
        [
            Capability::FileTransfer,
            Capability::DevicePairing,
            Capability::EncryptedSession,
        ],
    );
    let hello = SessionHelloPayload::default_crypto(
        "session-1",
        local_identity,
        "base64-local-ephemeral-public-key",
    );
    let ready = SessionReadyPayload::for_hello_with_cipher_preference(
        &hello,
        peer_identity,
        "base64-peer-ephemeral-public-key",
        &default_session_cipher_preference(),
    )
    .unwrap();
    let handshake = VerifiedSessionHandshake::from_ready(&hello, &ready).unwrap();
    let binding = SessionIdentityBinding::for_initiator(&handshake).unwrap();
    let signed = SignedSessionIdentityBinding::sign(binding.clone(), &signing_key).unwrap();
    let mut buffer = Vec::new();

    write_session_identity_binding(&mut buffer, &signed).unwrap();
    let received = read_session_identity_binding(&mut Cursor::new(buffer)).unwrap();

    assert_eq!(received, signed);
    received.verify(&binding).unwrap();
}
