use std::sync::Mutex;

use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{background, window::MAIN};

/// 확인해 둔 새 버전. 설치가 실패해도 남겨 두어 다시 시도할 수 있다.
#[derive(Default)]
pub struct Ready(Mutex<Option<Update>>);

#[tauri::command]
pub async fn check_update(app: AppHandle, ready: State<'_, Ready>) -> Result<bool, String> {
    let found = app.updater().map_err(text)?.check().await.map_err(text)?;
    let available = found.is_some();
    *ready.0.lock().unwrap() = found;
    Ok(available)
}

/// 서명을 확인한 설치 파일만 실행한다. Windows에서는 설치가 시작되면 앱이 끝나고 설치 뒤 다시 열린다.
/// 내려받기·서명 확인·설치 시작이 실패하면 지금 앱을 그대로 쓴다.
/// 첫 창에 저장하지 않은 내용이 있는지는 화면이 먼저 묻는다. 관리자 시스템 같은 다른 창에 있으면 설치하지 않고 그 창이 묻는다.
#[tauri::command]
pub async fn install_update(app: AppHandle, ready: State<'_, Ready>) -> Result<(), String> {
    if app.webview_windows().iter().any(|(label, page)| label != MAIN && background::holds(page, false)) {
        return Err("unsaved".into());
    }
    let update = ready.0.lock().unwrap().clone().ok_or("no update")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(text)
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}
