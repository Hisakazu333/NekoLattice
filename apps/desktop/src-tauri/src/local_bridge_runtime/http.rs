//! Loopback HTTP request parsing and hardening for Local Bridge:
//! - POST only, allowlisted paths (`/bridge/request`, `/bridge/apps`)
//! - Numeric loopback `Host` only (`127.0.0.1[:port]`, `[::1][:port]`) to block DNS rebinding
//! - Reject `Origin` and cross-site `Sec-Fetch-Site` headers to block browser CSRF
//! - Require `Content-Type: application/json` (optional `; charset=...`)
//! - Parse at most one `Authorization: Bearer <token>` without logging secrets

use std::io::Read;
use std::net::TcpStream;

pub(crate) const LOCAL_BRIDGE_HEADER_LIMIT_BYTES: usize = 16 * 1024;
pub(crate) const LOCAL_BRIDGE_MAX_REQUEST_BYTES: usize = 64 * 1024;
pub(crate) const LOCAL_BRIDGE_REQUEST_PATH: &str = "/bridge/request";
pub(crate) const LOCAL_BRIDGE_APPS_PATH: &str = "/bridge/apps";

#[derive(Debug)]
pub(crate) struct LocalBridgeHttpRequest {
    pub path: String,
    pub bearer_token: Option<String>,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct HttpRequestError {
    pub status: u16,
    pub reason: &'static str,
    pub message: String,
}

impl HttpRequestError {
    fn new(status: u16, reason: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            reason,
            message: message.into(),
        }
    }

    fn bad_request(message: impl Into<String>) -> Self {
        Self::new(400, "Bad Request", message)
    }

    fn forbidden(message: impl Into<String>) -> Self {
        Self::new(403, "Forbidden", message)
    }
}

struct ParsedHttpHeaders {
    path: String,
    bearer_token: Option<String>,
    content_length: usize,
}

pub(crate) fn read_local_bridge_http_request(
    stream: &mut TcpStream,
) -> Result<LocalBridgeHttpRequest, HttpRequestError> {
    let mut buffer = Vec::new();
    let mut header_end = None;
    let mut chunk = [0_u8; 1024];

    while header_end.is_none() {
        let read = stream.read(&mut chunk).map_err(|error| {
            HttpRequestError::bad_request(format!("failed to read local bridge request: {error}"))
        })?;
        if read == 0 {
            return Err(HttpRequestError::bad_request(
                "local bridge request closed before headers completed",
            ));
        }
        buffer.extend_from_slice(&chunk[..read]);
        header_end = find_header_end(&buffer);
        if header_end.is_none() && buffer.len() > LOCAL_BRIDGE_HEADER_LIMIT_BYTES {
            return Err(HttpRequestError::new(
                413,
                "Payload Too Large",
                "local bridge request headers too large",
            ));
        }
    }

    let header_end = header_end.expect("checked above");
    if header_end > LOCAL_BRIDGE_HEADER_LIMIT_BYTES {
        return Err(HttpRequestError::new(
            413,
            "Payload Too Large",
            "local bridge request headers too large",
        ));
    }
    let parsed_headers = parse_local_bridge_http_headers(&buffer[..header_end])?;

    let body_start = header_end + 4;
    let total_len = body_start
        .checked_add(parsed_headers.content_length)
        .ok_or_else(|| {
            HttpRequestError::bad_request("local bridge request body length overflow")
        })?;
    while buffer.len() < total_len {
        let read = stream.read(&mut chunk).map_err(|error| {
            HttpRequestError::bad_request(format!(
                "failed to read local bridge request body: {error}"
            ))
        })?;
        if read == 0 {
            return Err(HttpRequestError::bad_request(
                "local bridge request closed before body completed",
            ));
        }
        buffer.extend_from_slice(&chunk[..read]);
        if buffer.len().saturating_sub(body_start) > LOCAL_BRIDGE_MAX_REQUEST_BYTES {
            return Err(HttpRequestError::new(
                413,
                "Payload Too Large",
                "local bridge request body too large",
            ));
        }
    }

    let body = std::str::from_utf8(&buffer[body_start..total_len]).map_err(|error| {
        HttpRequestError::bad_request(format!("local bridge request body is not UTF-8: {error}"))
    })?;
    Ok(LocalBridgeHttpRequest {
        path: parsed_headers.path,
        bearer_token: parsed_headers.bearer_token,
        body: body.to_string(),
    })
}

#[cfg(test)]
pub(crate) fn parse_local_bridge_http_request(
    bytes: &[u8],
) -> Result<LocalBridgeHttpRequest, HttpRequestError> {
    let header_end = find_header_end(bytes).ok_or_else(|| {
        HttpRequestError::bad_request("local bridge request headers are incomplete")
    })?;
    let parsed_headers = parse_local_bridge_http_headers(&bytes[..header_end])?;
    let body_start = header_end + 4;
    let body_end = body_start
        .checked_add(parsed_headers.content_length)
        .ok_or_else(|| {
            HttpRequestError::bad_request("local bridge request body length overflow")
        })?;
    if bytes.len() < body_end {
        return Err(HttpRequestError::bad_request(
            "local bridge request body is incomplete",
        ));
    }
    let body = std::str::from_utf8(&bytes[body_start..body_end]).map_err(|error| {
        HttpRequestError::bad_request(format!("local bridge request body is not UTF-8: {error}"))
    })?;

    Ok(LocalBridgeHttpRequest {
        path: parsed_headers.path,
        bearer_token: parsed_headers.bearer_token,
        body: body.to_string(),
    })
}

fn parse_local_bridge_http_headers(headers: &[u8]) -> Result<ParsedHttpHeaders, HttpRequestError> {
    let headers = std::str::from_utf8(headers).map_err(|error| {
        HttpRequestError::bad_request(format!(
            "local bridge request headers are not UTF-8: {error}"
        ))
    })?;
    let mut lines = headers.split("\r\n");
    let request_line = lines
        .next()
        .ok_or_else(|| HttpRequestError::bad_request("local bridge request line is missing"))?;
    let mut request_parts = request_line.split_whitespace();
    let method = request_parts.next().unwrap_or_default();
    let path = request_parts.next().unwrap_or_default();
    if method != "POST" {
        return Err(HttpRequestError::new(
            405,
            "Method Not Allowed",
            "local bridge only accepts POST requests",
        ));
    }
    if path != LOCAL_BRIDGE_REQUEST_PATH && path != LOCAL_BRIDGE_APPS_PATH {
        return Err(HttpRequestError::new(
            404,
            "Not Found",
            format!(
                "local bridge only accepts {LOCAL_BRIDGE_REQUEST_PATH} or {LOCAL_BRIDGE_APPS_PATH}"
            ),
        ));
    }

    let mut host: Option<&str> = None;
    let mut content_type: Option<&str> = None;
    let mut content_length: Option<usize> = None;
    let mut bearer_token: Option<String> = None;

    for line in lines {
        let Some((name, raw_value)) = line.split_once(':') else {
            continue;
        };
        let value = raw_value.trim();
        if name.eq_ignore_ascii_case("origin") {
            return Err(HttpRequestError::forbidden(
                "cross-origin Origin header is not allowed on local bridge",
            ));
        }
        if name.eq_ignore_ascii_case("sec-fetch-site") && !value.eq_ignore_ascii_case("none") {
            return Err(HttpRequestError::forbidden(
                "browser cross-site requests are not allowed on local bridge",
            ));
        }
        if name.eq_ignore_ascii_case("transfer-encoding")
            && value
                .split(',')
                .any(|part| part.trim().eq_ignore_ascii_case("chunked"))
        {
            return Err(HttpRequestError::bad_request(
                "local bridge does not accept chunked requests",
            ));
        }
        if name.eq_ignore_ascii_case("host") {
            if host.replace(value).is_some() {
                return Err(HttpRequestError::bad_request("duplicate Host header"));
            }
        } else if name.eq_ignore_ascii_case("content-type") {
            if content_type.replace(value).is_some() {
                return Err(HttpRequestError::bad_request(
                    "duplicate Content-Type header",
                ));
            }
        } else if name.eq_ignore_ascii_case("content-length") {
            let length = value.parse::<usize>().map_err(|error| {
                HttpRequestError::bad_request(format!(
                    "invalid local bridge Content-Length: {error}"
                ))
            })?;
            if content_length.replace(length).is_some() {
                return Err(HttpRequestError::bad_request(
                    "duplicate Content-Length header",
                ));
            }
        } else if name.eq_ignore_ascii_case("authorization") {
            if bearer_token.is_some() {
                return Err(HttpRequestError::bad_request(
                    "duplicate Authorization header",
                ));
            }
            bearer_token = Some(parse_bearer_header(value)?);
        }
    }

    let host = host.ok_or_else(|| {
        HttpRequestError::forbidden("local bridge requires a loopback Host header")
    })?;
    if !is_numeric_loopback_host(host) {
        return Err(HttpRequestError::forbidden(
            "local bridge Host header must be 127.0.0.1 or [::1]",
        ));
    }

    let content_type = content_type.ok_or_else(|| {
        HttpRequestError::new(
            415,
            "Unsupported Media Type",
            "local bridge requires Content-Type: application/json",
        )
    })?;
    if !is_json_content_type(content_type) {
        return Err(HttpRequestError::new(
            415,
            "Unsupported Media Type",
            "local bridge requires Content-Type: application/json",
        ));
    }

    let content_length = content_length.ok_or_else(|| {
        HttpRequestError::bad_request("local bridge request requires Content-Length")
    })?;
    if content_length > LOCAL_BRIDGE_MAX_REQUEST_BYTES {
        return Err(HttpRequestError::new(
            413,
            "Payload Too Large",
            format!("local bridge request body too large: {content_length} bytes"),
        ));
    }

    Ok(ParsedHttpHeaders {
        path: path.to_string(),
        bearer_token,
        content_length,
    })
}

fn parse_bearer_header(value: &str) -> Result<String, HttpRequestError> {
    let Some(token) = value
        .strip_prefix("Bearer ")
        .or_else(|| value.strip_prefix("bearer "))
    else {
        return Err(HttpRequestError::bad_request(
            "Authorization header must use Bearer scheme",
        ));
    };
    let token = token.trim();
    if token.is_empty() || token.contains(char::is_whitespace) {
        return Err(HttpRequestError::bad_request(
            "Authorization Bearer credential is empty or malformed",
        ));
    }
    Ok(token.to_string())
}

fn is_numeric_loopback_host(host: &str) -> bool {
    if host == "127.0.0.1" || host == "[::1]" {
        return true;
    }
    if let Some(port) = host.strip_prefix("127.0.0.1:") {
        return valid_port(port);
    }
    if let Some(port) = host.strip_prefix("[::1]:") {
        return valid_port(port);
    }
    false
}

fn valid_port(port: &str) -> bool {
    !port.is_empty()
        && port.bytes().all(|b| b.is_ascii_digit())
        && port.parse::<u16>().is_ok_and(|value| value > 0)
}

fn is_json_content_type(value: &str) -> bool {
    let media_type = value.split(';').next().unwrap_or_default().trim();
    media_type.eq_ignore_ascii_case("application/json")
}

fn find_header_end(bytes: &[u8]) -> Option<usize> {
    bytes.windows(4).position(|window| window == b"\r\n\r\n")
}
