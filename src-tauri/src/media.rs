//! Music and films, streamed: the `media` scheme hands a file on the disk to the page's <audio> and <video> (and to
//! fetch()) a piece at a time, with HTTP ranges, so a 4 GB film plays at once and is never read whole.
//!
//!   media://localhost/<the file's absolute path, percent-encoded as one segment>   (Linux, macOS)
//!   http://media.localhost/<the same>                                              (Windows: WebView2's spelling)
//!
//! What it serves, and nothing else: a regular file (no folder, no device, no pipe) named by an absolute path, whose
//! extension is a kind of audio, video, subtitles, lyrics or picture the players use (EXT below). GET and HEAD, with
//! one range (`bytes=a-b`, `bytes=a-` or `bytes=-n`; a list of ranges gets its first one): 206 Partial Content with
//! Content-Range, at most CHUNK bytes for an open range (what <audio> and <video> ask for) and MAX_RANGE for any
//! other; 416 when the range starts past the end. Without a Range header the whole file comes back (200) if it is at
//! most MAX_WHOLE, and 413 otherwise. The bytes are read in a blocking thread (main.rs hands each request to one), and
//! nothing here panics: a file that cannot be read is a 404.
//!
//! The app's own pages are another origin (http://tauri.localhost), so the answers carry CORS headers for them alone:
//! with them a <video crossorigin="anonymous"> can be drawn on a canvas (a frame saved as PNG) and an <audio> fed to
//! Web Audio. Community viewers (the `viewer` scheme) are not let in, and their own CSP forbids it anyway.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use tauri::http::{Request, Response};

/// What an open range (`bytes=a-`) gets per answer: the element asks again for the rest as it plays.
const CHUNK: u64 = 4 * 1024 * 1024;
/// The most one closed range (`bytes=a-b`, `bytes=-n`) gets per answer.
const MAX_RANGE: u64 = 32 * 1024 * 1024;
/// The biggest file sent whole to a request without a range (a song read for its waveform, a lyrics file).
const MAX_WHOLE: u64 = 512 * 1024 * 1024;

/// The extensions served, with their Content-Type. Keep the audio and video lists equal to the `audio` and `video`
/// viewers' in src/js/data.js (tools/test.mjs checks it).
const EXT: &[(&str, &str)] = &[
    // audio
    ("mp3", "audio/mpeg"),
    ("m4a", "audio/mp4"),
    ("aac", "audio/aac"),
    ("wav", "audio/wav"),
    ("flac", "audio/flac"),
    ("ogg", "audio/ogg"),
    ("oga", "audio/ogg"),
    ("opus", "audio/ogg"),
    ("weba", "audio/webm"),
    // video
    ("mp4", "video/mp4"),
    ("m4v", "video/mp4"),
    ("mov", "video/quicktime"),
    ("webm", "video/webm"),
    ("mkv", "video/x-matroska"),
    ("ogv", "video/ogg"),
    // subtitles and lyrics beside a film or a song
    ("srt", "text/plain; charset=utf-8"),
    ("vtt", "text/vtt; charset=utf-8"),
    ("ass", "text/plain; charset=utf-8"),
    ("ssa", "text/plain; charset=utf-8"),
    ("sbv", "text/plain; charset=utf-8"),
    ("lrc", "text/plain; charset=utf-8"),
    // a folder's cover art
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("png", "image/png"),
    ("webp", "image/webp"),
    ("gif", "image/gif"),
    ("bmp", "image/bmp"),
    ("avif", "image/avif"),
];

/// The origins of StellarVisor's own pages (Windows, Windows with https, Linux and macOS).
const ORIGINS: &[&str] = &["http://tauri.localhost", "https://tauri.localhost", "tauri://localhost"];

fn content_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    EXT.iter().find(|(e, _)| *e == ext).map(|(_, t)| *t)
}

/// The file a request names: its path decoded, absolute, not a device or a pipe (\\.\ or \\?\), a known extension.
fn file_of(req: &Request<Vec<u8>>) -> Option<(String, &'static str)> {
    let raw = req.uri().path().trim_start_matches('/');
    if raw.is_empty() {
        return None;
    }
    let path = crate::pct_decode(raw)?;
    if path.contains('\0') || path.starts_with("\\\\.\\") || path.starts_with("\\\\?\\") || path.starts_with("//./") || path.starts_with("//?/") {
        return None;
    }
    let p = Path::new(&path);
    if !p.is_absolute() {
        return None;
    }
    let mime = content_type(p)?;
    Some((path, mime))
}

/// One range of `Range: bytes=...` over a file of `size` bytes, as (first, last) both included.
/// Ok(None): no usable range (absent, another unit, bad syntax), the whole file is meant. Err(()): it cannot be met (416).
fn range(header: Option<&str>, size: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some(h) = header else { return Ok(None) };
    let Some(spec) = h.trim().strip_prefix("bytes=") else { return Ok(None) };
    let first = spec.split(',').next().unwrap_or("").trim();
    let Some((a, b)) = first.split_once('-') else { return Ok(None) };
    let (a, b) = (a.trim(), b.trim());
    let num = |s: &str| -> Option<u64> { if s.is_empty() || !s.bytes().all(|c| c.is_ascii_digit()) { None } else { s.parse().ok() } };
    if a.is_empty() {
        // the last n bytes
        let Some(n) = num(b) else { return Ok(None) };
        if n == 0 || size == 0 {
            return Err(());
        }
        let start = size - n.min(size);
        return Ok(Some((start, (start + MAX_RANGE - 1).min(size - 1))));
    }
    let Some(start) = num(a) else { return Ok(None) };
    if start >= size {
        return Err(());
    }
    if b.is_empty() {
        return Ok(Some((start, (start + CHUNK - 1).min(size - 1))));
    }
    let Some(end) = num(b) else { return Ok(None) };
    if end < start {
        return Ok(None);
    }
    Ok(Some((start, end.min(size - 1).min(start + MAX_RANGE - 1))))
}

fn empty(status: u16) -> Response<Vec<u8>> {
    Response::builder().status(status).header("Cache-Control", "no-store").body(Vec::new()).unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Reads `len` bytes from `start`.
fn read_at(path: &str, start: u64, len: u64) -> std::io::Result<Vec<u8>> {
    let mut f = File::open(path)?;
    f.seek(SeekFrom::Start(start))?;
    let mut buf = Vec::with_capacity(len as usize);
    f.take(len).read_to_end(&mut buf)?;
    Ok(buf)
}

/// Answers one request (called on a blocking thread).
pub fn serve(req: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let origin = req.headers().get("origin").and_then(|v| v.to_str().ok()).filter(|o| ORIGINS.contains(o)).map(str::to_string);
    let cors = |b: tauri::http::response::Builder| -> tauri::http::response::Builder {
        let b = b.header("Vary", "Origin");
        match &origin {
            Some(o) => b
                .header("Access-Control-Allow-Origin", o.as_str())
                .header("Access-Control-Expose-Headers", "Content-Range, Content-Length, Accept-Ranges"),
            None => b,
        }
    };
    let method = req.method().as_str();
    if method == "OPTIONS" {
        return cors(Response::builder().status(204))
            .header("Access-Control-Allow-Methods", "GET, HEAD")
            .header("Access-Control-Allow-Headers", "Range")
            .header("Access-Control-Max-Age", "600")
            .body(Vec::new())
            .unwrap_or_else(|_| empty(204));
    }
    if method != "GET" && method != "HEAD" {
        return empty(405);
    }
    let head = method == "HEAD";
    let Some((path, mime)) = file_of(req) else { return empty(404) };
    let Ok(md) = std::fs::metadata(&path) else { return empty(404) };
    if !md.is_file() {
        return empty(404);
    }
    let size = md.len();
    let base = || {
        cors(Response::builder())
            .header("Content-Type", mime)
            .header("Accept-Ranges", "bytes")
            .header("X-Content-Type-Options", "nosniff")
            .header("Cache-Control", "no-store")
    };
    let wanted = req.headers().get("range").and_then(|v| v.to_str().ok());
    match range(wanted, size) {
        Err(()) => base().status(416).header("Content-Range", format!("bytes */{size}")).body(Vec::new()).unwrap_or_else(|_| empty(416)),
        Ok(None) => {
            if head {
                return base().status(200).header("Content-Length", size.to_string()).body(Vec::new()).unwrap_or_else(|_| empty(200));
            }
            if size > MAX_WHOLE {
                return empty(413);
            }
            match read_at(&path, 0, size) {
                Ok(bytes) => base().status(200).header("Content-Length", bytes.len().to_string()).body(bytes).unwrap_or_else(|_| empty(500)),
                Err(_) => empty(404),
            }
        }
        Ok(Some((start, end))) => {
            let len = end - start + 1;
            if head {
                return base()
                    .status(206)
                    .header("Content-Range", format!("bytes {start}-{end}/{size}"))
                    .header("Content-Length", len.to_string())
                    .body(Vec::new())
                    .unwrap_or_else(|_| empty(206));
            }
            match read_at(&path, start, len) {
                // a file that shrank meanwhile: what was read, with its true end
                Ok(bytes) if !bytes.is_empty() => {
                    let last = start + bytes.len() as u64 - 1;
                    base()
                        .status(206)
                        .header("Content-Range", format!("bytes {start}-{last}/{size}"))
                        .header("Content-Length", bytes.len().to_string())
                        .body(bytes)
                        .unwrap_or_else(|_| empty(500))
                }
                Ok(_) => base().status(416).header("Content-Range", format!("bytes */{size}")).body(Vec::new()).unwrap_or_else(|_| empty(416)),
                Err(_) => empty(404),
            }
        }
    }
}
