//! Sign in with publik, usage counting and publik API, for every platform Ladlelog runs on.
//!
//! - `POST /api/v1/installs` sets up this device and returns its key (`pk_…`). The key is kept in
//!   the app's private data folder and never reaches the web view, a log or an error message.
//! - `GET /api/v1/wallet` says whether the device is signed in (`claim_state: "claimed"`).
//! - `POST /api/v1/telemetry` counts `app_opened` and `active_session`, with no diary content.
//! - `POST /api/v1/chat/completions` sends the one photo the person chose to estimate.
//!
//! Nothing is retried automatically: publik charges for a call even when the app gives up on it.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const APP_SLUG: &str = "ladlelog";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const ORIGIN: &str = "https://publikhq.com";

const INSTALLS: &str = "/api/v1/installs";
const WALLET: &str = "/api/v1/wallet";
const TELEMETRY: &str = "/api/v1/telemetry";
const CHAT: &str = "/api/v1/chat/completions";

const SHORT: Duration = Duration::from_secs(30);
const COUNT: Duration = Duration::from_secs(5);
const ESTIMATE: Duration = Duration::from_secs(120);
const MAX_BODY: usize = 4 * 1024 * 1024;

pub const UNREACHABLE: &str = "publik is not reachable. Check your connection.";

/// publik's address. A development build can be pointed at a stand-in on this computer.
fn origin() -> String {
    #[cfg(debug_assertions)]
    if let Ok(o) = std::env::var("LADLELOG_TEST_PUBLIK")
        && o.starts_with("http://127.0.0.1:")
    {
        return o;
    }
    ORIGIN.to_string()
}

/// `os` as publik names it.
pub const fn os() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "android") {
        "android"
    } else {
        "linux"
    }
}

/// A generic label: a device's own name often contains a person's name.
const fn device_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "Windows PC"
    } else if cfg!(target_os = "macos") {
        "Mac"
    } else if cfg!(target_os = "ios") {
        "iPhone or iPad"
    } else if cfg!(target_os = "android") {
        "Android device"
    } else {
        "Linux PC"
    }
}

/* ---------- HTTP ---------- */

#[derive(Clone)]
pub struct Answer {
    pub status: u16,
    pub body: String,
}

impl Answer {
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or(Value::Null)
    }

    fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

/// `None` means publik did not answer.
pub trait Http: Send + Sync {
    fn send(
        &self,
        url: &str,
        key: Option<&str>,
        body: Option<String>,
        wait: Duration,
    ) -> Option<Answer>;
}

pub struct Https(ureq::Agent);

impl Default for Https {
    fn default() -> Self {
        let config = ureq::Agent::config_builder()
            .http_status_as_error(false)
            .max_redirects(0)
            .user_agent(format!("Ladlelog/{APP_VERSION}"))
            .build();
        Self(config.into())
    }
}

impl Http for Https {
    fn send(
        &self,
        url: &str,
        key: Option<&str>,
        body: Option<String>,
        wait: Duration,
    ) -> Option<Answer> {
        let bearer = key.map(|k| format!("Bearer {k}"));
        let answer = match body {
            Some(text) => {
                let mut req = self.0.post(url).header("content-type", "application/json");
                if let Some(b) = &bearer {
                    req = req.header("authorization", b);
                }
                req.config().timeout_global(Some(wait)).build().send(text)
            }
            None => {
                let mut req = self.0.get(url);
                if let Some(b) = &bearer {
                    req = req.header("authorization", b);
                }
                req.config().timeout_global(Some(wait)).build().call()
            }
        };
        let mut answer = answer.ok()?;
        let status = answer.status().as_u16();
        let body = answer
            .body_mut()
            .with_config()
            .limit(MAX_BODY as u64)
            .read_to_string()
            .ok()?;
        Some(Answer { status, body })
    }
}

/* ---------- what is kept on the device ---------- */

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default)]
struct Install {
    install_id: String,
    key: Option<String>,
    claimed: bool,
    /// The person turned usage counting off in Settings.
    count_off: bool,
}

impl Install {
    fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let text = serde_json::to_string(self).map_err(std::io::Error::other)?;
        let part = path.with_extension("part");
        {
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            let mut file = options.open(&part)?;
            std::io::Write::write_all(&mut file, text.as_bytes())?;
            file.sync_all()?;
        }
        std::fs::rename(&part, path)
    }
}

/* ---------- what the web view sees: never the key ---------- */

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum State {
    /// Signed in.
    Claimed,
    SignIn,
    Unreachable,
    /// This build has no publik app token.
    Unconfigured,
    Error,
}

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub state: State,
    pub message: Option<String>,
    /// Signed in earlier, and publik does not answer now.
    pub offline: bool,
    /// Share of this month's plan left, 0 to 100. Never an amount of money.
    pub plan_left: Option<u8>,
    /// Share of prepaid use left, 0 to 100.
    pub prepaid_left: Option<u8>,
    pub count_use: bool,
}

#[derive(Default)]
struct Pages {
    sign_in: Option<String>,
    plan: Option<String>,
}

pub struct Publik {
    http: Box<dyn Http>,
    path: PathBuf,
    token: Option<String>,
    origin: String,
    install: Mutex<Install>,
    pages: Mutex<Pages>,
    /// One check at a time, so a double start cannot create two installs.
    checking: Mutex<()>,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// A field at the top of an answer, or inside its `wallet`.
fn field<'a>(v: &'a Value, name: &str) -> Option<&'a Value> {
    v.get(name)
        .filter(|x| !x.is_null())
        .or_else(|| v.get("wallet")?.get(name).filter(|x| !x.is_null()))
}

fn text(v: &Value, name: &str) -> Option<String> {
    field(v, name)?.as_str().map(str::to_string)
}

fn percent(v: &Value, name: &str) -> Option<u8> {
    let n = field(v, name)?.as_f64()?;
    n.is_finite().then(|| n.clamp(0.0, 100.0).floor() as u8)
}

fn message(v: &Value) -> Option<String> {
    let m = v.get("error")?.get("message")?.as_str()?.trim();
    (!m.is_empty()).then(|| m.chars().take(400).collect())
}

/// Only a page of publik's own under `/embed/` may be shown for signing in or choosing a plan.
pub fn is_publik_page(address: &str, origin: &str) -> bool {
    let (Ok(a), Ok(o)) = (tauri::Url::parse(address), tauri::Url::parse(origin)) else {
        return false;
    };
    a.origin() == o.origin()
        && a.username().is_empty()
        && a.password().is_none()
        && a.path().starts_with("/embed/")
}

/// publik moves to `/embed/done…` when the person has finished.
pub fn is_done(address: &str, origin: &str) -> bool {
    is_publik_page(address, origin)
        && tauri::Url::parse(address).is_ok_and(|u| u.path().starts_with("/embed/done"))
}

impl Publik {
    pub fn new(path: PathBuf) -> Self {
        let built_in = env!("LADLELOG_PUBLIK_APP_TOKEN");
        let token = std::env::var("PUBLIK_APP_TOKEN")
            .ok()
            .filter(|t| t.starts_with("pat_"))
            .or_else(|| (!built_in.is_empty()).then(|| built_in.to_string()));
        Self::with(Box::new(Https::default()), path, token, origin())
    }

    pub fn with(http: Box<dyn Http>, path: PathBuf, token: Option<String>, origin: String) -> Self {
        let install = Install::load(&path);
        Self {
            http,
            path,
            token,
            origin,
            install: Mutex::new(install),
            pages: Mutex::default(),
            checking: Mutex::new(()),
        }
    }

    pub fn origin(&self) -> &str {
        &self.origin
    }

    fn url(&self, endpoint: &str) -> String {
        format!("{}{endpoint}", self.origin)
    }

    fn key(&self) -> Option<String> {
        lock(&self.install).key.clone()
    }

    fn change(&self, f: impl FnOnce(&mut Install)) -> Result<(), String> {
        let mut install = lock(&self.install);
        f(&mut install);
        install
            .save(&self.path)
            .map_err(|_| "Ladlelog could not save its publik sign-in on this device.".to_string())
    }

    fn status(&self, state: State, message: Option<String>) -> Status {
        Status {
            state,
            message,
            offline: false,
            plan_left: None,
            prepaid_left: None,
            count_use: !lock(&self.install).count_off,
        }
    }

    /// publik gave no useful answer: someone who signed in before can still open their diary.
    fn unanswered(&self) -> Status {
        let claimed = lock(&self.install).claimed;
        if claimed {
            return Status {
                offline: true,
                ..self.status(State::Claimed, None)
            };
        }
        self.status(State::Unreachable, Some(UNREACHABLE.to_string()))
    }

    /// Sets this device up with publik when it has no key yet.
    fn set_up(&self) -> Result<(), Status> {
        if self.key().is_some() {
            return Ok(());
        }
        let Some(token) = &self.token else {
            let m = "This build is not connected to publik yet.";
            return Err(self.status(State::Unconfigured, Some(m.into())));
        };
        let mut id = lock(&self.install).install_id.clone();
        // A second try only for an install id publik knows already: it never repeats a key.
        for _ in 0..2 {
            if id.is_empty() {
                id = uuid::Uuid::new_v4().to_string();
            }
            let body = json!({
                "app_token": token,
                "app_slug": APP_SLUG,
                "app_version": APP_VERSION,
                "os": os(),
                "arch": std::env::consts::ARCH,
                "device_name": device_name(),
                "install_id": id,
                "disclosure_version": 1,
                "dialects": ["chat_completions"],
            });
            let url = self.url(INSTALLS);
            let Some(a) = self.http.send(&url, None, Some(body.to_string()), SHORT) else {
                return Err(self.unanswered());
            };
            let v = a.json();
            let key = v
                .get("key")
                .and_then(Value::as_str)
                .filter(|k| k.starts_with("pk_"));
            if let Some(key) = key.filter(|_| a.ok()) {
                let claimed = text(&v, "claim_state").as_deref() == Some("claimed");
                self.keep_pages(&v);
                return self
                    .change(|i| {
                        i.install_id = id;
                        i.key = Some(key.to_string());
                        i.claimed = claimed;
                    })
                    .map_err(|m| self.status(State::Error, Some(m)));
            }
            let revoked = ["/error/code", "/error/type"]
                .iter()
                .any(|p| v.pointer(p).and_then(Value::as_str) == Some("install_revoked"));
            if a.ok() || revoked {
                id.clear();
                continue;
            }
            if a.status >= 500 {
                return Err(self.unanswered());
            }
            let m = message(&v)
                .unwrap_or_else(|| format!("publik could not set up this device ({}).", a.status));
            return Err(self.status(State::Error, Some(m)));
        }
        let m = "publik could not set up this device. Try again later.";
        Err(self.status(State::Error, Some(m.into())))
    }

    fn keep_pages(&self, v: &Value) {
        let page = |name| text(v, name).filter(|u| is_publik_page(u, &self.origin));
        let mut pages = lock(&self.pages);
        if let Some(u) = page("embed_url") {
            pages.sign_in = Some(u);
        }
        if let Some(u) = page("plan_embed_url") {
            pages.plan = Some(u);
        }
    }

    /// Where this device stands with publik: at start, after signing in and from Settings.
    pub fn check(&self) -> Status {
        let _one = lock(&self.checking);
        // Twice at most: a key publik no longer accepts is replaced once.
        for _ in 0..2 {
            if let Err(s) = self.set_up() {
                return s;
            }
            let key = self.key().unwrap_or_default();
            let Some(a) = self.http.send(&self.url(WALLET), Some(&key), None, SHORT) else {
                return self.unanswered();
            };
            if a.status == 401 || a.status == 403 {
                if let Err(m) = self.forget(true) {
                    return self.status(State::Error, Some(m));
                }
                continue;
            }
            let v = a.json();
            let claimed = match text(&v, "claim_state").as_deref() {
                _ if !a.ok() => return self.unanswered(),
                Some("claimed") => true,
                Some(_) => false,
                None => return self.unanswered(),
            };
            self.keep_pages(&v);
            let was = lock(&self.install).claimed;
            if was != claimed
                && let Err(m) = self.change(|i| i.claimed = claimed)
            {
                return self.status(State::Error, Some(m));
            }
            if !claimed {
                return self.status(State::SignIn, None);
            }
            return Status {
                plan_left: percent(&v, "remaining_percent"),
                prepaid_left: percent(&v, "prepaid_remaining_percent"),
                ..self.status(State::Claimed, None)
            };
        }
        let m = "publik did not accept this device. Try again later.";
        self.status(State::Error, Some(m.into()))
    }

    /// What this device last heard from publik, with no network call: lets a signed-in person
    /// open the diary at once while the app checks with publik in the background.
    pub fn known_signed_in(&self) -> bool {
        let install = lock(&self.install);
        install.claimed && install.key.is_some()
    }

    pub fn sign_in_page(&self) -> Option<String> {
        lock(&self.pages).sign_in.clone()
    }

    /// A fresh plan page: its address works for 30 minutes only. Phones show no plan or price.
    pub fn plan_page(&self) -> Option<String> {
        if cfg!(any(target_os = "android", target_os = "ios")) {
            return None;
        }
        lock(&self.pages).plan = None;
        self.check();
        lock(&self.pages).plan.clone()
    }

    fn forget(&self, new_install: bool) -> Result<(), String> {
        *lock(&self.pages) = Pages::default();
        self.change(|i| {
            i.key = None;
            i.claimed = false;
            if new_install {
                i.install_id.clear();
            }
        })
    }

    /// Forgets this device's key. Local only: publik documents no endpoint for it.
    pub fn sign_out(&self) -> Result<(), String> {
        self.forget(false)
    }

    /// One estimate. The answer goes back as publik gave it, without the key.
    pub fn chat(&self, body: String) -> Result<Answer, String> {
        if body.len() > MAX_BODY {
            return Err("That photo is too large to send.".into());
        }
        let install = lock(&self.install).clone();
        let Some(key) = install.key.filter(|_| install.claimed) else {
            return Ok(Answer {
                status: 401,
                body: r#"{"error":{"code":"sign_in"}}"#.into(),
            });
        };
        self.http
            .send(&self.url(CHAT), Some(&key), Some(body), ESTIMATE)
            .ok_or_else(|| UNREACHABLE.to_string())
    }

    pub fn set_count_use(&self, on: bool) -> Result<(), String> {
        self.change(|i| i.count_off = !on)
    }

    /// Counts one use: `app_opened` after the sign-in, then `active_session` every 30 minutes.
    pub fn count(&self, first: bool) {
        let install = lock(&self.install).clone();
        let do_not_track =
            std::env::var("DO_NOT_TRACK").is_ok_and(|v| !matches!(v.trim(), "" | "0" | "false"));
        if install.count_off || !install.claimed || do_not_track {
            return;
        }
        let Some(key) = install.key else { return };
        let body = json!({
            "v": 1,
            "app": APP_SLUG,
            "install_id": install.install_id,
            "event": if first { "app_opened" } else { "active_session" },
            "app_version": APP_VERSION,
            "os": os(),
        });
        let _ = self.http.send(
            &self.url(TELEMETRY),
            Some(&key),
            Some(body.to_string()),
            COUNT,
        );
    }

    /// One line for `PUBLIK_SELF_TEST=1`.
    pub fn self_test(&self) -> String {
        let s = self.check();
        match s.state {
            State::Claimed | State::SignIn if !s.offline => {
                format!("publik self-test: ok {APP_SLUG} {APP_VERSION}")
            }
            _ => format!(
                "publik self-test: failed: {}",
                s.message.as_deref().unwrap_or(UNREACHABLE)
            ),
        }
    }
}

#[cfg(test)]
#[path = "publik_tests.rs"]
mod tests;
