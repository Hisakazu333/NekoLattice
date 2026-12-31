//! Token generation, constant-time secret verification, identifier validation,
//! and component-based relative directory scope containment.

use nekolattice_storage::workspace::relative_path_to_path;
use sha2::{Digest, Sha256};
use std::path::Component;

use super::types::{LocalAppAuthError, LocalAppAuthErrorKind, MAX_ALLOWED_DIRECTORIES_PER_GRANT};

const TOKEN_PREFIX: &str = "nlk_app_";
const CREDENTIAL_ID_PREFIX: &str = "cred_";
const SECRET_HEX_LEN: usize = 64;

pub(super) fn generate_prefixed_id(
    prefix: &str,
    byte_len: usize,
) -> Result<String, LocalAppAuthError> {
    let mut bytes = vec![0_u8; byte_len];
    getrandom::fill(&mut bytes).map_err(|error| {
        LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            format!("failed to generate random identifier: {error}"),
        )
    })?;
    Ok(format!("{prefix}{}", hex::encode(bytes)))
}

pub(super) fn generate_confirmation_code() -> Result<String, LocalAppAuthError> {
    let mut bytes = [0_u8; 3];
    getrandom::fill(&mut bytes).map_err(|error| {
        LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            format!("failed to generate confirmation code: {error}"),
        )
    })?;
    let hex = hex::encode_upper(bytes);
    Ok(format!("{}-{}", &hex[..3], &hex[3..6]))
}

/// Generates `(credential_id, secret_hash, plaintext_token)`.
pub(super) fn generate_credential() -> Result<(String, String, String), LocalAppAuthError> {
    let credential_id = generate_prefixed_id(CREDENTIAL_ID_PREFIX, 8)?;
    let mut secret_bytes = [0_u8; 32];
    getrandom::fill(&mut secret_bytes).map_err(|error| {
        LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            format!("failed to generate credential secret: {error}"),
        )
    })?;
    let secret_hex = hex::encode(secret_bytes);
    let secret_hash = hash_secret(&secret_hex);
    let token = format!("{TOKEN_PREFIX}{credential_id}_{secret_hex}");
    Ok((credential_id, secret_hash, token))
}

pub(super) fn hash_secret(secret_hex: &str) -> String {
    hex::encode(Sha256::digest(secret_hex.as_bytes()))
}

pub(super) fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0_u8;
    for (&a, &b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

pub(super) fn parse_bearer_token(token: &str) -> Result<(&str, &str), LocalAppAuthError> {
    let token = token.trim();
    if token.is_empty() {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::MissingCredential,
            "missing local app credential",
        ));
    }
    let Some(rest) = token.strip_prefix(TOKEN_PREFIX) else {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidCredential,
            "invalid local app credential",
        ));
    };
    let Some((credential_id, secret_hex)) = rest.rsplit_once('_') else {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidCredential,
            "invalid local app credential",
        ));
    };
    if !credential_id.starts_with(CREDENTIAL_ID_PREFIX)
        || credential_id.len() != CREDENTIAL_ID_PREFIX.len() + 16
        || !credential_id[CREDENTIAL_ID_PREFIX.len()..]
            .bytes()
            .all(|b| b.is_ascii_hexdigit())
        || secret_hex.len() != SECRET_HEX_LEN
        || !secret_hex.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidCredential,
            "invalid local app credential",
        ));
    }
    Ok((credential_id, secret_hex))
}

pub(super) fn validate_client_id(client_id: &str) -> Result<(), LocalAppAuthError> {
    let trimmed = client_id.trim();
    if trimmed.is_empty()
        || trimmed != client_id
        || client_id.len() > 80
        || !client_id
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.'))
    {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            "client_id must use 1..=80 ASCII letters, numbers, underscore, hyphen, or dot",
        ));
    }
    Ok(())
}

pub(super) fn validate_non_empty_field(label: &str, value: &str) -> Result<(), LocalAppAuthError> {
    if value.trim().is_empty() || value.len() > 256 {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            format!("{label} must be non-empty and at most 256 bytes"),
        ));
    }
    Ok(())
}

pub(super) fn validate_secret_hash(secret_hash: &str) -> Result<(), LocalAppAuthError> {
    if secret_hash.len() != 64 || !secret_hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            "secret_hash must be a 64-character hex SHA-256 digest",
        ));
    }
    Ok(())
}

/// Normalizes a relative workspace path and rejects traversal, absolute paths,
/// backslashes, colons, NUL/control characters, and Windows reserved device names.
pub fn normalize_workspace_path(raw: &str) -> Result<String, LocalAppAuthError> {
    let components = path_components(raw)?;
    if components.is_empty() {
        Ok(".".to_string())
    } else {
        Ok(components.join("/"))
    }
}

pub(super) fn normalize_allowed_directories(
    raw_dirs: &[String],
) -> Result<Vec<String>, LocalAppAuthError> {
    if raw_dirs.is_empty() || raw_dirs.len() > MAX_ALLOWED_DIRECTORIES_PER_GRANT {
        return Err(LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidInput,
            format!(
                "allowed_directories must contain between 1 and {MAX_ALLOWED_DIRECTORIES_PER_GRANT} relative directories"
            ),
        ));
    }
    let mut normalized = Vec::with_capacity(raw_dirs.len());
    for entry in raw_dirs {
        let dir = normalize_workspace_path(entry)?;
        if !normalized.contains(&dir) {
            normalized.push(dir);
        }
    }
    Ok(normalized)
}

/// Checks by path components (never raw string prefix) that `requested_path` is
/// equal to or strictly inside at least one entry in `allowed_directories`.
pub fn path_within_allowed_directories(
    requested_path: &str,
    allowed_directories: &[String],
) -> Result<String, LocalAppAuthError> {
    let requested_parts = path_components(requested_path)?;
    for allowed in allowed_directories {
        let allowed_parts = path_components(allowed)?;
        if allowed_parts.len() <= requested_parts.len()
            && requested_parts[..allowed_parts.len()] == allowed_parts[..]
        {
            return Ok(if requested_parts.is_empty() {
                ".".to_string()
            } else {
                requested_parts.join("/")
            });
        }
    }
    Err(LocalAppAuthError::new(
        LocalAppAuthErrorKind::PathOutOfScope,
        "requested path is outside the app's allowed directories",
    ))
}

fn path_components(raw: &str) -> Result<Vec<String>, LocalAppAuthError> {
    let path = relative_path_to_path(raw).map_err(|_| {
        LocalAppAuthError::new(
            LocalAppAuthErrorKind::InvalidPath,
            "invalid relative workspace path",
        )
    })?;
    let mut parts = Vec::new();
    for component in path.components() {
        let Component::Normal(segment) = component else {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidPath,
                "invalid relative workspace path",
            ));
        };
        let text = segment.to_str().ok_or_else(|| {
            LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidPath,
                "invalid relative workspace path",
            )
        })?;
        if is_windows_reserved_name(text) {
            return Err(LocalAppAuthError::new(
                LocalAppAuthErrorKind::InvalidPath,
                "invalid relative workspace path",
            ));
        }
        parts.push(text.to_string());
    }
    Ok(parts)
}

fn is_windows_reserved_name(segment: &str) -> bool {
    let stem = segment
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    matches!(
        stem.as_str(),
        "CON" | "NUL" | "PRN" | "AUX" | "CONIN$" | "CONOUT$"
    ) || ["COM", "LPT"].iter().any(|prefix| {
        stem.strip_prefix(prefix)
            .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
    })
}
