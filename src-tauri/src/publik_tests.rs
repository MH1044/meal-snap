use std::sync::Arc;

use super::*;

type Call = (String, Option<String>, Option<String>);

/// Answers requests in order and remembers them. An empty queue means publik does not answer.
#[derive(Clone, Default)]
struct Fake {
    answers: Arc<Mutex<Vec<(u16, Value)>>>,
    calls: Arc<Mutex<Vec<Call>>>,
}

impl Fake {
    fn new(answers: &[(u16, Value)]) -> Self {
        let f = Self::default();
        f.answer(answers);
        f
    }
    fn answer(&self, answers: &[(u16, Value)]) {
        *lock(&self.answers) = answers.to_vec();
    }
    fn calls(&self) -> Vec<Call> {
        lock(&self.calls).clone()
    }
    fn paths(&self) -> Vec<String> {
        self.calls()
            .into_iter()
            .map(|c| c.0.replace(ORIGIN, ""))
            .collect()
    }
}

impl Http for Fake {
    fn send(
        &self,
        url: &str,
        key: Option<&str>,
        body: Option<String>,
        _: Duration,
    ) -> Option<Answer> {
        lock(&self.calls).push((url.into(), key.map(Into::into), body));
        let mut answers = lock(&self.answers);
        if answers.is_empty() {
            return None;
        }
        let (status, body) = answers.remove(0);
        Some(Answer {
            status,
            body: body.to_string(),
        })
    }
}

const EMBED: &str = "https://publikhq.com/embed/claim/abc";
const PLAN: &str = "https://publikhq.com/embed/plan/xyz";

fn installed() -> (u16, Value) {
    (
        201,
        json!({"key": "pk_live_secret", "claim_state": "anonymous", "embed_url": EMBED}),
    )
}
fn anonymous() -> (u16, Value) {
    (200, json!({"claim_state": "anonymous", "embed_url": EMBED}))
}
fn claimed() -> (u16, Value) {
    (
        200,
        json!({"claim_state": "claimed", "remaining_percent": 82.7, "prepaid_remaining_percent": null, "plan_embed_url": PLAN}),
    )
}

struct Setup {
    dir: tempfile::TempDir,
    fake: Fake,
}

impl Setup {
    fn new(answers: &[(u16, Value)]) -> Self {
        Self {
            dir: tempfile::tempdir().unwrap(),
            fake: Fake::new(answers),
        }
    }
    fn path(&self) -> PathBuf {
        self.dir.path().join("data/publik.json")
    }
    fn open(&self) -> Publik {
        self.open_with(Some("pat_test"))
    }
    fn open_with(&self, token: Option<&str>) -> Publik {
        Publik::with(
            Box::new(self.fake.clone()),
            self.path(),
            token.map(Into::into),
            ORIGIN.into(),
        )
    }
}

#[test]
fn a_new_device_is_set_up_and_asked_to_sign_in() {
    let s = Setup::new(&[installed(), anonymous()]);
    let p = s.open();
    assert_eq!(p.check().state, State::SignIn);
    assert_eq!(p.sign_in_page().as_deref(), Some(EMBED));
    assert_eq!(s.fake.paths(), [INSTALLS, WALLET]);
    let calls = s.fake.calls();
    assert_eq!(calls[0].1, None);
    assert_eq!(calls[1].1.as_deref(), Some("pk_live_secret"));
    let body: Value = serde_json::from_str(calls[0].2.as_ref().unwrap()).unwrap();
    assert_eq!(body["app_slug"], "ladlelog");
    assert_eq!(body["app_token"], "pat_test");
    assert_eq!(body["device_name"], device_name());
}

#[test]
fn signing_in_opens_the_diary_and_is_remembered() {
    let s = Setup::new(&[installed(), anonymous()]);
    let p = s.open();
    p.check();
    s.fake.answer(&[claimed()]);
    let status = p.check();
    assert_eq!(status.state, State::Claimed);
    assert_eq!(status.plan_left, Some(82));
    assert_eq!(status.prepaid_left, None);

    // A restart uses the same key and sets up nothing new.
    s.fake.answer(&[claimed()]);
    assert_eq!(s.open().check().state, State::Claimed);
    assert_eq!(s.fake.paths(), [INSTALLS, WALLET, WALLET, WALLET]);
}

#[test]
fn without_a_connection_only_someone_who_signed_in_before_gets_in() {
    let s = Setup::new(&[]);
    let status = s.open().check();
    assert_eq!(status.state, State::Unreachable);
    assert_eq!(status.message.as_deref(), Some(UNREACHABLE));

    s.fake.answer(&[installed(), claimed()]);
    s.open().check();
    let status = s.open().check();
    assert_eq!((status.state, status.offline), (State::Claimed, true));

    s.fake.answer(&[(503, json!({}))]);
    assert!(s.open().check().offline);
}

#[test]
fn a_build_without_a_token_asks_publik_nothing() {
    let s = Setup::new(&[]);
    assert_eq!(s.open_with(None).check().state, State::Unconfigured);
    assert!(s.fake.calls().is_empty());
}

#[test]
fn a_replayed_install_and_a_refused_key_each_start_afresh_once() {
    let s = Setup::new(&[
        (200, json!({"key": null})),
        installed(),
        (401, json!({})),
        installed(),
        anonymous(),
    ]);
    assert_eq!(s.open().check().state, State::SignIn);
    let ids: Vec<String> = s
        .fake
        .calls()
        .iter()
        .filter(|c| c.0.ends_with(INSTALLS))
        .map(|c| {
            serde_json::from_str::<Value>(c.2.as_ref().unwrap()).unwrap()["install_id"].to_string()
        })
        .collect();
    assert_eq!(ids.len(), 3);
    assert!(ids[0] != ids[1] && ids[1] != ids[2]);

    let s = Setup::new(&[
        installed(),
        (401, json!({})),
        installed(),
        (401, json!({})),
        installed(),
    ]);
    assert_eq!(s.open().check().state, State::Error);
    assert_eq!(s.fake.calls().len(), 4);
}

#[test]
fn publiks_own_message_is_shown_when_it_refuses() {
    let s = Setup::new(&[(429, json!({"error": {"message": "Busy. Try in an hour."}}))]);
    let status = s.open().check();
    assert_eq!(status.state, State::Error);
    assert_eq!(status.message.as_deref(), Some("Busy. Try in an hour."));
}

#[test]
fn only_publiks_own_pages_are_shown() {
    for bad in [
        "http://publikhq.com/embed/claim/a",
        "https://evil.example/embed/claim/a",
        "https://publikhq.com.evil.example/embed/a",
        "https://publikhq.com@evil.example/embed/a",
        "https://a@publikhq.com/embed/a",
        "https://publikhq.com/pricing",
        "javascript:alert(1)",
        "",
    ] {
        assert!(!is_publik_page(bad, ORIGIN), "{bad}");
    }
    assert!(is_publik_page(EMBED, ORIGIN));
    assert!(!is_done(EMBED, ORIGIN));
    assert!(is_done("https://publikhq.com/embed/done?x=1", ORIGIN));
    assert!(!is_done("https://evil.example/embed/done", ORIGIN));

    let odd = json!({"key": "pk_a", "embed_url": "https://evil.example/embed/claim/a"});
    let s = Setup::new(&[(201, odd), (200, json!({"claim_state": "anonymous"}))]);
    let p = s.open();
    p.check();
    assert_eq!(p.sign_in_page(), None);
}

#[test]
fn an_estimate_needs_a_sign_in_and_is_sent_once() {
    let s = Setup::new(&[installed(), anonymous()]);
    let p = s.open();
    p.check();
    assert_eq!(p.chat("{}".into()).unwrap().status, 401);
    assert_eq!(s.fake.calls().len(), 2);

    s.fake.answer(&[claimed(), (200, json!({"choices": []}))]);
    p.check();
    assert_eq!(p.chat("{\"a\":1}".into()).unwrap().status, 200);
    let last = s.fake.calls().pop().unwrap();
    assert_eq!(last.0, format!("{ORIGIN}{CHAT}"));
    assert_eq!(last.1.as_deref(), Some("pk_live_secret"));

    // No answer: the person is told, and nothing is sent again.
    let before = s.fake.calls().len();
    assert_eq!(p.chat("{}".into()).err().as_deref(), Some(UNREACHABLE));
    assert_eq!(s.fake.calls().len(), before + 1);
    assert!(p.chat("x".repeat(MAX_BODY + 1)).is_err());
    assert_eq!(s.fake.calls().len(), before + 1);
}

#[test]
fn signing_out_forgets_the_key_even_offline_and_keeps_the_choice_not_to_count() {
    let s = Setup::new(&[installed(), claimed()]);
    let p = s.open();
    p.check();
    p.set_count_use(false).unwrap();
    let before = s.fake.calls().len();
    p.sign_out().unwrap();
    // Only documented publik endpoints are called: signing out is local.
    assert_eq!(s.fake.calls().len(), before);
    let kept = std::fs::read_to_string(s.path()).unwrap();
    assert!(!kept.contains("pk_"));
    assert_eq!(p.chat("{}".into()).unwrap().status, 401);
    assert!(!s.open().check().count_use);
}

#[test]
fn use_is_counted_only_when_signed_in_and_allowed() {
    let s = Setup::new(&[installed(), anonymous()]);
    let p = s.open();
    p.check();
    p.count(true);
    assert_eq!(s.fake.calls().len(), 2);

    s.fake.answer(&[claimed()]);
    p.check();
    p.count(true);
    p.count(false);
    let events: Vec<Value> = s.fake.calls()[3..]
        .iter()
        .map(|c| serde_json::from_str(c.2.as_ref().unwrap()).unwrap())
        .collect();
    if std::env::var_os("DO_NOT_TRACK").is_none() {
        assert_eq!(events[0]["event"], "app_opened");
        assert_eq!(events[1]["event"], "active_session");
        assert_eq!(events[0].as_object().unwrap().len(), 6);
    }
    let before = s.fake.calls().len();
    p.set_count_use(false).unwrap();
    p.count(false);
    assert_eq!(s.fake.calls().len(), before);
}

#[test]
fn the_web_view_never_sees_the_key() {
    let s = Setup::new(&[installed(), claimed()]);
    let shown = serde_json::to_string(&s.open().check()).unwrap();
    assert!(!shown.contains("pk_"), "{shown}");
}

#[test]
fn a_plan_page_is_always_a_fresh_one() {
    let s = Setup::new(&[installed(), claimed()]);
    let p = s.open();
    p.check();
    s.fake.answer(&[claimed()]);
    assert_eq!(p.plan_page().as_deref(), Some(PLAN));
    assert_eq!(p.plan_page(), None); // publik does not answer: no old address is used
}

#[test]
fn the_self_test_prints_one_line() {
    let s = Setup::new(&[installed(), anonymous()]);
    let p = s.open();
    assert_eq!(
        p.self_test(),
        format!("publik self-test: ok ladlelog {APP_VERSION}")
    );
    assert_eq!(
        p.self_test(),
        format!("publik self-test: failed: {UNREACHABLE}")
    );
}

#[test]
fn a_signed_in_device_is_known_without_asking_publik_again() {
    let s = Setup::new(&[installed(), claimed()]);
    let p = s.open();
    assert!(!p.known_signed_in());
    p.check();
    assert!(p.known_signed_in());
    // A fresh start reads it from the device, with no network call.
    let again = s.open();
    let before = s.fake.calls().len();
    assert!(again.known_signed_in());
    assert_eq!(s.fake.calls().len(), before);
    again.sign_out().unwrap();
    assert!(!again.known_signed_in());
}
