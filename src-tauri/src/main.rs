// StellarReader · the engine. The interface (../src) is plain HTML/CSS/JS drawn by the system's webview; everything
// that touches the disk is here: folders, drives, reading and saving files, search, and the file the app was opened
// with. Opening a second file (right click > Open with, while StellarReader is running) opens it in a window of its
// own, in focus mode.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::collections::VecDeque;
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
static WINDOWS: AtomicUsize = AtomicUsize::new(1);

#[derive(Serialize)]
struct Entry {
    name: String,
    path: String,
    dir: bool,
    size: u64,
    /// milliseconds since 1970
    modified: u64,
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

/// Hidden things are not shown: dot files everywhere, and the hidden or system attribute on Windows.
fn hidden(name: &str, _md: &fs::Metadata) -> bool {
    if name.starts_with('.') || name.starts_with('$') {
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

/// The file StellarReader was started with (`stellarreader "C:\...\notes.md"`), handed out once.
#[tauri::command]
fn startup_file(state: State<Startup>) -> Option<String> {
    state.0.lock().ok().and_then(|mut f| f.take())
}

#[tauri::command]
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

#[tauri::command]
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

#[tauri::command]
fn stat(path: String) -> Result<Entry, String> {
    let p = PathBuf::from(&path);
    let md = fs::metadata(&p).map_err(err)?;
    Ok(entry(&p, &md))
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    let md = fs::metadata(&path).map_err(err)?;
    if md.len() > MAX_TEXT {
        return Err("too_big".into());
    }
    let bytes = fs::read(&path).map_err(err)?;
    let text = match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => String::from_utf8_lossy(e.as_bytes()).into_owned(),
    };
    Ok(text.strip_prefix('\u{feff}').map(str::to_owned).unwrap_or(text))
}

#[tauri::command]
fn read_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let md = fs::metadata(&path).map_err(err)?;
    if md.len() > MAX_BYTES {
        return Err("too_big".into());
    }
    Ok(tauri::ipc::Response::new(fs::read(&path).map_err(err)?))
}

/// Saves through a temporary file next to the original and a rename, so a crash or a full disk never leaves half a file.
#[tauri::command]
fn write_text(path: String, text: String) -> Result<Entry, String> {
    let p = PathBuf::from(&path);
    let dir = p.parent().ok_or("bad_path")?;
    let name = p.file_name().ok_or("bad_path")?.to_string_lossy().into_owned();
    let tmp = dir.join(format!(".{name}.stellarreader-tmp"));
    fs::write(&tmp, text.as_bytes()).map_err(err)?;
    if let Err(e) = fs::rename(&tmp, &p) {
        let _ = fs::remove_file(&tmp);
        return Err(err(e));
    }
    let md = fs::metadata(&p).map_err(err)?;
    Ok(entry(&p, &md))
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

fn search_blocking(root: PathBuf, query: String, limit: usize) -> Vec<Entry> {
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
        if out.len() >= limit || seen > 400_000 || start.elapsed() > Duration::from_millis(2500) {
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
async fn search(root: String, query: String, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    let limit = limit.unwrap_or(200).min(1000);
    tauri::async_runtime::spawn_blocking(move || search_blocking(PathBuf::from(root), query, limit))
        .await
        .map_err(err)
}

/// Shows the file in the system's file manager.
#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    #[cfg(windows)]
    std::process::Command::new("explorer").args(["/select,", &path]).spawn().map_err(err)?;
    #[cfg(target_os = "macos")]
    std::process::Command::new("open").args(["-R", &path]).spawn().map_err(err)?;
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let dir = Path::new(&path).parent().unwrap_or(Path::new("/"));
        std::process::Command::new("xdg-open").arg(dir).spawn().map_err(err)?;
    }
    Ok(())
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
        if unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut free, &mut total, &mut all_free) } == 0 {
            continue;
        }
        let mut name = [0u16; 261];
        let got = unsafe {
            GetVolumeInformationW(wide.as_ptr(), name.as_mut_ptr(), name.len() as u32, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0)
        };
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

/// A window shows itself once its page has painted (no white flash); if the page never says so, it shows anyway.
fn show_later(w: tauri::WebviewWindow) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        let _ = w.show();
    });
}

/// Another start while StellarReader runs: a file opens in a focus-mode window of its own; no file brings the main
/// window forward.
fn second_start(app: &AppHandle, argv: Vec<String>) {
    match argv.into_iter().skip(1).find(|a| !a.starts_with('-')) {
        Some(file) => {
            let n = WINDOWS.fetch_add(1, Ordering::Relaxed);
            let script = format!("window.__SR_OPEN = {};", serde_json::to_string(&file).unwrap_or_else(|_| "null".into()));
            let built = WebviewWindowBuilder::new(app, format!("doc{n}"), WebviewUrl::App("index.html".into()))
                .title("StellarReader")
                .inner_size(1180.0, 860.0)
                .min_inner_size(720.0, 560.0)
                .decorations(false)
                .visible(false)
                .center()
                .initialization_script(&script)
                .build();
            if let Ok(w) = built {
                show_later(w);
            }
        }
        None => {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }
    }
}

fn main() {
    let file = std::env::args().skip(1).find(|a| !a.starts_with('-'));
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| second_start(app, argv)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Startup(Mutex::new(file)))
        .invoke_handler(tauri::generate_handler![startup_file, places, list_dir, stat, read_text, read_bytes, write_text, search, reveal])
        .setup(|app| {
            if let Some(w) = app.get_webview_window("main") {
                show_later(w);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("StellarReader could not start");
}
