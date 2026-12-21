//! Redline backend: read-only file access, folder listing, file watching,
//! sidecar note storage, exports to user-chosen paths and CLI install.
//!
//! Hard rule: nothing here ever writes to a Markdown file.

use base64::Engine;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, State};

const MD_EXTS: &[&str] = &["md", "markdown", "mdown", "mkd"];

fn is_markdown(p: &Path) -> bool {
    p.extension()
        .and_then(|e| e.to_str())
        .map(|e| MD_EXTS.contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Plain display form of a path. Windows `canonicalize` returns verbatim paths
/// (`\\?\C:\x`, `\\?\UNC\server\share\x`) that the webview, dialogs and
/// watcher events never use, so strip the prefix to keep path strings comparable.
fn display_path(p: &Path) -> String {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        return rest.to_string();
    }
    s.into_owned()
}

/// Key used to find a document's notes. Windows paths are case-insensitive and
/// accept either separator, so fold both there; elsewhere the path is the key.
fn note_key(doc_path: &str) -> String {
    if cfg!(windows) {
        doc_path.replace('/', "\\").to_lowercase()
    } else {
        doc_path.to_string()
    }
}

#[derive(Default)]
struct AppState {
    watchers: Mutex<Vec<(String, RecommendedWatcher)>>,
    pending_open: Mutex<Vec<String>>,
}

#[derive(Serialize)]
struct TreeEntry {
    name: String,
    path: String,
    is_dir: bool,
    children: Vec<TreeEntry>,
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn path_kind(path: String) -> String {
    let p = Path::new(&path);
    if p.is_dir() {
        "dir".into()
    } else if p.is_file() {
        "file".into()
    } else {
        "missing".into()
    }
}

/// Read a local image and return a data: URL so the sandboxed webview can show it.
#[tauri::command]
fn read_image_data_url(path: String) -> Result<String, String> {
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    if bytes.len() > 25 * 1024 * 1024 {
        return Err("image too large".into());
    }
    let ext = Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => return Err("unsupported image type".into()),
    };
    Ok(format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

fn walk(dir: &Path, depth: usize) -> Vec<TreeEntry> {
    let mut out = Vec::new();
    if depth > 12 {
        return out;
    }
    let Ok(rd) = std::fs::read_dir(dir) else { return out };
    let mut entries: Vec<_> = rd.flatten().collect();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());
    for e in entries {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') || name == "node_modules" || name == "target" {
            continue;
        }
        let p = e.path();
        if p.is_dir() {
            let children = walk(&p, depth + 1);
            if !children.is_empty() {
                out.push(TreeEntry { name, path: p.to_string_lossy().into(), is_dir: true, children });
            }
        } else if is_markdown(&p) {
            out.push(TreeEntry { name, path: p.to_string_lossy().into(), is_dir: false, children: vec![] });
        }
    }
    // folders first
    out.sort_by_key(|e| !e.is_dir);
    out
}

#[tauri::command]
fn list_markdown_tree(path: String) -> Vec<TreeEntry> {
    walk(Path::new(&path), 0)
}

/// Watch a file or folder; emits `fs-change` with the changed markdown paths.
#[tauri::command]
fn watch(app: AppHandle, state: State<AppState>, path: String) -> Result<(), String> {
    let mut ws = state.watchers.lock().unwrap();
    if ws.iter().any(|(p, _)| p == &path) {
        return Ok(());
    }
    let handle = app.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            if matches!(ev.kind, notify::EventKind::Access(_)) {
                return;
            }
            let paths: Vec<String> = ev
                .paths
                .iter()
                .filter(|p| is_markdown(p))
                .map(|p| p.to_string_lossy().to_string())
                .collect();
            if !paths.is_empty() {
                let _ = handle.emit("fs-change", paths);
            }
        }
    })
    .map_err(|e| e.to_string())?;
    let p = Path::new(&path);
    // Watch the parent of a file so atomic "write temp + rename" saves are seen.
    let (target, mode) = if p.is_dir() {
        (p.to_path_buf(), RecursiveMode::Recursive)
    } else {
        (p.parent().map(Path::to_path_buf).unwrap_or_else(|| p.to_path_buf()), RecursiveMode::NonRecursive)
    };
    watcher.watch(&target, mode).map_err(|e| e.to_string())?;
    ws.push((path, watcher));
    Ok(())
}

#[tauri::command]
fn unwatch(state: State<AppState>, path: String) {
    state.watchers.lock().unwrap().retain(|(p, _)| p != &path);
}

fn notes_file(app: &AppHandle, doc_path: &str) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("notes");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let hash = Sha256::digest(note_key(doc_path).as_bytes());
    let name: String = hash.iter().take(16).map(|b| format!("{b:02x}")).collect();
    Ok(dir.join(format!("{name}.json")))
}

/// Notes live in the app data folder, keyed by a hash of the document path.
#[tauri::command]
fn load_notes(app: AppHandle, doc_path: String) -> Result<String, String> {
    let f = notes_file(&app, &doc_path)?;
    Ok(std::fs::read_to_string(f).unwrap_or_else(|_| "null".into()))
}

#[tauri::command]
fn save_notes(app: AppHandle, doc_path: String, json: String) -> Result<(), String> {
    let f = notes_file(&app, &doc_path)?;
    std::fs::write(f, json).map_err(|e| e.to_string())
}

/// Write an export (HTML) to a path the user picked in a save dialog.
/// Refuses Markdown targets so Redline can never overwrite a .md file.
#[tauri::command]
fn write_export(path: String, contents: String) -> Result<(), String> {
    let p = Path::new(&path);
    if is_markdown(p) {
        return Err("Redline never writes Markdown files".into());
    }
    std::fs::write(p, contents).map_err(|e| e.to_string())
}

/// Write a binary export (e.g. .docx, .pdf) sent as base64. Same Markdown guard as write_export.
#[tauri::command]
fn write_export_bytes(path: String, base64_data: String) -> Result<(), String> {
    use base64::Engine;
    let p = Path::new(&path);
    if is_markdown(p) {
        return Err("Redline never writes Markdown files".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.as_bytes())
        .map_err(|e| e.to_string())?;
    std::fs::write(p, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn take_pending_open(state: State<AppState>) -> Vec<String> {
    std::mem::take(&mut *state.pending_open.lock().unwrap())
}

/// Size of a file in bytes, or 0 if it does not exist yet (used to wait for a PDF to finish).
#[tauri::command]
fn file_size(path: String) -> u64 {
    std::fs::metadata(path).map(|m| m.len()).unwrap_or(0)
}

/// Save the current page straight to a PDF file, without the print dialog.
/// macOS only (WebKit print operation in "save" mode); other platforms use the print dialog.
#[tauri::command]
fn save_pdf(window: tauri::WebviewWindow, path: String, page_w_mm: f64, page_h_mm: f64) -> Result<(), String> {
    if is_markdown(Path::new(&path)) {
        return Err("Redline never writes Markdown files".into());
    }
    let _ = std::fs::remove_file(&path);
    #[cfg(target_os = "macos")]
    {
        window
            .with_webview(move |wv| unsafe { mac_pdf::save(wv.inner(), wv.ns_window(), &path, page_w_mm, page_h_mm) })
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (window, page_w_mm, page_h_mm);
        Err("unsupported".into())
    }
}

#[cfg(target_os = "macos")]
mod mac_pdf {
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2_app_kit::{NSPrintInfo, NSPrintJobSavingURL, NSPrintSaveJob, NSWindow};
    use objc2_foundation::{NSSize, NSString, NSURL};
    use objc2_web_kit::WKWebView;

    pub unsafe fn save(webview: *mut std::ffi::c_void, ns_window: *mut std::ffi::c_void, path: &str, w_mm: f64, h_mm: f64) {
        let view = &*(webview as *const WKWebView);
        let window = &*(ns_window as *const NSWindow);
        let pt = |mm: f64| mm * 72.0 / 25.4;
        let info: Retained<NSPrintInfo> = NSPrintInfo::new();
        info.setPaperSize(NSSize::new(pt(w_mm), pt(h_mm)));
        info.setTopMargin(0.0);
        info.setBottomMargin(0.0);
        info.setLeftMargin(0.0);
        info.setRightMargin(0.0);
        info.setVerticallyCentered(false);
        info.setHorizontallyCentered(false);
        info.setJobDisposition(NSPrintSaveJob);
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        let dict = info.dictionary();
        dict.setObject_forKey(&*(Retained::as_ptr(&url) as *const AnyObject), &*(NSPrintJobSavingURL as *const _ as *const objc2_foundation::NSString as *const _));
        let op = view.printOperationWithPrintInfo(&info);
        op.setShowsPrintPanel(false);
        op.setShowsProgressPanel(false);
        // WebKit needs the print view to have a real frame, or pages come out blank.
        if let Some(v) = op.view() {
            v.setFrame(view.frame());
        }
        op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(window, None, None, std::ptr::null_mut());
    }
}

#[tauri::command]
fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

/// Opens the file in the user's text editor, never in Redline itself (Redline
/// may be the default .md app). Redline only launches the editor; it never
/// writes the file. Live reload shows the saved edits.
#[tauri::command]
fn open_in_editor(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err("File not found".into());
    }
    editor::open(&p)
}

mod editor {
    use std::path::Path;
    use std::process::{Command, Stdio};

    fn ok(c: &mut Command) -> bool {
        c.stdout(Stdio::null()).stderr(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
    }

    #[cfg(target_os = "macos")]
    pub fn open(p: &Path) -> Result<String, String> {
        // Code editors first, by bundle id; then the system's plain-text editor.
        const APPS: [(&str, &str); 7] = [
            ("com.microsoft.VSCode", "Visual Studio Code"),
            ("com.todesktop.230313mzl4w4u92", "Cursor"),
            ("dev.zed.Zed", "Zed"),
            ("com.sublimetext.4", "Sublime Text"),
            ("com.panic.Nova", "Nova"),
            ("app.markedit.MarkEdit", "MarkEdit"),
            ("com.barebones.bbedit", "BBEdit"),
        ];
        for (id, name) in APPS {
            if ok(Command::new("open").arg("-b").arg(id).arg(p)) {
                return Ok(name.into());
            }
        }
        if ok(Command::new("open").arg("-t").arg(p)) {
            return Ok("your text editor".into());
        }
        Err("No text editor found".into())
    }

    #[cfg(target_os = "windows")]
    pub fn open(p: &Path) -> Result<String, String> {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        if ok(Command::new("cmd").args(["/C", "code"]).arg(p).creation_flags(NO_WINDOW)) {
            return Ok("Visual Studio Code".into());
        }
        Command::new("notepad").arg(p).spawn().map(|_| "Notepad".into()).map_err(|e| e.to_string())
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    pub fn open(p: &Path) -> Result<String, String> {
        for (bin, name) in [("code", "Visual Studio Code"), ("zed", "Zed"), ("subl", "Sublime Text"), ("gnome-text-editor", "Text Editor"), ("gedit", "gedit"), ("kate", "Kate")] {
            if Command::new(bin).arg(p).stdout(Stdio::null()).stderr(Stdio::null()).spawn().is_ok() {
                return Ok(name.into());
            }
        }
        Err("No text editor found (tried code, zed, subl, gnome-text-editor, gedit, kate)".into())
    }
}

/// Install the `redline` command. Returns a message for the user.
///
/// - macOS: the bundled shell script (`open -a Redline`) into /usr/local/bin,
///   falling back to ~/.local/bin.
/// - Linux: a shell script into ~/.local/bin that starts this executable
///   (or the AppImage) in the background.
/// - Windows: `redline.cmd` into %LOCALAPPDATA%\Microsoft\WindowsApps (on PATH by
///   default), falling back to %LOCALAPPDATA%\Redline\bin.
#[tauri::command]
fn install_cli(app: AppHandle) -> Result<String, String> {
    let (script, name, candidates) = cli_script(&app)?;
    let mut last_err = String::from("no install location");
    for dir in candidates {
        if std::fs::create_dir_all(&dir).is_err() {
            continue;
        }
        let target = dir.join(name);
        match std::fs::write(&target, &script) {
            Ok(_) => {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o755));
                }
                let shown = target.to_string_lossy().to_string();
                return Ok(if dir_on_path(&dir) {
                    format!("Installed {shown}. Try: redline README.md")
                } else {
                    format!("Installed {shown}. Add {} to your PATH, then try: redline README.md", dir.to_string_lossy())
                });
            }
            Err(e) => last_err = e.to_string(),
        }
    }
    Err(format!("Could not install the redline command: {last_err}"))
}

fn dir_on_path(dir: &Path) -> bool {
    std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).any(|d| d == dir))
        .unwrap_or(false)
}

#[cfg(target_os = "macos")]
fn cli_script(app: &AppHandle) -> Result<(String, &'static str, Vec<PathBuf>), String> {
    let mut candidates: Vec<PathBuf> = vec![PathBuf::from("/usr/local/bin")];
    if let Ok(home) = app.path().home_dir() {
        candidates.push(home.join(".local/bin"));
    }
    Ok((include_str!("../cli/redline").to_string(), "redline", candidates))
}

#[cfg(all(unix, not(target_os = "macos")))]
fn cli_script(app: &AppHandle) -> Result<(String, &'static str, Vec<PathBuf>), String> {
    // Inside an AppImage, current_exe is a temporary mount; $APPIMAGE is the real file.
    let exe = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .or_else(|| std::env::current_exe().ok())
        .ok_or("Could not find the Redline executable")?;
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let bin = home.join(".local/bin");
    if exe == bin.join("redline") {
        return Err("Redline itself is installed as ~/.local/bin/redline".into());
    }
    Ok((linux_cli_script(&exe.to_string_lossy()), "redline", vec![bin]))
}

#[cfg(windows)]
fn cli_script(app: &AppHandle) -> Result<(String, &'static str, Vec<PathBuf>), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let local = app.path().local_data_dir().map_err(|e| e.to_string())?;
    let candidates = vec![local.join("Microsoft").join("WindowsApps"), local.join("Redline").join("bin")];
    Ok((windows_cli_script(&display_path(&exe)), "redline.cmd", candidates))
}

/// POSIX sh launcher for Linux: absolute path of the argument, app started detached.
#[allow(dead_code)]
fn linux_cli_script(exe: &str) -> String {
    let quoted = format!("'{}'", exe.replace('\'', r"'\''"));
    format!(
        r#"#!/bin/sh
# redline — open a Markdown file or folder in Redline.
# Usage: redline [path]
target="${{1:-.}}"
case "$target" in /*) abs="$target" ;; *) abs="$(cd "$(dirname "$target")" && pwd)/$(basename "$target")" ;; esac
nohup {quoted} "$abs" >/dev/null 2>&1 &
"#
    )
}

/// cmd.exe launcher for Windows: `%~f1` is the argument's full path.
#[allow(dead_code)]
fn windows_cli_script(exe: &str) -> String {
    let exe = exe.replace('%', "%%");
    format!(
        "@echo off\r\nrem redline - open a Markdown file or folder in Redline.\r\nrem Usage: redline [path]\r\nsetlocal\r\nset \"target=%~f1\"\r\nif \"%~1\"==\"\" set \"target=%CD%\"\r\nstart \"\" \"{exe}\" \"%target%\"\r\n"
    )
}

/// Paths passed on a command line (CLI, Windows/Linux "Open with", file
/// associations). Relative paths resolve against `cwd`: for a second instance
/// that is the caller's working directory, not ours.
fn args_paths(args: &[String], cwd: Option<&Path>) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = Path::new(a);
            match cwd {
                Some(c) if p.is_relative() => c.join(p),
                _ => p.to_path_buf(),
            }
        })
        .filter_map(|p| std::fs::canonicalize(p).ok())
        .map(|p| display_path(&p))
        .collect()
}

fn deliver_open(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    app.state::<AppState>().pending_open.lock().unwrap().extend(paths.clone());
    let _ = app.emit("open-paths", paths);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_focus();
    }
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let mac = cfg!(target_os = "macos");
    let item = |id: &str, label: &str, accel: Option<&str>| MenuItem::with_id(app, id, label, true, accel);
    let sep = || PredefinedMenuItem::separator(app);
    // GTK 3 (Linux) has no predefined Close/Quit/Minimize/Full Screen and Windows has
    // no predefined Full Screen, so those are plain items handled in `on_menu`.
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item("open-file", "Open File…", Some("CmdOrCtrl+O"))?,
            &item("open-folder", "Open Folder…", Some("CmdOrCtrl+Shift+O"))?,
            &item("open-in-editor", "Open in Editor", Some("CmdOrCtrl+E"))?,
            &sep()?,
            &item("export-pdf", "Export PDF…", Some("CmdOrCtrl+P"))?,
            &item("export-docx", "Export Word Document…", Some("CmdOrCtrl+Shift+W"))?,
            &item("export-html", "Export Standalone HTML…", Some("CmdOrCtrl+Shift+E"))?,
            &sep()?,
        ],
    )?;
    if mac {
        file.append(&PredefinedMenuItem::close_window(app, None)?)?;
    } else {
        file.append(&item("close-window", "Close Window", Some("CmdOrCtrl+W"))?)?;
        file.append(&item("quit", "Exit", Some("CmdOrCtrl+Q"))?)?;
    }
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
            &sep()?,
            &item("find", "Find…", Some("CmdOrCtrl+F"))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item("toggle-diff", "Toggle Diff View", Some("CmdOrCtrl+D"))?,
            &item("next-change", "Next Change", Some("CmdOrCtrl+]"))?,
            &item("prev-change", "Previous Change", Some("CmdOrCtrl+["))?,
            &sep()?,
            &item("toggle-review", "Review Mode", Some("CmdOrCtrl+Shift+R"))?,
            &item("toggle-sidebar", "Toggle Sidebar", Some("CmdOrCtrl+\\"))?,
            &sep()?,
            &item("zoom-in", "Larger Text", Some("CmdOrCtrl+="))?,
            &item("zoom-out", "Smaller Text", Some("CmdOrCtrl+-"))?,
        ],
    )?;
    let go = Submenu::with_items(
        app,
        "Go",
        true,
        &[
            &item("go-back", "Back", Some("CmdOrCtrl+Alt+Left"))?,
            &item("go-forward", "Forward", Some("CmdOrCtrl+Alt+Right"))?,
        ],
    )?;
    if mac {
        let app_menu = Submenu::with_items(
            app,
            "Redline",
            true,
            &[
                &PredefinedMenuItem::about(app, Some("About Redline"), None)?,
                &sep()?,
                &item("install-cli", "Install 'redline' Command in PATH…", None)?,
                &sep()?,
                &PredefinedMenuItem::hide(app, None)?,
                &PredefinedMenuItem::quit(app, None)?,
            ],
        )?;
        let window = Submenu::with_items(
            app,
            "Window",
            true,
            &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?],
        )?;
        return Menu::with_items(app, &[&app_menu, &file, &edit, &view, &go, &window]);
    }
    let info = app.package_info();
    let about = tauri::menu::AboutMetadataBuilder::new()
        .name(Some("Redline"))
        .version(Some(info.version.to_string()))
        .comments(Some("A free, offline Markdown reader for reviewing AI-written docs."))
        .icon(app.default_window_icon().cloned())
        .build();
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[&item("minimize", "Minimize", None)?, &item("toggle-fullscreen", "Toggle Full Screen", Some("F11"))?],
    )?;
    let help = Submenu::with_items(
        app,
        "Help",
        true,
        &[
            &item("install-cli", "Install 'redline' Command…", None)?,
            &sep()?,
            &PredefinedMenuItem::about(app, Some("About Redline"), Some(about))?,
        ],
    )?;
    Menu::with_items(app, &[&file, &edit, &view, &go, &window, &help])
}

/// Window commands done natively; everything else goes to the webview.
fn on_menu(app: &AppHandle, id: &str) {
    let win = app.get_webview_window("main");
    match (id, win) {
        ("quit", _) => app.exit(0),
        ("close-window", Some(w)) => {
            let _ = w.close();
        }
        ("minimize", Some(w)) => {
            let _ = w.minimize();
        }
        ("toggle-fullscreen", Some(w)) => {
            let full = w.is_fullscreen().unwrap_or(false);
            let _ = w.set_fullscreen(!full);
        }
        _ => {
            let _ = app.emit("menu", id.to_string());
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            deliver_open(app, args_paths(&args, Some(Path::new(&cwd))));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .setup(|app| {
            let handle = app.handle();
            let menu = build_menu(handle)?;
            app.set_menu(menu)?;
            app.on_menu_event(|app, ev| on_menu(app, &ev.id().0));
            // First launch: CLI and Windows/Linux file associations pass paths as args.
            let args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir().ok();
            app.state::<AppState>().pending_open.lock().unwrap().extend(args_paths(&args, cwd.as_deref()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_text,
            path_kind,
            read_image_data_url,
            list_markdown_tree,
            watch,
            unwatch,
            load_notes,
            save_notes,
            write_export,
            write_export_bytes,
            take_pending_open,
            print_page,
            save_pdf,
            file_size,
            install_cli,
            open_in_editor
        ])
        .build(tauri::generate_context!())
        .expect("error while building Redline");

    app.run(|_app, _event| {
        // macOS delivers Finder "Open With" and `open -a Redline file` as Opened events.
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = &_event {
            let paths = urls
                .iter()
                .filter_map(|u| u.to_file_path().ok())
                .map(|p| std::fs::canonicalize(&p).unwrap_or(p))
                .map(|p| {
                    let s = p.to_string_lossy().to_string();
                    if s.len() > 1 { s.trim_end_matches(['/', '\\']).to_string() } else { s }
                })
                .collect();
            deliver_open(_app, paths);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_export_refuses_markdown() {
        let dir = std::env::temp_dir().join("redline-test");
        std::fs::create_dir_all(&dir).unwrap();
        for name in ["a.md", "b.MARKDOWN", "c.mdown"] {
            let p = dir.join(name);
            assert!(write_export(p.to_string_lossy().into(), "x".into()).is_err());
            assert!(!p.exists());
        }
        let ok = dir.join("ok.html");
        assert!(write_export(ok.to_string_lossy().into(), "<p>x</p>".into()).is_ok());
        for bad in ["n.md", "n.markdown"] {
            let p = dir.join(bad);
            assert!(write_export_bytes(p.to_string_lossy().into(), "eA==".into()).is_err());
        }
        let docx = dir.join("out.docx");
        assert!(write_export_bytes(docx.to_string_lossy().into(), "eA==".into()).is_ok());
        assert_eq!(std::fs::read(&docx).unwrap(), b"x");
    }

    #[test]
    fn display_path_strips_windows_verbatim_prefix() {
        assert_eq!(display_path(Path::new(r"\\?\C:\Docs\plan.md")), r"C:\Docs\plan.md");
        assert_eq!(display_path(Path::new(r"\\?\UNC\server\share\a.md")), r"\\server\share\a.md");
        assert_eq!(display_path(Path::new("/Users/me/plan.md")), "/Users/me/plan.md");
        assert_eq!(display_path(Path::new(r"C:\Docs")), r"C:\Docs");
    }

    #[test]
    fn args_paths_resolve_against_caller_cwd() {
        let dir = std::env::temp_dir().join("redline-args-test");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("doc.md"), "# x").unwrap();
        let args = vec!["redline".to_string(), "--flag".into(), "doc.md".into(), "missing.md".into()];
        let got = args_paths(&args, Some(&dir));
        assert_eq!(got.len(), 1);
        assert!(got[0].ends_with("doc.md"));
        assert!(!got[0].starts_with(r"\\?\"));
        assert!(Path::new(&got[0]).is_absolute());
    }

    #[test]
    fn cli_scripts_embed_quoted_exe() {
        let sh = linux_cli_script("/opt/it's here/redline");
        assert!(sh.starts_with("#!/bin/sh\n"));
        assert!(sh.contains(r"nohup '/opt/it'\''s here/redline' "));
        let cmd = windows_cli_script(r"C:\Program Files\Redline\redline.exe");
        assert!(cmd.contains("start \"\" \"C:\\Program Files\\Redline\\redline.exe\" \"%target%\""));
        assert!(cmd.contains("\r\n"));
        assert_eq!(windows_cli_script("C:\\100%\\r.exe").matches("100%%").count(), 1);
    }

    #[test]
    fn note_key_is_stable() {
        assert_eq!(note_key("/a/b.md"), if cfg!(windows) { "\\a\\b.md".to_string() } else { "/a/b.md".to_string() });
    }
}
