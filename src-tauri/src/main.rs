#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `PUBLIK_SELF_TEST=1` prints one line and exits before any window opens.
    if std::env::var_os("PUBLIK_SELF_TEST").is_some_and(|v| !v.is_empty() && v != "0") {
        println!("{}", ladlelog_lib::self_test());
        return;
    }
    ladlelog_lib::run();
}
