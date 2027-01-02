//! Both endpoints must be separate processes. An in-process test can leave
//! the iroh runtime alive after the CLI would have exited.
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const SIDECAR: &str = env!("CARGO_BIN_EXE_nekolattice-sidecar");

struct ScratchDir(PathBuf);

impl Drop for ScratchDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct Process(Child);

impl Process {
    fn wait_for_success(&mut self, deadline: Instant) {
        loop {
            if let Some(status) = self.0.try_wait().unwrap() {
                assert!(status.success(), "sidecar exited with {status}");
                return;
            }
            assert!(Instant::now() < deadline, "sidecar did not exit");
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[test]
fn exiting_sender_delivers_the_entire_direct_transfer() {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("nl-sidecar-{}-{stamp}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let _cleanup = ScratchDir(root.clone());
    let input = root.join("payload.bin");
    let output = root.join("received");
    let bytes: Vec<u8> = (0..=255).cycle().take(2 * 1024 * 1024 + 17).collect();
    fs::write(&input, &bytes).unwrap();

    let mut receiver = Process(
        Command::new(SIDECAR)
            .arg("receive-iroh")
            .arg(&output)
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut stdout = BufReader::new(receiver.0.stdout.take().unwrap());
    let mut info = String::new();
    stdout.read_line(&mut info).unwrap();
    assert!(info.contains("relay=disabled"));
    let mut line = String::new();
    stdout.read_line(&mut line).unwrap();
    let code = line.trim().strip_prefix("code=").expect("receive code");
    let mut sender = Process(
        Command::new(SIDECAR)
            .args(["send", code])
            .arg(&input)
            .spawn()
            .unwrap(),
    );

    let deadline = Instant::now() + Duration::from_secs(90);
    sender.wait_for_success(deadline);
    receiver.wait_for_success(deadline);
    let mut report = String::new();
    stdout.read_to_string(&mut report).unwrap();
    assert!(report.contains("verified=true"));
    let saved = fs::read(output.join("payload.bin")).unwrap();
    assert_eq!(saved.len(), bytes.len());
    assert!(saved == bytes, "received bytes differ from the input");
}
