//! Frame readers also report authentication, version and decoding errors.
//! Only actual IO loss on this connection permits a resumable retry.
use nekolattice_service::workspace::copy::ExchangeError;
use std::io::{self, Read, Write};

pub(crate) struct Connection<S> {
    inner: S,
    lost: bool,
}

impl<S> Connection<S> {
    pub fn new(inner: S) -> Self {
        Self { inner, lost: false }
    }

    pub fn classify(&self, message: String) -> ExchangeError {
        if self.lost {
            ExchangeError::Disconnected(message)
        } else {
            ExchangeError::Rejected(message)
        }
    }

    fn track(&mut self, result: io::Result<usize>, requested: usize) -> io::Result<usize> {
        match &result {
            Ok(0) if requested != 0 => self.lost = true,
            Err(e) if e.kind() != io::ErrorKind::Interrupted => self.lost = true,
            _ => {}
        }
        result
    }
}

impl<S: Read> Read for Connection<S> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let result = self.inner.read(buf);
        self.track(result, buf.len())
    }
}

impl<S: Write> Write for Connection<S> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let result = self.inner.write(buf);
        self.track(result, buf.len())
    }
    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush().inspect_err(|e| {
            if e.kind() != io::ErrorKind::Interrupted {
                self.lost = true;
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_io_loss_is_retryable_even_if_a_message_looks_like_a_disconnect() {
        let mut c = Connection::new(std::io::Cursor::new(vec![1u8]));
        let mut buffer = [0u8; 1];
        c.read_exact(&mut buffer).unwrap();
        assert!(matches!(
            c.classify("timed out".into()),
            ExchangeError::Rejected(_)
        ));
        assert!(c.read_exact(&mut buffer).is_err());
        assert!(matches!(
            c.classify("eof".into()),
            ExchangeError::Disconnected(_)
        ));
    }
}
