// EgoCraft's desktop app: its own window around the same built app (dist/)
// as the web build and `npm run serve`. The app's files are built into this
// program and served to the window by Tauri itself, so there is no server,
// no port and no Node runtime, and nothing is reachable from outside the
// computer.
//
// Studies are kept where the app always keeps them, in its own storage
// (IndexedDB), which for this window is the app's own and always at the same
// address. Saved files (.egocraft studies, results, code) go to Downloads.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};

use tauri::webview::DownloadEvent;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

/// Where a downloaded file goes: the Downloads folder, never over a file already there.
fn download_target(downloads: &Path, suggested: &Path) -> PathBuf {
    let name = suggested
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "download".into());
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (name[..i].to_string(), name[i..].to_string()),
        _ => (name.clone(), String::new()),
    };
    let mut path = downloads.join(&name);
    let mut n = 2;
    while path.exists() {
        path = downloads.join(format!("{stem} ({n}){ext}"));
        n += 1;
    }
    path
}

// ---- Feedback and ideas ----
// The notes a person types in Help > Feedback and ideas are kept in
// `feedback.md` in EgoCraft's own folder (on Windows
// %LOCALAPPDATA%\io.github.nu-stats.egocraft). The page builds the file's text
// (see src/feedback/feedback.ts); this side only reads and writes it. Nothing
// is sent anywhere.

/// The most of the file that is read, in bytes.
const FEEDBACK_MAX: u64 = 8 * 1024 * 1024;

fn feedback_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| format!("EgoCraft's folder could not be found: {e}"))?;
    Ok(dir.join("feedback.md"))
}

/// The file's text; empty when there is none yet; an error when it is too big or unreadable.
fn read_feedback(path: &Path) -> Result<String, String> {
    match std::fs::metadata(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(String::new()),
        Err(e) => return Err(format!("{}: {e}", path.display())),
        Ok(m) if m.len() > FEEDBACK_MAX => {
            return Err(format!("{} is too large to open (over 8 MB).", path.display()));
        }
        Ok(_) => {}
    }
    let bytes = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Writes the whole file, through a temporary file so a failure never leaves half of it.
fn write_feedback(path: &Path, text: &str) -> Result<(), String> {
    if text.len() as u64 > FEEDBACK_MAX {
        return Err("The notes are too large to save (over 8 MB).".into());
    }
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let tmp = path.with_extension("md.tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("{}: {e}", path.display())
    })
}

#[tauri::command]
fn feedback_path(app: tauri::AppHandle) -> Result<String, String> {
    Ok(feedback_file(&app)?.display().to_string())
}

#[tauri::command]
fn feedback_read(app: tauri::AppHandle) -> Result<String, String> {
    read_feedback(&feedback_file(&app)?)
}

#[tauri::command]
fn feedback_write(app: tauri::AppHandle, text: String) -> Result<(), String> {
    write_feedback(&feedback_file(&app)?, &text)
}

fn open_window(app: &tauri::AppHandle) -> Result<(), String> {
    let downloads = app.path().download_dir().map_err(|e| e.to_string())?;
    let handle = app.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("EgoCraft")
        .inner_size(1280.0, 820.0)
        .min_inner_size(900.0, 600.0)
        // Files dragged onto the window go to the page's own drop zones
        // (the ego, alter and tie files), not to Tauri.
        .disable_drag_drop_handler()
        // Saving a study, results or code is a download of a generated file:
        // save it in Downloads and say where it went.
        .on_download(move |_webview, event| {
            match event {
                DownloadEvent::Requested { destination, .. } => {
                    *destination = download_target(&downloads, destination);
                }
                DownloadEvent::Finished { path, success, .. } => {
                    let message = match (success, path) {
                        (true, Some(p)) => format!("Saved to {}", p.display()),
                        _ => "The file could not be saved.".to_string(),
                    };
                    handle
                        .dialog()
                        .message(message)
                        .title("EgoCraft")
                        .kind(if success { MessageDialogKind::Info } else { MessageDialogKind::Error })
                        .show(|_| {});
                }
                _ => {}
            }
            true
        })
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn main() {
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![feedback_path, feedback_read, feedback_write])
        .setup(|app| {
            let handle = app.handle().clone();
            if let Err(message) = open_window(&handle) {
                handle
                    .dialog()
                    .message(format!("EgoCraft could not open its window.\n\n{message}"))
                    .title("EgoCraft")
                    .kind(MessageDialogKind::Error)
                    .blocking_show();
                std::process::exit(1);
            }
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("EgoCraft could not start: {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::{download_target, read_feedback, write_feedback};
    use std::fs;

    #[test]
    fn feedback_is_kept_replaced_whole_and_a_missing_file_is_empty() {
        let dir = std::env::temp_dir().join(format!("egocraft-fb-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let file = dir.join("sub").join("feedback.md");
        assert_eq!(read_feedback(&file).unwrap(), "");
        write_feedback(&file, "# EgoCraft feedback\n\n## 1 | 2026-12-05 | Missing | new\nA note\n").unwrap();
        assert!(read_feedback(&file).unwrap().starts_with("# EgoCraft feedback"));
        write_feedback(&file, "# EgoCraft feedback\n").unwrap();
        assert_eq!(read_feedback(&file).unwrap(), "# EgoCraft feedback\n");
        assert!(!file.with_extension("md.tmp").exists());
        // a file over 8 MB is not read
        fs::write(&file, vec![b'x'; 8 * 1024 * 1024 + 1]).unwrap();
        assert!(read_feedback(&file).is_err());
        // bytes that are not UTF-8 do not crash it
        fs::write(&file, [0xff, 0xfe, b'a']).unwrap();
        assert!(read_feedback(&file).unwrap().ends_with('a'));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_download_never_replaces_a_file() {
        let dir = std::env::temp_dir().join(format!("egocraft-dl-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let first = download_target(&dir, "study.egocraft".as_ref());
        assert_eq!(first, dir.join("study.egocraft"));
        fs::write(&first, "x").unwrap();
        assert_eq!(download_target(&dir, "study.egocraft".as_ref()), dir.join("study (2).egocraft"));
        assert_eq!(download_target(&dir, "".as_ref()), dir.join("download"));
        assert_eq!(download_target(&dir, ".hidden".as_ref()), dir.join(".hidden"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
