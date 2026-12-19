//! Ladlelog's app shell: one window with the diary, publik's sign-in page when it is needed, and
//! a few commands for what a web page cannot do by itself.

mod publik;

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use publik::{Publik, Status, is_done, is_publik_page};
use serde::Serialize;
use tauri::{AppHandle, Manager, State, Url, WebviewUrl, WebviewWindowBuilder};

const IDENTIFIER: &str = "io.github.mh1044.ladlelog";
const MAIN: &str = "main";
#[cfg(desktop)]
const PAGE: &str = "publik";
/// Sent to the diary when publik's page has closed, however it closed.
#[cfg(desktop)]
const CLOSED: &str = "publik-closed";

type Shared<'a> = State<'a, Arc<Publik>>;

async fn off_main<T: Send + 'static>(
    publik: &Arc<Publik>,
    f: impl FnOnce(&Publik) -> T + Send + 'static,
) -> Result<T, String> {
    let publik = publik.clone();
    tauri::async_runtime::spawn_blocking(move || f(&publik))
        .await
        .map_err(|_| "Something went wrong. Try again.".into())
}

#[tauri::command]
fn publik_known(publik: Shared<'_>) -> bool {
    publik.known_signed_in()
}

#[tauri::command]
async fn publik_status(publik: Shared<'_>) -> Result<Status, String> {
    off_main(publik.inner(), Publik::check).await
}

/// Shows publik's sign-in inside the app. Async: on Windows a window made in a synchronous
/// command stays blank.
#[tauri::command]
async fn publik_sign_in(app: AppHandle, publik: Shared<'_>) -> Result<(), String> {
    let page = publik
        .sign_in_page()
        .ok_or("publik did not send a sign-in page. Try again.")?;
    show_page(&app, publik.origin(), &page)
}

#[tauri::command]
async fn publik_plan(app: AppHandle, publik: Shared<'_>) -> Result<(), String> {
    let page = off_main(publik.inner(), Publik::plan_page)
        .await?
        .ok_or("publik did not send its plan page. Try again.")?;
    show_page(&app, publik.origin(), &page)
}

#[tauri::command]
async fn publik_sign_out(publik: Shared<'_>) -> Result<(), String> {
    off_main(publik.inner(), Publik::sign_out).await?
}

#[derive(Serialize)]
struct ChatAnswer {
    status: u16,
    body: String,
}

#[tauri::command]
async fn publik_chat(publik: Shared<'_>, body: String) -> Result<ChatAnswer, String> {
    let a = off_main(publik.inner(), move |p| p.chat(body)).await??;
    Ok(ChatAnswer {
        status: a.status,
        body: a.body,
    })
}

#[tauri::command]
async fn publik_count(publik: Shared<'_>, first: bool) -> Result<(), String> {
    off_main(publik.inner(), move |p| p.count(first)).await
}

#[tauri::command]
async fn publik_count_use(publik: Shared<'_>, on: bool) -> Result<(), String> {
    off_main(publik.inner(), move |p| p.set_count_use(on)).await?
}

/// Opens a link in the system browser, or the phone for a helpline number.
#[tauri::command]
fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let parsed = Url::parse(&url).map_err(|_| "That link is not valid.")?;
    if !matches!(parsed.scheme(), "https" | "tel") {
        return Err("That link cannot be opened.".into());
    }
    app.opener()
        .open_url(parsed.as_str(), None::<&str>)
        .map_err(|_| "The link could not be opened.".into())
}

/// Asks where to save an export. `false` when the person cancels.
#[tauri::command]
async fn save_export(app: AppHandle, name: String, text: String) -> Result<bool, String> {
    use std::io::Write;
    use tauri_plugin_dialog::DialogExt;
    use tauri_plugin_fs::{FsExt, OpenOptions};
    let dialog = app.clone();
    let file = tauri::async_runtime::spawn_blocking(move || {
        dialog
            .dialog()
            .file()
            .set_file_name(name)
            .blocking_save_file()
    })
    .await
    .map_err(|_| "The file could not be saved.")?;
    let Some(file) = file else { return Ok(false) };
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    app.fs()
        .open(file, options)
        .and_then(|mut f| f.write_all(text.as_bytes()))
        .map_err(|_| "The file could not be saved.")?;
    Ok(true)
}

fn page_url(origin: &str, page: &str) -> Result<Url, String> {
    if !is_publik_page(page, origin) {
        return Err("publik sent a page that Ladlelog cannot open. Try again later.".into());
    }
    Url::parse(page).map_err(|e| e.to_string())
}

const NOT_OPENED: &str = "Ladlelog could not open publik's page. Try again.";

/// On a computer, publik's page opens in a small window over the diary, which keeps nothing.
#[cfg(desktop)]
fn show_page(app: &AppHandle, origin: &str, page: &str) -> Result<(), String> {
    use tauri::Emitter;
    use tauri::webview::NewWindowResponse;
    let url = page_url(origin, page)?;
    if let Some(open) = app.get_webview_window(PAGE) {
        let _ = open.set_focus();
        return Ok(());
    }
    let own = url.origin();
    let mut builder = WebviewWindowBuilder::new(app, PAGE, WebviewUrl::External(url))
        .title("publik")
        .inner_size(480.0, 700.0)
        .center()
        .incognito(true)
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .on_navigation(move |to| to.scheme() == "https" || to.origin() == own);
    if let Some(dir) = test_dir() {
        builder = builder.data_directory(dir.join("web"));
    }
    if let Some(main) = app.get_webview_window(MAIN) {
        builder = builder.parent(&main).map_err(|_| NOT_OPENED)?;
    }
    let window = builder.build().map_err(|_| NOT_OPENED)?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, tauri::WindowEvent::Destroyed) {
            let _ = handle.emit_to(MAIN, CLOSED, ());
        }
    });
    // The page can finish without a full page load, so its address is watched.
    let (handle, origin) = (app.clone(), origin.to_string());
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let Some(open) = handle.get_webview_window(PAGE) else {
                return;
            };
            if open.url().is_ok_and(|u| is_done(u.as_str(), &origin)) {
                let _ = open.close();
                return;
            }
        }
    });
    Ok(())
}

/// A phone has one web view: it goes to publik's page and comes back to the diary, which then
/// starts again from the sign-in check.
#[cfg(mobile)]
fn show_page(app: &AppHandle, origin: &str, page: &str) -> Result<(), String> {
    let url = page_url(origin, page)?;
    let main = app.get_webview_window(MAIN).ok_or(NOT_OPENED)?;
    let home = main.url().map_err(|_| NOT_OPENED)?;
    main.navigate(url).map_err(|_| NOT_OPENED)?;
    let (handle, origin) = (app.clone(), origin.to_string());
    std::thread::spawn(move || {
        let mut left = false;
        loop {
            std::thread::sleep(Duration::from_millis(500));
            let Some(main) = handle.get_webview_window(MAIN) else {
                return;
            };
            let Ok(now) = main.url() else { continue };
            if is_done(now.as_str(), &origin) || now.fragment() == Some(CLOSE) {
                let _ = main.navigate(home.clone());
                return;
            }
            let away = now.host_str() != home.host_str();
            if left && !away {
                return; // the person went back by themselves
            }
            left |= away;
        }
    });
    Ok(())
}

#[cfg(mobile)]
const CLOSE: &str = "ladlelog-close";

/// On a phone publik's page fills the app, so it gets a way back to the diary.
#[cfg(mobile)]
const CLOSE_BUTTON: &str = r#"
if (location.protocol === 'https:' && location.hostname === 'publikhq.com') {
  addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('button');
    b.textContent = 'Back to Ladlelog';
    b.style.cssText = 'position:fixed;left:12px;bottom:calc(env(safe-area-inset-bottom, 0px) + 12px);z-index:2147483647;padding:12px 16px;border-radius:999px;border:1px solid #14211b;background:#f4ecdc;color:#14211b;font:600 16px system-ui';
    b.onclick = () => { location.hash = 'ladlelog-close'; };
    document.documentElement.append(b);
  });
}"#;

/// The app's own pages: `tauri://localhost` on Apple devices, `http://tauri.localhost` elsewhere.
fn is_own_page(to: &Url) -> bool {
    to.scheme() == "tauri" || to.host_str() == Some("tauri.localhost")
}

fn open_main(app: &AppHandle) -> tauri::Result<()> {
    let builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("app/index.html".into()));
    #[cfg(desktop)]
    let builder = builder
        .title("Ladlelog")
        .inner_size(1100.0, 780.0)
        .min_inner_size(360.0, 480.0)
        .center()
        .on_navigation(is_own_page);
    #[cfg(desktop)]
    let builder = match test_dir() {
        Some(dir) => builder.data_directory(dir.join("web")),
        None => builder,
    };
    #[cfg(mobile)]
    let builder = builder
        .initialization_script(CLOSE_BUTTON)
        .on_navigation(|to| to.scheme() == "https" || is_own_page(to));
    builder.build()?;
    Ok(())
}

/// A development build can keep its files apart from an installed Ladlelog.
fn test_dir() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        std::env::var_os("LADLELOG_TEST_DATA").map(PathBuf::from)
    } else {
        None
    }
}

/// The file the app itself uses, found without starting the app.
fn self_test_path() -> PathBuf {
    let var = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let dir = if cfg!(windows) {
        var("APPDATA")
    } else if cfg!(target_os = "macos") {
        var("HOME").map(|h| h.join("Library/Application Support"))
    } else {
        var("XDG_DATA_HOME").or_else(|| var("HOME").map(|h| h.join(".local/share")))
    };
    dir.unwrap_or_else(std::env::temp_dir)
        .join(IDENTIFIER)
        .join("publik.json")
}

pub fn self_test() -> String {
    Publik::new(self_test_path()).self_test()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Registered first, as the plugin asks: a second launch focuses the open window instead.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(main) = app.get_webview_window(MAIN) {
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
        }
    }));
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let dir = test_dir().map_or_else(|| app.path().app_data_dir(), Ok)?;
            let path = dir.join("publik.json");
            app.manage(Arc::new(Publik::new(path)));
            open_main(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            publik_known,
            publik_status,
            publik_sign_in,
            publik_plan,
            publik_sign_out,
            publik_chat,
            publik_count,
            publik_count_use,
            open_link,
            save_export,
        ])
        .run(tauri::generate_context!())
        .expect("Ladlelog could not start");
}
