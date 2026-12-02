//! Community viewers: viewers other people made, from the Community catalog (a public GitHub repository). A community
//! viewer is one self-contained HTML file plus its manifest; the interface downloads them (and checks their SHA-256
//! against the catalog), and here they are kept in the app's data folder, listed and removed.
//!
//! They run in a sandboxed frame of their own, served by the `viewer` scheme with a content security policy that lets
//! the page run its own inline code and nothing else: no network, no other pages, no StellarVisor (its commands answer
//! only the app's own pages). The interface hands the viewer the bytes of the one file you open with it.

use serde::Serialize;
use std::borrow::Cow;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::http::{Request, Response};
use tauri::{AppHandle, Manager, Runtime, UriSchemeContext};

const MAX_FILE: usize = 4 * 1024 * 1024;
const CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

fn root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("viewers"))
}

/// a viewer's id: lowercase letters, digits and - (it names its folder)
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 48 && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') && !id.starts_with('-')
}

/// the files a viewer may have: its page, its manifest and its icon
fn valid_file(name: &str) -> bool {
    matches!(name, "viewer.html" | "manifest.json" | "icon.svg" | "icon.png")
}

#[derive(Serialize)]
pub struct Installed {
    id: String,
    manifest: serde_json::Value,
}

/// the installed community viewers, each with its manifest
#[tauri::command]
pub async fn community_list(app: AppHandle) -> Result<Vec<Installed>, String> {
    let dir = root(&app)?;
    let mut out = Vec::new();
    if let Ok(rd) = fs::read_dir(&dir) {
        for e in rd.flatten() {
            let id = e.file_name().to_string_lossy().into_owned();
            if !valid_id(&id) { continue; }
            let Ok(text) = fs::read_to_string(e.path().join("manifest.json")) else { continue };
            let Ok(manifest) = serde_json::from_str::<serde_json::Value>(&text) else { continue };
            if e.path().join("viewer.html").is_file() { out.push(Installed { id, manifest }); }
        }
    }
    Ok(out)
}

/// writes a viewer's files (already checked against the catalog by the interface): a new folder, then swapped in
#[tauri::command]
pub async fn community_install(app: AppHandle, id: String, files: Vec<(String, Vec<u8>)>) -> Result<(), String> {
    if !valid_id(&id) { return Err("bad_id".into()); }
    if !files.iter().any(|(n, _)| n == "viewer.html") || !files.iter().any(|(n, _)| n == "manifest.json") { return Err("incomplete".into()); }
    let dir = root(&app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    /* a folder of its own for each install (two windows installing the same viewer at once never write into the same
       one), removed again whatever goes wrong; community_list skips these dot folders. One that an earlier run left
       behind (it was closed or crashed halfway) goes now: only one StellarVisor runs at a time (single instance), so a
       folder with another process's number is nobody's. */
    let mine = format!(".{id}.{}-", std::process::id());
    if let Ok(rd) = fs::read_dir(&dir) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if n.starts_with(&format!(".{id}.")) && n.ends_with(".new") && !n.starts_with(&mine) {
                let _ = fs::remove_dir_all(e.path());
            }
        }
    }
    let tmp = dir.join(format!("{mine}{}.new", INSTALLS.fetch_add(1, Ordering::Relaxed)));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let fail = |e: String| {
        let _ = fs::remove_dir_all(&tmp);
        e
    };
    for (name, bytes) in &files {
        if !valid_file(name) || bytes.len() > MAX_FILE { return Err(fail("bad_file".into())); }
        fs::write(tmp.join(name), bytes).map_err(|e| fail(e.to_string()))?;
    }
    let dest = dir.join(&id);
    let _ = fs::remove_dir_all(&dest);
    fs::rename(&tmp, &dest).map_err(|e| fail(e.to_string()))
}

static INSTALLS: AtomicUsize = AtomicUsize::new(0);

#[tauri::command]
pub async fn community_remove(app: AppHandle, id: String) -> Result<(), String> {
    if !valid_id(&id) { return Err("bad_id".into()); }
    let dest = root(&app)?.join(&id);
    if dest.is_dir() { fs::remove_dir_all(&dest).map_err(|e| e.to_string())?; }
    Ok(())
}

/// viewer://localhost/<id>/viewer.html (http://viewer.localhost/... on Windows): an installed viewer's page or icon,
/// with its own content security policy
pub fn serve<R: Runtime>(ctx: UriSchemeContext<'_, R>, req: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let not_found = || Response::builder().status(404).body(Cow::Borrowed(&b""[..])).unwrap();
    let path = req.uri().path().trim_start_matches('/').to_string();
    let mut parts = path.splitn(2, '/');
    let (Some(id), Some(file)) = (parts.next(), parts.next()) else { return not_found() };
    if !valid_id(id) || !valid_file(file) || file == "manifest.json" { return not_found(); }
    let Ok(dir) = root(ctx.app_handle()) else { return not_found() };
    let Ok(bytes) = fs::read(dir.join(id).join(file)) else { return not_found() };
    let mime = if file.ends_with(".html") { "text/html; charset=utf-8" } else if file.ends_with(".svg") { "image/svg+xml" } else { "image/png" };
    Response::builder()
        .header("Content-Type", mime)
        .header("Content-Security-Policy", CSP)
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .body(Cow::Owned(bytes))
        .unwrap_or_else(|_| not_found())
}
