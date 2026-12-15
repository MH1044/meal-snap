//! Tauri's set-up, plus the publik app token. The token is public by design (it can only set up
//! capped keys for this app), so it is committed as `publik-app-token.txt`; `PUBLIK_APP_TOKEN`
//! in the build environment overrides it. An empty file builds an app that cannot sign in.

fn main() {
    println!("cargo:rerun-if-changed=publik-app-token.txt");
    println!("cargo:rerun-if-env-changed=PUBLIK_APP_TOKEN");
    let token = std::env::var("PUBLIK_APP_TOKEN")
        .ok()
        .filter(|t| !t.trim().is_empty())
        .or_else(|| std::fs::read_to_string("publik-app-token.txt").ok())
        .map(|t| t.trim().to_string())
        .filter(|t| t.starts_with("pat_") && !t.contains(char::is_whitespace))
        .unwrap_or_default();
    println!("cargo:rustc-env=LADLELOG_PUBLIK_APP_TOKEN={token}");
    tauri_build::build()
}
