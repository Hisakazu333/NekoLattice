//! Text snippet staging.

use super::*;

#[test]
fn stage_text_snippet_writes_readable_unique_files() {
    let base = unique_temp_dir("snippet-names");
    let previous = base
        .join("nekodrop-snippets")
        .join("NekoDrop 文本 134640.txt");
    fs::create_dir_all(previous.parent().unwrap()).unwrap();
    fs::write(&previous, "queued").unwrap();
    let first = stage_text_snippet(&base, "hello neko", 1_000_000_000).unwrap();
    let second = stage_text_snippet(&base, "second", 1_000_000_000).unwrap();
    assert_ne!(first, second);
    assert_eq!(std::fs::read_to_string(&first).unwrap(), "hello neko");
    assert_eq!(std::fs::read_to_string(&second).unwrap(), "second");
    assert!(first.to_string_lossy().ends_with(".txt"));
    assert_eq!(first.file_name().unwrap(), "NekoLattice 文本 134640.txt");
    assert_eq!(second.file_name().unwrap(), "NekoLattice 文本 134640-1.txt");
    assert_eq!(first.parent().unwrap(), base.join("nekolattice-snippets"));
    assert_eq!(fs::read_to_string(previous).unwrap(), "queued");
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn text_snippet_keeps_its_name_and_contents_across_tcp() {
    let base = unique_temp_dir("snippet-tcp");
    let inbox = base.join("receive");
    fs::create_dir_all(&inbox).unwrap();
    let content = "一条消息\n";
    let source = stage_text_snippet(&base, content, 23_776_000).unwrap();
    let expected = "NekoLattice 文本 063616.txt";
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = Endpoint::tcp("127.0.0.1", listener.local_addr().unwrap().port());
    let receiver = thread::spawn(move || accept_transfer(&listener, &inbox));
    let sent = send_paths(&endpoint, &[source]).unwrap();
    let received = receiver.join().unwrap().unwrap();

    assert_eq!(sent.plan.manifest.root_name, expected);
    assert_eq!(received.root_name, expected);
    assert_eq!(received.files.len(), 1);
    let file = &received.files[0];
    assert_eq!(file.manifest_path, expected);
    assert_eq!(file.path.file_name().unwrap(), expected);
    assert!(file.verified);
    assert_eq!(file.sha256, sent.plan.files[0].sha256);
    assert_eq!(fs::read_to_string(&file.path).unwrap(), content);
    fs::remove_dir_all(base).unwrap();
}
