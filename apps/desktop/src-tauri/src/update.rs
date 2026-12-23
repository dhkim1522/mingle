use std::sync::Mutex;

use tauri::{AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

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
#[tauri::command]
pub async fn install_update(ready: State<'_, Ready>) -> Result<(), String> {
    let update = ready.0.lock().unwrap().clone().ok_or("no update")?;
    update.download_and_install(|_, _| {}, || {}).await.map_err(text)
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}
