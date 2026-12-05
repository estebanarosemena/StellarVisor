// StellarVisor · the engine. The interface (../src) is plain HTML/CSS/JS drawn by the system's webview; everything
// that touches the disk is here: folders, drives, reading and saving files, search, and the file the app was opened
// with. Opening a second file (right click > Open with, while StellarVisor is running) opens it in a window of its
// own, in focus mode.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod community;
mod media;
mod photo;
mod sound;
mod update;

use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

/// The biggest text file opened as text (the reader keeps it all in memory).
const MAX_TEXT: u64 = 64 * 1024 * 1024;
/// The biggest file handed to the interface as bytes (images).
const MAX_BYTES: u64 = 256 * 1024 * 1024;

struct Startup(Mutex<Option<String>>);

/// Where the engine may write: files read in this session (what the person opened), paths the person chose in a save
/// dialog, and folders the person chose to extract into. Nothing else can be written, even by a script in the page.
#[derive(Default)]
struct Allowed {
    files: Mutex<HashSet<String>>,
    folders: Mutex<Vec<String>>,
}

/// One spelling per path (Windows paths are compared without case and with backslashes).
fn key(p: &str) -> String {
    let s = p.trim_end_matches(['\\', '/']).to_string();
    if cfg!(windows) { s.replace('/', "\\").to_lowercase() } else { s }
}

impl Allowed {
    fn allow_file(&self, p: &str) {
        if let Ok(mut f) = self.files.lock() {
            f.insert(key(p));
        }
    }
    fn may_write(&self, p: &str) -> bool {
        let k = key(p);
        if self.files.lock().map(|f| f.contains(&k)).unwrap_or(false) {
            return true;
        }
        // inside a chosen folder only if the path can't climb out of it again ("C:\chosen\..\Windows\x")
        if climbs(&k) {
            return false;
        }
        let sep = if cfg!(windows) { "\\" } else { "/" };
        self.folders.lock().map(|d| d.iter().any(|dir| k.starts_with(&format!("{dir}{sep}")))).unwrap_or(false)
    }
}

/// A path with a `..` in it: under a folder by its spelling, it could lead out of it. On Windows a part made only of
/// dots and spaces counts too (Windows drops trailing dots and spaces, so `.. ` can mean `..`).
fn climbs(p: &str) -> bool {
    p.split(['\\', '/']).any(|part| {
        if cfg!(windows) {
            !part.is_empty() && part.trim_end_matches(['.', ' ']).is_empty()
        } else {
            part == ".."
        }
    })
}

#[derive(Deserialize)]
struct Filter {
    name: String,
    extensions: Vec<String>,
}
static WINDOWS: AtomicUsize = AtomicUsize::new(1);
static SAVES: AtomicUsize = AtomicUsize::new(1);

#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    dir: bool,
    size: u64,
    /// milliseconds since 1970
    modified: u64,
}

/// A text file as the reader gets it: the text (lines ending in \n), and how the file was written so a save writes it
/// back the same way. lossy: it was not UTF-8 (or was UTF-16), so saving would change characters.
#[derive(Serialize)]
struct Text {
    text: String,
    lossy: bool,
    bom: bool,
    crlf: bool,
}

#[derive(Serialize)]
struct Drive {
    path: String,
    label: String,
    total: u64,
    free: u64,
    removable: bool,
}

#[derive(Serialize)]
struct Places {
    home: Option<String>,
    desktop: Option<String>,
    documents: Option<String>,
    downloads: Option<String>,
    pictures: Option<String>,
    sep: String,
    drives: Vec<Drive>,
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn millis(md: &fs::Metadata) -> u64 {
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Hidden things are not shown: dot files everywhere; on Windows the hidden or system attribute and the `$` folders
/// ($Recycle.Bin...). On Linux a `$` is an ordinary first letter ("$5 budget.md" is listed).
fn hidden(name: &str, _md: &fs::Metadata) -> bool {
    if name.starts_with('.') || (cfg!(windows) && name.starts_with('$')) {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if _md.file_attributes() & (0x2 | 0x4) != 0 {
            return true;
        }
    }
    false
}

fn entry(path: &Path, md: &fs::Metadata) -> Entry {
    Entry {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string_lossy().into_owned()),
        path: path.to_string_lossy().into_owned(),
        dir: md.is_dir(),
        size: if md.is_dir() { 0 } else { md.len() },
        modified: millis(md),
    }
}

/// The file StellarVisor was started with (`stellarvisor "C:\...\notes.md"`), handed out once.
#[tauri::command]
fn startup_file(state: State<Startup>) -> Option<String> {
    state.0.lock().ok().and_then(|mut f| f.take())
}

#[tauri::command(async)]
fn places(app: AppHandle) -> Places {
    let p = app.path();
    let s = |r: tauri::Result<PathBuf>| r.ok().filter(|d| d.is_dir()).map(|d| d.to_string_lossy().into_owned());
    Places {
        home: s(p.home_dir()),
        desktop: s(p.desktop_dir()),
        documents: s(p.document_dir()),
        downloads: s(p.download_dir()),
        pictures: s(p.picture_dir()),
        sep: std::path::MAIN_SEPARATOR.to_string(),
        drives: drives(),
    }
}

#[tauri::command(async)]
fn list_dir(path: String) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for e in fs::read_dir(&path).map_err(err)?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let Ok(md) = e.metadata() else { continue };
        if hidden(&name, &md) {
            continue;
        }
        // a link to a folder is listed as the folder it points to
        let md = if md.file_type().is_symlink() { fs::metadata(e.path()).unwrap_or(md) } else { md };
        out.push(entry(&e.path(), &md));
    }
    Ok(out)
}

#[tauri::command(async)]
fn stat(path: String) -> Result<Entry, String> {
    let p = PathBuf::from(&path);
    let md = fs::metadata(&p).map_err(err)?;
    Ok(entry(&p, &md))
}

/// A file's bytes, at most `max`. Only a regular file: on Linux the tree also lists pipes and devices, and reading
/// one would wait for a writer forever or never end (/dev/zero fills the memory). A file that grows while it is read
/// (a log being written) is still cut at `max`.
fn read_file(path: &str, max: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let md = fs::metadata(path).map_err(err)?;
    if !md.is_file() {
        return Err("bad_path".into());
    }
    if md.len() > max {
        return Err("too_big".into());
    }
    let f = fs::File::open(path).map_err(err)?;
    let mut bytes = Vec::with_capacity(md.len() as usize);
    f.take(max + 1).read_to_end(&mut bytes).map_err(err)?;
    if bytes.len() as u64 > max {
        return Err("too_big".into());
    }
    Ok(bytes)
}

#[tauri::command(async)]
fn read_text(path: String, allowed: State<'_, Allowed>) -> Result<Text, String> {
    let bytes = read_file(&path, MAX_TEXT)?;
    // a file that was read can be saved back; a path that names nothing readable never becomes writable
    allowed.allow_file(&path);
    let utf16 = |b: &[u8], le: bool| -> String {
        let units: Vec<u16> = b.chunks_exact(2).map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) }).collect();
        String::from_utf16_lossy(&units)
    };
    let (text, lossy, bom) = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        let mut b = bytes; b.drain(..3);  /* no second copy of a big file */
        match String::from_utf8(b) { Ok(t) => (t, false, true), Err(e) => (String::from_utf8_lossy(e.as_bytes()).into_owned(), true, true) }
    } else if bytes.starts_with(&[0xFF, 0xFE]) {
        (utf16(&bytes[2..], true), true, false)
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        (utf16(&bytes[2..], false), true, false)
    } else {
        match String::from_utf8(bytes) { Ok(t) => (t, false, false), Err(e) => (String::from_utf8_lossy(e.as_bytes()).into_owned(), true, false) }
    };
    // CRLF only when every line ends that way: one stray CRLF in a LF file must not turn the whole file into CRLF
    let lines = text.matches('\n').count();
    let crlf = lines > 0 && text.matches("\r\n").count() == lines;
    Ok(Text { text: if crlf { text.replace("\r\n", "\n") } else { text }, lossy, bom, crlf })
}

#[tauri::command(async)]
fn read_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(read_file(&path, MAX_BYTES)?))
}

/// The temporary file a save writes before its rename: beside the file, hidden by its dot, its own to this process
/// and this save. Only the start of the name goes in it: a folder entry holds 255 characters (255 bytes on Linux), so
/// a long name, or a shorter one in Chinese or Japanese, plus the ending would not fit and the save would fail.
fn tmp_beside(p: &Path) -> Option<PathBuf> {
    let dir = p.parent()?;
    let name = p.file_name()?.to_string_lossy();
    let mut stem = String::new();
    for c in name.chars() {
        if stem.len() + c.len_utf8() > 96 {
            break;
        }
        stem.push(c);
    }
    Some(dir.join(format!(".{stem}.{}-{}.stellarvisor-tmp", std::process::id(), SAVES.fetch_add(1, Ordering::Relaxed))))
}

/// Saves through a temporary file next to the original, flushed to the disk, then a rename: a crash, a power cut or a
/// full disk never leaves half a file. The file keeps its BOM, its CRLF line ends and its permissions; a link is
/// written through to the file it points to.
#[tauri::command(async)]
fn write_text(path: String, text: String, bom: Option<bool>, crlf: Option<bool>, allowed: State<'_, Allowed>) -> Result<Entry, String> {
    use std::io::Write;
    if !allowed.may_write(&path) {
        return Err("not_allowed".into());
    }
    let asked = PathBuf::from(&path);
    let link = fs::symlink_metadata(&asked).map(|m| m.file_type().is_symlink()).unwrap_or(false);
    let p = if link { fs::canonicalize(&asked).unwrap_or_else(|_| asked.clone()) } else { asked.clone() };
    let tmp = tmp_beside(&p).ok_or("bad_path")?;
    let body = if crlf.unwrap_or(false) { text.replace("\r\n", "\n").replace('\n', "\r\n") } else { text };
    let write = || -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        if bom.unwrap_or(false) {
            f.write_all(&[0xEF, 0xBB, 0xBF])?;
        }
        f.write_all(body.as_bytes())?;
        f.sync_all()?;
        Ok(())
    };
    let old = fs::metadata(&p).ok().map(|m| m.permissions());
    if let Some(perm) = &old {
        if perm.readonly() {
            return Err("read_only".into());
        }
    }
    let attrs = win_attrs(&p);
    match write().and_then(|_| fs::rename(&tmp, &p)) {
        Ok(()) => {}
        // a folder where the file can be changed but no new file made: the file is written where it is
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
            let _ = fs::remove_file(&tmp);
            let mut f = fs::OpenOptions::new().write(true).truncate(true).open(&p).map_err(|_| err(e))?;
            if bom.unwrap_or(false) {
                f.write_all(&[0xEF, 0xBB, 0xBF]).map_err(err)?;
            }
            f.write_all(body.as_bytes()).map_err(err)?;
            f.sync_all().map_err(err)?;
        }
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            return Err(err(e));
        }
    }
    // the file keeps its permissions (a script stays executable) and, on Windows, its hidden or system mark
    if let Some(perm) = old {
        let _ = fs::set_permissions(&p, perm);
    }
    set_win_attrs(&p, attrs);
    let md = fs::metadata(&p).map_err(err)?;
    Ok(entry(&asked, &md))
}

/// A file's hidden / system / archive marks on Windows (none elsewhere), to put back after it is replaced.
#[cfg(windows)]
fn win_attrs(p: &Path) -> u32 {
    use std::os::windows::ffi::OsStrExt;
    let w: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    let a = unsafe { windows_sys::Win32::Storage::FileSystem::GetFileAttributesW(w.as_ptr()) };
    if a == u32::MAX { 0 } else { a & (0x2 | 0x4) }
}
#[cfg(not(windows))]
fn win_attrs(_: &Path) -> u32 {
    0
}
#[cfg(windows)]
fn set_win_attrs(p: &Path, extra: u32) {
    use std::os::windows::ffi::OsStrExt;
    if extra == 0 {
        return;
    }
    let w: Vec<u16> = p.as_os_str().encode_wide().chain(Some(0)).collect();
    unsafe {
        let now = windows_sys::Win32::Storage::FileSystem::GetFileAttributesW(w.as_ptr());
        if now != u32::MAX {
            windows_sys::Win32::Storage::FileSystem::SetFileAttributesW(w.as_ptr(), now | extra);
        }
    }
}
#[cfg(not(windows))]
fn set_win_attrs(_: &Path, _: u32) {}

/// "%C3%A1" back to "á": the path of a file written from bytes travels in a header, which only carries ASCII.
fn pct_decode(s: &str) -> Option<String> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let h = std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(h, 16).ok()?);
            i += 3;
        } else {
            out.push(b[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Writes a file from the bytes sent as the request's body (a file taken out of an archive), with its folders; over a
/// file that is already there only when asked (the save dialog has asked the person first).
#[tauri::command]
async fn write_bytes(request: tauri::ipc::Request<'_>, allowed: State<'_, Allowed>) -> Result<Entry, String> {
    let raw = request.headers().get("x-path").and_then(|v| v.to_str().ok()).ok_or("bad_path")?;
    let path = pct_decode(raw).ok_or("bad_path")?;
    if !allowed.may_write(&path) {
        return Err("not_allowed".into());
    }
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("bad_body".into());
    };
    let replace = request.headers().get("x-replace").and_then(|v| v.to_str().ok()) == Some("1");
    let p = PathBuf::from(&path);
    if !p.is_absolute() {
        return Err("bad_path".into());
    }
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<Entry, String> {
        use std::io::Write;
        if let Some(dir) = p.parent() {
            fs::create_dir_all(dir).map_err(err)?;
        }
        /* a file that is there is replaced as write_text does: the new bytes go to a temporary file beside it, flushed,
           then renamed over it, so a full disk or a crash halfway never leaves the old file cut short. A link, or a
           folder where no new file can be made, is written in place as before. */
        // (a read-only file is never replaced: opening it below fails, as it always did)
        let regular = fs::symlink_metadata(&p).map(|m| m.is_file() && !m.permissions().readonly()).unwrap_or(false);
        if replace && regular {
            if let Some(tmp) = tmp_beside(&p) {
                if let Ok(mut f) = fs::OpenOptions::new().write(true).create_new(true).open(&tmp) {
                    if let Err(e) = f.write_all(&data).and_then(|_| f.sync_all()) {
                        drop(f);
                        let _ = fs::remove_file(&tmp);
                        return Err(err(e));
                    }
                    drop(f);
                    let old = fs::metadata(&p).ok().map(|m| m.permissions());
                    let attrs = win_attrs(&p);
                    if fs::rename(&tmp, &p).is_ok() {
                        if let Some(perm) = old {
                            let _ = fs::set_permissions(&p, perm);
                        }
                        set_win_attrs(&p, attrs);
                        let md = fs::metadata(&p).map_err(err)?;
                        return Ok(entry(&p, &md));
                    }
                    let _ = fs::remove_file(&tmp);
                }
            }
        }
        let mut f = if replace {
            fs::File::create(&p).map_err(err)?
        } else {
            fs::OpenOptions::new().write(true).create_new(true).open(&p).map_err(|e| if e.kind() == std::io::ErrorKind::AlreadyExists { "exists".to_string() } else { err(e) })?
        };
        f.write_all(&data).map_err(err)?;
        f.sync_all().map_err(err)?;
        let md = fs::metadata(&p).map_err(err)?;
        Ok(entry(&p, &md))
    })
    .await
    .map_err(err)?
}

/// The save dialog, in the engine: the path the person chooses becomes writable. It belongs to the window that asked
/// (as the plugin's own Open dialog does): modal to it, never left behind it.
#[tauri::command(async)]
fn pick_save(app: AppHandle, window: tauri::Window, name: String, filters: Option<Vec<Filter>>, title: Option<String>, allowed: State<'_, Allowed>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut d = app.dialog().file().set_title(title.unwrap_or_else(|| "Save as".into()));
    #[cfg(any(windows, target_os = "macos"))]
    {
        d = d.set_parent(&window);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = &window;
    let p = PathBuf::from(&name);
    match (p.parent().filter(|d| !d.as_os_str().is_empty()), p.file_name()) {
        (Some(dir), Some(file)) => d = d.set_directory(dir).set_file_name(file.to_string_lossy()),
        _ => d = d.set_file_name(&name),
    }
    for f in filters.unwrap_or_default() {
        let ext: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
        d = d.add_filter(&f.name, &ext);
    }
    let Some(chosen) = d.blocking_save_file().and_then(|f| f.into_path().ok()) else {
        return Ok(None);
    };
    let chosen = chosen.to_string_lossy().into_owned();
    allowed.allow_file(&chosen);
    Ok(Some(chosen))
}

/// The folder dialog, in the engine: what goes inside the folder the person chooses becomes writable.
#[tauri::command(async)]
fn pick_folder(app: AppHandle, window: tauri::Window, title: Option<String>, allowed: State<'_, Allowed>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    #[allow(unused_mut)]
    let mut d = app.dialog().file().set_title(title.unwrap_or_default());
    #[cfg(any(windows, target_os = "macos"))]
    {
        d = d.set_parent(&window);
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = &window;
    let Some(chosen) = d.blocking_pick_folder().and_then(|f| f.into_path().ok()) else {
        return Ok(None);
    };
    let chosen = chosen.to_string_lossy().into_owned();
    if let Ok(mut f) = allowed.folders.lock() {
        f.push(key(&chosen));
    }
    Ok(Some(chosen))
}

/// Lower case without accents, so "imagenes" finds "Imágenes".
fn fold(s: &str) -> String {
    s.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ç' => 'c',
            c => c,
        })
        .collect()
}

const SKIP: [&str; 9] = ["node_modules", "target", "AppData", "Library", "__pycache__", "venv", "site-packages", "Windows", "Program Files"];

/// Each search takes a number; a newer one in the same window makes the older stop (typing starts a search per pause,
/// not a pile of them). Another window's search goes on: each window's newest number is kept under its label.
static SEARCH_GEN: AtomicUsize = AtomicUsize::new(0);
static SEARCHES: Mutex<Vec<(String, usize)>> = Mutex::new(Vec::new());

/// The newest search a window started (0: none).
fn latest_search(window: &str) -> usize {
    SEARCHES.lock().ok().and_then(|s| s.iter().find(|(w, _)| w == window).map(|(_, g)| *g)).unwrap_or(0)
}

fn search_blocking(root: PathBuf, query: String, limit: usize, window: &str, gen: usize) -> Vec<Entry> {
    let q = fold(query.trim());
    let mut out = Vec::new();
    if q.is_empty() {
        return out;
    }
    let start = Instant::now();
    let mut queue = VecDeque::from([root]);
    let mut seen = 0usize;
    // breadth first: what is near the top comes first; it stops at the limit, after 2.5 s or 400 000 entries
    while let Some(dir) = queue.pop_front() {
        if out.len() >= limit || seen > 400_000 || start.elapsed() > Duration::from_millis(2500) || latest_search(window) != gen {
            break;
        }
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            seen += 1;
            let name = e.file_name().to_string_lossy().into_owned();
            let Ok(md) = e.metadata() else { continue };
            if hidden(&name, &md) {
                continue;
            }
            if fold(&name).contains(&q) {
                out.push(entry(&e.path(), &md));
                if out.len() >= limit {
                    break;
                }
            }
            if md.is_dir() && !md.file_type().is_symlink() && !SKIP.contains(&name.as_str()) {
                queue.push_back(e.path());
            }
        }
    }
    out
}

#[tauri::command]
async fn search(window: tauri::Window, root: String, query: String, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    let limit = limit.unwrap_or(200).min(1000);
    let gen = SEARCH_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let label = window.label().to_string();
    if let Ok(mut s) = SEARCHES.lock() {
        match s.iter_mut().find(|(w, _)| *w == label) {
            Some(e) => e.1 = gen,
            None => s.push((label.clone(), gen)),
        }
    }
    tauri::async_runtime::spawn_blocking(move || search_blocking(PathBuf::from(root), query, limit, &label, gen))
        .await
        .map_err(err)
}

/// Shows the file in the system's file manager.
#[tauri::command(async)]
fn reveal(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer").raw_arg(format!("/select,\"{}\"", path.replace('"', ""))).spawn().map_err(err)?;
    }
    #[cfg(target_os = "macos")]
    reap(std::process::Command::new("open").args(["-R", &path]).spawn().map_err(err)?);
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        // the folder the file is in, and only a folder that is there: xdg-open opens whatever it is given, so the
        // "folder" of /home/me/run.sh/x would open (or run) run.sh, and a relative one would be read from anywhere
        let dir = Path::new(&path).parent().filter(|d| d.is_absolute() && d.is_dir()).ok_or_else(|| "bad_path".to_string())?;
        reap(std::process::Command::new("xdg-open").arg(dir).spawn().map_err(err)?);
    }
    Ok(())
}

/// Waits for a helper program on a thread of its own, so that it doesn't stay behind as a zombie process (Linux) until
/// StellarVisor closes.
#[cfg(unix)]
fn reap(mut child: std::process::Child) {
    std::thread::spawn(move || {
        let _ = child.wait();
    });
}

#[cfg(windows)]
fn drives() -> Vec<Drive> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
    let mut out = Vec::new();
    let mask = unsafe { GetLogicalDrives() };
    for i in 0..26u32 {
        if mask & (1 << i) == 0 {
            continue;
        }
        let root = format!("{}:\\", (b'A' + i as u8) as char);
        let wide: Vec<u16> = std::ffi::OsStr::new(&root).encode_wide().chain(Some(0)).collect();
        // 2 removable, 3 fixed, 4 network; CD drives and the rest are left out
        let kind = unsafe { GetDriveTypeW(wide.as_ptr()) };
        if !(2..=4).contains(&kind) {
            continue;
        }
        let (mut free, mut total, mut all_free) = (0u64, 0u64, 0u64);
        if kind != 4 && unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, &mut total, &mut all_free) } == 0 {
            continue;
        }
        let mut name = [0u16; 261];
        let got = if kind == 4 { 0 } else { unsafe {
            GetVolumeInformationW(wide.as_ptr(), name.as_mut_ptr(), name.len() as u32, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0)
        } };
        let len = name.iter().position(|&c| c == 0).unwrap_or(0);
        let label = if got != 0 { String::from_utf16_lossy(&name[..len]) } else { String::new() };
        out.push(Drive { path: root, label, total, free, removable: kind == 2 });
    }
    out
}

#[cfg(unix)]
fn drives() -> Vec<Drive> {
    let space = |p: &str| -> Option<(u64, u64)> {
        let c = std::ffi::CString::new(p).ok()?;
        let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
        if unsafe { libc::statvfs(c.as_ptr(), &mut s) } != 0 {
            return None;
        }
        Some((s.f_blocks as u64 * s.f_frsize as u64, s.f_bavail as u64 * s.f_frsize as u64))
    };
    space("/")
        .map(|(total, free)| vec![Drive { path: "/".into(), label: String::new(), total, free, removable: false }])
        .unwrap_or_default()
}

/// Linux: WebKitGTK lets a page read another scheme's answers (fetch(), an <audio> or <video> with crossorigin) only
/// from schemes marked CORS-enabled, and only http and https are by default. The app's pages are tauri://localhost
/// and the songs and films media://localhost (media.rs): without this, whatever CORS headers media.rs sends, WebKit
/// refuses them ("Cross origin requests are only supported for HTTP"). Windows' WebView2 serves the schemes as http.
#[cfg(target_os = "linux")]
fn media_cors(w: &tauri::WebviewWindow) {
    let _ = w.with_webview(|wv| {
        use webkit2gtk::{SecurityManagerExt, WebContextExt, WebViewExt};
        if let Some(sm) = wv.inner().context().and_then(|c| c.security_manager()) {
            sm.register_uri_scheme_as_cors_enabled("media");
        }
    });
}
#[cfg(not(target_os = "linux"))]
fn media_cors(_: &tauri::WebviewWindow) {}

/// A window shows itself once its page has painted (no white flash); if the page never says so, it shows anyway.
fn show_later(w: tauri::WebviewWindow) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        let _ = w.show();
    });
}

/// Another start while StellarVisor runs: a file opens in a focus-mode window of its own; no file brings the main
/// window forward.
fn second_start(app: &AppHandle, argv: Vec<String>, cwd: String) {
    /* This runs on the main thread, inside the message the second start sent. Building a webview window there deadlocks
       on Windows (WebView2 waits for the very thread that is waiting for it: wry#583, as Tauri's docs warn): the app
       froze with no new window, and every later double click went to the frozen one. So windows are built on a thread
       of their own; Tauri hands the work to the main thread once this message has returned. */
    let file = argv.into_iter().skip(1).find(|a| !a.starts_with('-'))
        .map(|f| { let p = PathBuf::from(&f); if p.is_relative() && !cwd.is_empty() { PathBuf::from(&cwd).join(p).to_string_lossy().into_owned() } else { f } });
    if file.is_none() {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            return;
        }
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let built = match file {
            Some(file) => {
                let n = WINDOWS.fetch_add(1, Ordering::Relaxed);
                let script = format!("window.__SR_OPEN = {};", serde_json::to_string(&file).unwrap_or_else(|_| "null".into()));
                WebviewWindowBuilder::new(&app, format!("doc{n}"), WebviewUrl::App("index.html".into()))
                    .title("StellarVisor")
                    .inner_size(1180.0, 860.0)
                    .min_inner_size(720.0, 560.0)
                    .decorations(false)
                    .visible(false)
                    .center()
                    .initialization_script(&script)
                    .build()
            }
            // the main window was closed while a document window stayed open: starting again opens a new one
            None => WebviewWindowBuilder::new(&app, "main", WebviewUrl::App("index.html".into()))
                .title("StellarVisor")
                .inner_size(1320.0, 840.0)
                .min_inner_size(1100.0, 700.0)
                .decorations(false)
                .visible(false)
                .center()
                .build(),
        };
        if let Ok(w) = built {
            media_cors(&w);
            show_later(w);
        }
    });
}

fn main() {
    // the updater (update.rs): a copy of this program in the update folder that runs the new installer; no window
    #[cfg(windows)]
    {
        let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
        if args.first().map(String::as_str) == Some("--sv-update") {
            std::process::exit(update::run_helper(&args[1..]));
        }
    }
    let file = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).find(|a| !a.starts_with('-'))
        .map(|f| { let p = PathBuf::from(&f); if p.is_relative() { std::env::current_dir().map(|d| d.join(&p).to_string_lossy().into_owned()).unwrap_or(f) } else { f } });
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| second_start(app, argv, cwd)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Startup(Mutex::new(file)))
        .manage(Allowed::default())
        .manage(sound::Sounds::start())
        .manage(update::Updater::default())
        .register_uri_scheme_protocol("viewer", community::serve)
        /* music and films, streamed by ranges (media.rs); each request is read on a thread of its own */
        .register_asynchronous_uri_scheme_protocol("media", |_ctx, req, responder| {
            let _ = tauri::async_runtime::spawn_blocking(move || responder.respond(media::serve(&req)));
        })
        .invoke_handler(tauri::generate_handler![startup_file, places, list_dir, stat, read_text, read_bytes, write_text, write_bytes, pick_save, pick_folder, search, reveal, sound::play_sound, sound::preload_sounds, community::community_list, community::community_install, community::community_remove, media::media_token, update::update_check, update::update_download, update::update_state, update::update_cancel, update::update_staged, update::update_install, update::update_after, photo::photo_decode])
        .setup(|app| {
            update::cleanup(app.handle().clone());
            if let Some(w) = app.get_webview_window("main") {
                media_cors(&w);
                show_later(w);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("StellarVisor could not start")
        /* the last window closed: a sound still playing (the click that closed it; there is no closing sound) ends
           before the process does (sound.rs wait_quiet, 1.5 s at most). The single-instance lock goes first: the plugin
           would keep it until after this handler, so a file opened meanwhile (a double click in Explorer) was handed to
           this exiting copy, whose main thread is asleep here, and was lost with it. Released, the new start becomes a
           StellarVisor of its own and opens the file. */
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                tauri_plugin_single_instance::destroy(app);
                app.state::<sound::Sounds>().wait_quiet(Duration::from_millis(1500));
            }
        });
}
