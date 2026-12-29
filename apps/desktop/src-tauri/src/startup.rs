/// Windows를 켤 때 앱도 함께 실행할지. 작업 관리자의 시작 앱에서 끈 것도 꺼짐으로 본다.
#[tauri::command]
pub fn auto_start() -> bool {
    system::enabled()
}

#[tauri::command]
pub fn set_auto_start(on: bool) -> Result<(), String> {
    system::set(on)
}

#[cfg(windows)]
mod system {
    use windows_registry::CURRENT_USER;

    const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
    const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    /// 앱을 제거할 때 설치 프로그램이 제품 이름으로 된 값을 지운다.
    const NAME: &str = "밍글";

    pub fn enabled() -> bool {
        let listed = CURRENT_USER.open(RUN).and_then(|key| key.get_string(NAME)).is_ok();
        // 작업 관리자에서 끄면 첫 바이트가 홀수가 된다.
        let refused = CURRENT_USER
            .open(APPROVED)
            .and_then(|key| key.get_value(NAME))
            .is_ok_and(|value| value.first().is_some_and(|state| state % 2 == 1));
        listed && !refused
    }

    pub fn set(on: bool) -> Result<(), String> {
        if on == enabled() {
            return Ok(());
        }
        let text = |error: &dyn std::fmt::Display| error.to_string();
        let run = CURRENT_USER.create(RUN).map_err(|error| text(&error))?;
        if !on {
            return run.remove_value(NAME).map_err(|error| text(&error));
        }
        if let Ok(key) = CURRENT_USER.options().write().open(APPROVED) {
            let _ = key.remove_value(NAME);
        }
        let program = std::env::current_exe().map_err(|error| text(&error))?;
        run.set_string(NAME, format!("\"{}\"", program.display())).map_err(|error| text(&error))
    }
}

#[cfg(not(windows))]
mod system {
    pub fn enabled() -> bool {
        false
    }

    pub fn set(_: bool) -> Result<(), String> {
        Err("Windows only".into())
    }
}
