//! Isolated PTY backend. Only a local Docker socket is accepted. Never run a host
//! process, pass host environment variables or mount an application/workspace path.
#[cfg(test)]
mod tests;

use bollard::exec::{CreateExecOptions, ResizeExecOptions, StartExecOptions, StartExecResults};
use bollard::models::{ContainerCreateBody, HostConfig, HostConfigLogConfig};
use bollard::query_parameters::{
    AttachContainerOptions, InspectImageOptions, RemoveContainerOptions,
};
use bollard::{Docker, API_DEFAULT_VERSION};
use futures_util::StreamExt;
use nekolattice_protocol::workspace::{TerminalOutputChunk, TerminalOutputStream};
use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::mpsc;
use tokio::time::timeout;

// Alpine 3.23 multi-architecture manifest. Provisioning is always an explicit local
// decision. Do not follow a mutable tag, pull on demand or accept an image from a peer.
pub const IMAGE: &str =
    "alpine@sha256:469c9ea410b9215eaee7976ba6c0639039b444be8e5d638f7abbada189971eb2";
pub const UNAVAILABLE: &str = "隔离终端不可用，请检查本机 Docker 和指定镜像";
pub const CLOSED: &str = "终端会话不存在或已关闭";
const UNRESPONSIVE: &str = "终端暂时无法接收输入";
const CHUNK: usize = 8192;
const LIMIT: usize = 256;
const MAX_INPUT: usize = 65536;
const SETUP: Duration = Duration::from_secs(8);

#[cfg(unix)]
const SOCKET: &str = "unix:///var/run/docker.sock";
#[cfg(windows)]
const SOCKET: &str = "npipe:////./pipe/docker_engine";

fn profile() -> ContainerCreateBody {
    ContainerCreateBody {
        image: Some(IMAGE.into()),
        // PID 1 owns an independent lease channel. The shell runs as a different
        // unprivileged uid and cannot supply its own keepalive via its PTY.
        user: Some("65533:65533".into()),
        labels: Some(HashMap::from([(
            "app.nekolattice.isolated-pty".into(),
            "1".into(),
        )])),
        hostname: Some("workspace".into()),
        working_dir: Some("/".into()),
        env: Some(vec![
            "TERM=xterm-256color".into(),
            "HOME=/workspace".into(),
            "HISTFILE=/dev/null".into(),
        ]),
        // The watchdog inside the container is a backstop if the desktop process dies.
        entrypoint: Some(vec![
            "/bin/busybox".into(),
            "timeout".into(),
            "-s".into(),
            "KILL".into(),
            "1800".into(),
            "/bin/sh".into(),
            "-c".into(),
            // Fixed command inside the image. No peer-controlled strings.
            "while IFS= read -r -t 12 ping; do [ \"$ping\" = live ] || exit 1; done".into(),
        ]),
        cmd: Some(vec![]),
        tty: Some(false),
        open_stdin: Some(true),
        stdin_once: Some(true),
        attach_stdin: Some(true),
        attach_stdout: Some(true),
        attach_stderr: Some(true),
        network_disabled: Some(true),
        host_config: Some(HostConfig {
            network_mode: Some("none".into()),
            ipc_mode: Some("private".into()),
            privileged: Some(false),
            readonly_rootfs: Some(true),
            auto_remove: Some(true),
            log_config: Some(HostConfigLogConfig {
                typ: Some("none".into()),
                ..Default::default()
            }),
            cap_drop: Some(vec!["ALL".into()]),
            security_opt: Some(vec!["no-new-privileges:true".into()]),
            memory: Some(256 * 1024 * 1024),
            memory_swap: Some(256 * 1024 * 1024),
            pids_limit: Some(64),
            nano_cpus: Some(1_000_000_000),
            tmpfs: Some(HashMap::from([
                (
                    "/workspace".into(),
                    "rw,nosuid,nodev,size=64m,mode=0700,uid=65534,gid=65534".into(),
                ),
                ("/tmp".into(), "rw,nosuid,nodev,size=16m,mode=1777".into()),
            ])),
            ..Default::default()
        }),
        ..Default::default()
    }
}

type Result<T> = std::result::Result<T, &'static str>;

async fn engine() -> Result<Docker> {
    let client =
        Docker::connect_with_local(SOCKET, 3, API_DEFAULT_VERSION).map_err(|_| UNAVAILABLE)?;
    let client = client.negotiate_version().await.map_err(|_| UNAVAILABLE)?;
    let image = client
        .inspect_image(IMAGE, None::<InspectImageOptions>)
        .await
        .map_err(|_| UNAVAILABLE)?;
    if image.os.as_deref() != Some("linux") {
        return Err(UNAVAILABLE);
    }
    Ok(client)
}

fn scheduler() -> Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| UNAVAILABLE)
}

/// Only called by local settings. No live socket is held between probes.
pub fn available() -> bool {
    thread::Builder::new()
        .name("workspace-probe".into())
        .spawn(|| {
            scheduler().is_ok_and(|rt| {
                rt.block_on(async { matches!(timeout(SETUP, engine()).await, Ok(Ok(_))) })
            })
        })
        .is_ok_and(|worker| worker.join().unwrap_or(false))
}

enum Control {
    Keys(Vec<u8>),
    Resize(u16, u16),
}

#[derive(Default)]
pub(super) struct Output {
    pub ready: bool,
    pub exited: bool,
    pub failed: bool,
    queue: VecDeque<TerminalOutputChunk>,
    dropped: u64,
}

impl Output {
    fn append(&mut self, bytes: &[u8]) {
        for part in bytes.chunks(CHUNK) {
            if self.queue.len() >= LIMIT {
                if let Some(old) = self.queue.pop_front() {
                    self.dropped = self.dropped.saturating_add(old.bytes.len() as u64);
                }
            }
            self.queue.push_back(TerminalOutputChunk {
                stream: TerminalOutputStream::Stdout,
                bytes: part.to_vec(),
            });
        }
    }

    pub fn drain(&mut self, max: u16) -> (Vec<TerminalOutputChunk>, u64, bool) {
        let count = self.queue.len().min(usize::from(max.clamp(1, 8)));
        let chunks = self.queue.drain(..count).collect();
        (
            chunks,
            std::mem::take(&mut self.dropped),
            self.exited && self.queue.is_empty(),
        )
    }
}

pub(super) struct Pty {
    control: mpsc::Sender<Control>,
    stop: Option<tokio::sync::oneshot::Sender<()>>,
    output: Arc<Mutex<Output>>,
}

impl Pty {
    pub fn launch() -> Result<Self> {
        let (control, rx) = mpsc::channel(16);
        let (stop, cancel) = tokio::sync::oneshot::channel();
        let output = Arc::new(Mutex::new(Output::default()));
        let writer = Arc::clone(&output);
        thread::Builder::new()
            .name("workspace-pty".into())
            .spawn(move || {
                let result = scheduler().and_then(|rt| rt.block_on(run(rx, cancel, &writer)));
                let mut state = writer.lock().unwrap_or_else(|e| e.into_inner());
                state.exited = true;
                state.failed = result.is_err();
            })
            .map_err(|_| UNAVAILABLE)?;
        Ok(Self {
            control,
            stop: Some(stop),
            output,
        })
    }

    pub fn state(&self) -> std::sync::MutexGuard<'_, Output> {
        self.output.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn input(&self, bytes: Vec<u8>) -> Result<()> {
        if bytes.is_empty() || bytes.len() > MAX_INPUT {
            return Err("终端输入长度无效");
        }
        self.control
            .try_send(Control::Keys(bytes))
            .map_err(|_| UNRESPONSIVE)
    }

    pub fn resize(&self, cols: u16, rows: u16) -> Result<()> {
        self.control
            .try_send(Control::Resize(cols.clamp(10, 500), rows.clamp(2, 250)))
            .map_err(|_| UNRESPONSIVE)
    }
}

impl Drop for Pty {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
    }
}

async fn run(
    rx: mpsc::Receiver<Control>,
    mut stop: tokio::sync::oneshot::Receiver<()>,
    out: &Mutex<Output>,
) -> Result<()> {
    let client = timeout(SETUP, engine()).await.map_err(|_| UNAVAILABLE)??;
    if stop.try_recv().is_ok() {
        return Ok(());
    }
    let created = client
        .create_container(None, profile())
        .await
        .map_err(|_| UNAVAILABLE)?;
    let id = created.id;
    let warned = !created.warnings.is_empty();
    // Cleanup runs on normal exit, cancellation, interrupted attach and failed setup.
    let result = tokio::select! {
        biased;
        _ = &mut stop => Ok(()),
        result = async {
            if warned { return Err(UNAVAILABLE); }
            interact(&client, &id, rx, out).await
        } => result,
    };
    let remove = RemoveContainerOptions {
        force: true,
        v: true,
        ..Default::default()
    };
    for attempt in 0..3 {
        match client.remove_container(&id, Some(remove.clone())).await {
            Ok(())
            | Err(bollard::errors::Error::DockerResponseServerError {
                status_code: 404, ..
            }) => return result,
            Err(_) if attempt < 2 => tokio::time::sleep(Duration::from_millis(200)).await,
            Err(_) => return Err(CLOSED),
        }
    }
    result
}

fn shell() -> CreateExecOptions<&'static str> {
    CreateExecOptions {
        user: Some("65534:65534"),
        working_dir: Some("/workspace"),
        cmd: Some(vec!["/bin/sh", "-i"]),
        privileged: Some(false),
        tty: Some(true),
        attach_stdout: Some(true),
        attach_stderr: Some(true),
        attach_stdin: Some(true),
        ..Default::default()
    }
}

// Refuse to attach a controller to an engine that did not apply the requested policy.
async fn verify_isolation(client: &Docker, id: &str) -> Result<()> {
    let actual = client
        .inspect_container(id, None)
        .await
        .map_err(|_| UNAVAILABLE)?;
    let config = actual.config.ok_or(UNAVAILABLE)?;
    let host = actual.host_config.ok_or(UNAVAILABLE)?;
    let expected = profile().host_config.ok_or(UNAVAILABLE)?;
    let only_tmpfs = actual.mounts.unwrap_or_default().iter().all(|m| {
        m.typ.as_deref() == Some("tmpfs")
            && matches!(m.destination.as_deref(), Some("/workspace" | "/tmp"))
    });
    if config.user.as_deref() != Some("65533:65533")
        || host.network_mode.as_deref() != Some("none")
        || host.privileged != Some(false)
        || host
            .pid_mode
            .as_deref()
            .is_some_and(|m| !m.is_empty() && m != "private")
        || !matches!(host.ipc_mode.as_deref(), Some("private" | "none"))
        || host.readonly_rootfs != Some(true)
        || host.auto_remove != Some(true)
        || host.cap_drop != expected.cap_drop
        || !host.cap_add.unwrap_or_default().is_empty()
        || host.security_opt != expected.security_opt
        || host.memory != expected.memory
        || host.nano_cpus != expected.nano_cpus
        || host.pids_limit != expected.pids_limit
        || host.log_config.and_then(|l| l.typ).as_deref() != Some("none")
        || !host.binds.unwrap_or_default().is_empty()
        || !host.volumes_from.unwrap_or_default().is_empty()
        || !host.devices.unwrap_or_default().is_empty()
        || !only_tmpfs
    {
        return Err(UNAVAILABLE);
    }
    Ok(())
}

async fn start_container(client: &Docker, id: &str) -> Result<()> {
    // The ordinary engine timeout is shorter than a cold Docker Desktop start.
    // Give this request the setup budget without delaying revoke or cleanup.
    client
        .clone()
        .with_timeout(SETUP)
        .start_container(id, None)
        .await
        .map_err(|_| UNAVAILABLE)?;
    Ok(())
}

async fn interact(
    client: &Docker,
    id: &str,
    mut rx: mpsc::Receiver<Control>,
    out: &Mutex<Output>,
) -> Result<()> {
    verify_isolation(client, id).await?;
    let opts = AttachContainerOptions {
        stdin: true,
        stdout: true,
        stderr: true,
        stream: true,
        ..Default::default()
    };
    let mut lease = timeout(SETUP, client.attach_container(id, Some(opts)))
        .await
        .map_err(|_| UNAVAILABLE)?
        .map_err(|_| UNAVAILABLE)?;
    start_container(client, id).await?;
    // Docker Desktop can leave an attached shell alive after the app dies.
    // Only the target can renew this 12 s lease. Closing or losing either
    // stream ends the session. The outer 30 min cap is independent.
    lease.input.write_all(b"live\n").await.map_err(|_| CLOSED)?;
    let exec = client
        .create_exec(id, shell())
        .await
        .map_err(|_| UNAVAILABLE)?;
    let options = StartExecOptions {
        tty: true,
        ..Default::default()
    };
    let StartExecResults::Attached {
        mut output,
        mut input,
    } = timeout(SETUP, client.start_exec(&exec.id, Some(options)))
        .await
        .map_err(|_| UNAVAILABLE)?
        .map_err(|_| UNAVAILABLE)?
    else {
        return Err(UNAVAILABLE);
    };
    let mut heartbeat = tokio::time::interval(Duration::from_secs(3));
    heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    out.lock().map_err(|_| CLOSED)?.ready = true;
    loop {
        tokio::select! {
            _ = lease.output.next() => return Err(CLOSED),
            _ = heartbeat.tick() => {
                timeout(Duration::from_secs(2), lease.input.write_all(b"live\n")).await
                    .map_err(|_| CLOSED)?.map_err(|_| CLOSED)?;
            }
            item = output.next() => match item {
                Some(Ok(bytes)) => out.lock().map_err(|_| CLOSED)?.append(bytes.as_ref()),
                Some(Err(_)) => return Err(CLOSED),
                None => return Ok(()),
            },
            event = rx.recv() => match event {
                None => return Ok(()),
                Some(Control::Keys(bytes)) => {
                    timeout(Duration::from_secs(3), input.write_all(&bytes)).await.map_err(|_| CLOSED)?.map_err(|_| CLOSED)?;
                }
                Some(Control::Resize(cols, rows)) => {
                    client.resize_exec(&exec.id, ResizeExecOptions { height: rows, width: cols }).await.map_err(|_| CLOSED)?;
                }
            }
        }
    }
}
