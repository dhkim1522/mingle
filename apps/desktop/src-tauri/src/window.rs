use std::sync::atomic::{AtomicUsize, Ordering};

use tauri::{
    AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry,
    ipc::CapabilityBuilder,
    webview::{NewWindowResponse, PageLoadEvent},
};

pub const MAIN: &str = "main";
const VERSION: &str = env!("CARGO_PKG_VERSION");

type Builder<'a> = WebviewWindowBuilder<'a, Wry, AppHandle>;

/// 서버 주소의 원본은 Windows·모바일 앱이 함께 쓰는 연결 화면이다. 로컬 확인용 빌드만 MINGLE_SERVER로 바꾼다.
fn server() -> &'static str {
    option_env!("MINGLE_SERVER").unwrap_or_else(|| {
        let page = include_str!("../../../../packages/assets/app/index.html");
        page.split("data-server=\"").nth(1).and_then(|rest| rest.split('"').next()).expect("data-server")
    })
}

/// 서버 화면에만 명령을 허용한다. 알림 설정은 관리자 시스템 같은 새 창에서도 바꾸고, 업데이트와 누른 알림 열기는 첫 창만 맡는다.
/// 파일·셸 같은 다른 기기 기능은 열지 않는다.
pub fn allow_commands(app: &AppHandle) -> tauri::Result<()> {
    let allow = |name: &str| CapabilityBuilder::new(name).local(false).remote(format!("{}/*", server())).window(MAIN);
    app.add_capability(
        allow("main")
            .permission("allow-check-update")
            .permission("allow-install-update")
            .permission("allow-push-opened"),
    )?;
    app.add_capability(
        allow("push-settings")
            .window("window-*")
            .permission("allow-push-permission")
            .permission("allow-push-show")
            .permission("allow-push-clear")
            .permission("allow-keep-running")
            .permission("allow-leave")
            .permission("allow-auto-start")
            .permission("allow-set-auto-start"),
    )
}

pub fn show_main(app: &AppHandle) {
    let app = app.clone();
    // Windows에서 창을 만드는 동안 메시지 처리가 막히지 않게 따로 실행한다.
    std::thread::spawn(move || {
        if let Some(window) = app.get_webview_window(MAIN) {
            show(&window);
        } else {
            // 관리 창만 남기고 첫 창을 닫은 뒤 앱을 다시 실행한 경우다.
            let _ = open_main(&app);
        }
    });
}

pub fn show(window: &WebviewWindow) {
    let _ = window.as_ref().show();
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// 알림은 첫 창의 화면이 받는다. 첫 창 없이 관리 창에서 알림을 켰으면 숨긴 채로 만든다.
pub fn keep_main(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if app.get_webview_window(MAIN).is_none() && main_window(&app).visible(false).build().is_ok() {
            hide_main(&app);
        }
    });
}

/// 화면도 함께 숨겨야 웹이 보고 있지 않다고 알고, 열어 둔 대화를 읽음으로 바꾸지 않는다.
pub fn hide_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.hide();
        let _ = window.as_ref().hide();
    }
}

pub fn open_main(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    main_window(app).build()
}

fn main_window(app: &AppHandle) -> Builder<'_> {
    // 연결 화면이 서버에 닿는지 확인한 뒤 서버 화면으로 넘어간다.
    let start = WebviewUrl::App(format!("index.html#{}", server()).into());
    prepare(app, WebviewWindowBuilder::new(app, MAIN, start))
}

fn prepare<'a>(app: &AppHandle, builder: Builder<'a>) -> Builder<'a> {
    let builder = builder
        .title("밍글")
        .inner_size(1280.0, 800.0)
        .min_inner_size(390.0, 560.0)
        .prevent_overflow()
        .user_agent(&user_agent())
        // 웹 화면의 파일 끌어놓기가 그대로 동작하게 한다.
        .disable_drag_drop_handler()
        .zoom_hotkeys_enabled(true)
        .on_navigation(|url| inside(url) || open_outside(url))
        .on_new_window({
            let app = app.clone();
            move |url, features| {
                if !inside(&url) {
                    open_outside(&url);
                    return NewWindowResponse::Deny;
                }
                static COUNT: AtomicUsize = AtomicUsize::new(1);
                let label = format!("window-{}", COUNT.fetch_add(1, Ordering::Relaxed));
                let blank = WebviewUrl::External(Url::parse("about:blank").unwrap());
                match prepare(&app, WebviewWindowBuilder::new(&app, label, blank)).window_features(features).build() {
                    Ok(window) => NewWindowResponse::Create { window },
                    Err(_) => NewWindowResponse::Deny,
                }
            }
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                recover(window, page.url());
            }
        });
    // Windows는 처리기를 달지 않아야 다운로드 폴더 저장, 겹치지 않는 이름, 내려받기 표시가 모두 기본으로 동작한다.
    #[cfg(not(windows))]
    let builder = builder.on_download(|_, _| true);
    builder
}

/// 쓰는 중에 새로고침이 실패하거나 서버가 오류로 답하면 그 화면 대신 연결 화면을 보여 주고, 연결되면 보던 화면으로 돌아간다.
fn recover(window: WebviewWindow, failed: &Url) {
    let target = window.clone();
    let connect = return_url(failed);
    let broken =
        "location.protocol === 'chrome-error:' || performance.getEntriesByType('navigation')[0]?.responseStatus >= 400";
    let _ = window.eval_with_callback(broken, move |result| {
        if result == "true" {
            let _ = target.navigate(connect.clone());
        }
    });
}

fn start_url() -> Url {
    let origin = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
    Url::parse(&format!("{origin}/index.html#{}", server())).unwrap()
}

/// 연결 화면에 돌아갈 주소를 넘긴다. 우리 서버의 주소가 아니면 넘기지 않아 첫 화면으로 간다.
fn return_url(failed: &Url) -> Url {
    let mut url = start_url();
    if on_server(failed) {
        url.set_fragment(Some(failed.as_str()));
    }
    url
}

fn on_server(url: &Url) -> bool {
    Url::parse(server()).is_ok_and(|server| server.origin() == url.origin())
}

/// 앱 창 안에서 열 주소: 연결 화면, 서버 화면, 서버 화면이 만든 임시 파일.
fn inside(url: &Url) -> bool {
    let start = start_url();
    match url.scheme() {
        "about" | "blob" | "data" => true,
        scheme if scheme == start.scheme() && url.host() == start.host() => true,
        _ => on_server(url),
    }
}

/// 다른 주소는 기본 브라우저·메일·전화 앱으로 연다. 그 밖의 형식은 열지 않는다. 앱 창은 이동하지 않으므로 늘 false다.
fn open_outside(url: &Url) -> bool {
    if matches!(url.scheme(), "http" | "https" | "mailto" | "tel") {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
    false
}

/// 서버가 앱을 알아보는 표시(MingleApp/버전)를 실제 웹 엔진 표기 뒤에 붙인다.
fn user_agent() -> String {
    let engine = tauri::webview_version().unwrap_or_default();
    let major = engine.split('.').next().unwrap_or_default();
    if cfg!(windows) {
        format!(
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36 Edg/{major}.0.0.0 MingleApp/{VERSION} (windows)"
        )
    } else {
        format!(
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) MingleApp/{VERSION} (macos)"
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(value: &str) -> Url {
        Url::parse(value).unwrap()
    }

    #[test]
    fn only_server_pages_stay_in_the_app() {
        assert!(server().starts_with("http"));
        assert!(inside(&start_url()));
        assert!(inside(&url(&format!("{}/admin", server()))));
        for outside in ["https://example.com/", "mailto:a@example.com", "file:///etc/hosts", "ms-settings:about"] {
            assert!(!inside(&url(outside)), "{outside}");
        }
        assert!(!inside(&url(&format!("{}.example.com/", server()))));
    }

    #[test]
    fn reconnecting_returns_only_to_server_pages() {
        let admin = format!("{}/admin?tab=1#top", server());
        assert_eq!(return_url(&url(&admin)).fragment(), Some(admin.as_str()));
        for outside in ["https://example.com/admin", "chrome-error://chromewebdata/", "about:blank"] {
            assert_eq!(return_url(&url(outside)), start_url(), "{outside}");
        }
        assert_eq!(return_url(&url(&format!("{}.example.com/admin", server()))), start_url());
    }

    #[test]
    fn server_recognizes_the_app() {
        assert!(user_agent().contains(&format!(" MingleApp/{VERSION} (")));
    }
}
