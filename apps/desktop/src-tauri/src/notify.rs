use std::sync::Mutex;

use serde::Deserialize;
use tauri::{AppHandle, Manager, State, WebviewWindow};

use crate::window::{self, MAIN};

/// 화면이 서버에 물어 받은 알림. `id`는 눌렀을 때 화면이 열 알림이다.
#[derive(Deserialize)]
pub struct Note {
    pub id: Option<String>,
    pub title: String,
    pub body: String,
    pub sound: bool,
}

#[derive(Default)]
pub struct Notes {
    /// 화면이 아직 준비되지 않았을 때도 잃지 않게, 누른 알림을 화면이 가져갈 때까지 둔다.
    pressed: Mutex<Option<String>>,
    /// 알림 센터에 남은 알림을 눌러도 앱이 알 수 있게 표시한 알림을 들고 있는다.
    #[cfg(windows)]
    shown: Mutex<std::collections::VecDeque<windows::UI::Notifications::ToastNotification>>,
}

/// macOS에는 누를 알림이 없다.
#[cfg_attr(not(windows), allow(dead_code))]
fn press(app: &AppHandle, id: Option<String>) {
    let linked = id.is_some();
    *app.state::<Notes>().pressed.lock().unwrap() = id;
    window::show_main(app);
    if let Some(main) = app.get_webview_window(MAIN).filter(|_| linked) {
        let _ = main.eval("dispatchEvent(new Event('mingle:notification'))");
    }
}

#[tauri::command]
pub fn push_opened(notes: State<'_, Notes>) -> Option<String> {
    notes.pressed.lock().unwrap().take()
}

#[tauri::command]
pub fn push_permission(app: AppHandle) -> &'static str {
    if system::blocked(&app) { "denied" } else { "granted" }
}

#[tauri::command]
pub fn push_show(app: AppHandle, window: WebviewWindow, note: Note) -> Result<(), String> {
    // 그룹웨어를 두 창에서 열면 둘 다 같은 알림을 받는다. 첫 창만 띄우고, 새 창은 식별자가 없는 테스트 알림만 띄운다.
    if note.id.is_some() && window.label() != MAIN && app.get_webview_window(MAIN).is_some() {
        return Ok(());
    }
    show(&app, note)
}

#[tauri::command]
pub fn push_clear(app: AppHandle) -> Result<(), String> {
    app.state::<Notes>().pressed.lock().unwrap().take();
    system::clear(&app).map_err(|error| error.to_string())
}

/// 앱이 끝나면 남은 알림을 눌러도 해당 화면으로 갈 수 없다. 갑자기 끝난 때를 위해 시작할 때도 지운다.
pub fn forget(app: &AppHandle) {
    let _ = system::clear(app);
}

pub fn show(app: &AppHandle, note: Note) -> Result<(), String> {
    system::show(app, note).map_err(|error| error.to_string())
}

#[cfg(windows)]
mod system {
    use tauri::{AppHandle, Manager};
    use windows::{
        Data::Xml::Dom::XmlDocument,
        Foundation::TypedEventHandler,
        UI::Notifications::{NotificationSetting, ToastNotification, ToastNotificationManager, ToastNotifier},
        core::{HSTRING, Result},
    };

    use super::{Note, Notes, press};

    /// 설치 프로그램이 시작 메뉴 바로가기에 적는 이름과 같아야 Windows가 알림을 표시한다.
    fn app_id(app: &AppHandle) -> HSTRING {
        HSTRING::from(&app.config().identifier)
    }

    fn notifier(app: &AppHandle) -> Result<ToastNotifier> {
        ToastNotificationManager::CreateToastNotifierWithId(&app_id(app))
    }

    /// 처음 알림을 보내기 전에는 Windows가 설정을 알려 주지 않을 수 있다. 막혔다고 답할 때만 막힌 것으로 본다.
    pub fn blocked(app: &AppHandle) -> bool {
        notifier(app).and_then(|notifier| notifier.Setting()).is_ok_and(|value| value != NotificationSetting::Enabled)
    }

    pub fn show(app: &AppHandle, note: Note) -> Result<()> {
        let content = XmlDocument::new()?;
        content.LoadXml(&HSTRING::from(super::content(&note)))?;
        let toast = ToastNotification::CreateToastNotification(&content)?;
        if let Some(id) = &note.id {
            // 같은 알림이 두 번 오면 새로 쌓지 않고 바꾼다. Windows는 64자까지 받는다.
            toast.SetTag(&HSTRING::from(id.chars().take(64).collect::<String>()))?;
        }
        let (target, id) = (app.clone(), note.id);
        toast.Activated(&TypedEventHandler::new(move |_, _| {
            press(&target, id.clone());
            Ok(())
        }))?;
        notifier(app)?.Show(&toast)?;
        let notes = app.state::<Notes>();
        let mut shown = notes.shown.lock().unwrap();
        shown.push_back(toast);
        // Windows가 앱마다 알림 센터에 남기는 개수다.
        if shown.len() > 20 {
            shown.pop_front();
        }
        Ok(())
    }

    pub fn clear(app: &AppHandle) -> Result<()> {
        app.state::<Notes>().shown.lock().unwrap().clear();
        ToastNotificationManager::History()?.ClearWithId(&app_id(app))
    }
}

/// macOS에서는 창과 화면만 확인한다. 알림은 표시하지 않는다.
#[cfg(not(windows))]
mod system {
    use tauri::{AppHandle, Result};

    use super::{Note, content};

    pub fn blocked(_: &AppHandle) -> bool {
        false
    }

    pub fn show(_: &AppHandle, note: Note) -> Result<()> {
        println!("{:?} {}", note.id, content(&note));
        Ok(())
    }

    pub fn clear(_: &AppHandle) -> Result<()> {
        Ok(())
    }
}

fn content(note: &Note) -> String {
    let silent = if note.sound { "" } else { r#"<audio silent="true"/>"# };
    format!(
        r#"<toast><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual>{silent}</toast>"#,
        escape(&note.title),
        escape(&note.body)
    )
}

/// XML이 받지 않는 제어 문자가 하나라도 있으면 Windows가 알림 전체를 거부한다.
fn escape(text: &str) -> String {
    text.chars().filter(|one| *one == '\n' || !matches!(one, '\0'..='\u{1f}' | '\u{fffe}' | '\u{ffff}')).fold(
        String::new(),
        |mut safe, one| {
            match one {
                '&' => safe.push_str("&amp;"),
                '<' => safe.push_str("&lt;"),
                '>' => safe.push_str("&gt;"),
                _ => safe.push(one),
            }
            safe
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_cannot_change_the_notification() {
        let note = Note { id: None, title: "A & B".into(), body: "</text><image/>\u{1}\n끝".into(), sound: false };
        let text = content(&note);
        assert!(text.contains("<text>A &amp; B</text><text>&lt;/text&gt;&lt;image/&gt;\n끝</text>"));
        assert!(text.contains(r#"<audio silent="true"/>"#));
    }
}
