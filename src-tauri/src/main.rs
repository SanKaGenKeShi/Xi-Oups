// 防止 release 版 Windows 弹出额外控制台窗口，不可删除。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::panic;
use std::path::{Path, PathBuf};

const PANIC_LOG_FILE_NAME: &str = "panic.log";

fn app_data_directory() -> PathBuf {
    std::env::var("XIOPUS_DATA_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir().join("xiopus-logs"))
}

fn append_panic_entry(log_directory: &Path, entry: &str) {
    if fs::create_dir_all(log_directory).is_err() {
        return;
    }
    if let Ok(mut log_file) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_directory.join(PANIC_LOG_FILE_NAME))
    {
        let _ = log_file.write_all(entry.as_bytes());
        let _ = log_file.flush();
    }
}

fn format_panic_entry(panic_info: &panic::PanicHookInfo<'_>) -> String {
    let message = panic_info
        .payload()
        .downcast_ref::<&str>()
        .map(|text| (*text).to_string())
        .or_else(|| panic_info.payload().downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic payload".to_string());
    let location = panic_info
        .location()
        .map(|site| format!("{}:{}:{}", site.file(), site.line(), site.column()))
        .unwrap_or_else(|| "unknown location".to_string());
    // release 配置 panic="abort"，进程在 hook 返回后直接终止，没有 tracing 排空的机会。
    format!(
        "{} panic at {location}: {}\n",
        chrono::Utc::now().to_rfc3339(),
        xiopus_lib::redact_panic_text(&message)
    )
}

fn install_panic_hook() {
    let log_directory = app_data_directory();
    let previous_hook = panic::take_hook();
    panic::set_hook(Box::new(move |panic_info| {
        let entry = format_panic_entry(panic_info);
        append_panic_entry(&log_directory, &entry);
        eprint!("{entry}");
        previous_hook(panic_info);
    }));
}

fn main() {
    install_panic_hook();
    xiopus_lib::run()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn panic_entry_redacts_secrets() {
        let text = "request failed with Authorization: Bearer sk-secretvalue123456";
        let redacted = xiopus_lib::redact_panic_text(text);
        assert!(!redacted.contains("sk-secretvalue123456"));
        assert!(redacted.contains("[REDACTED]"));
    }

    #[test]
    fn append_panic_entry_writes_to_data_directory() {
        let directory = std::env::temp_dir().join(format!(
            "xiopus-panic-test-{}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        let entry = "2027-01-01T00:00:00Z panic at src/main.rs:1:1: boom\n";
        append_panic_entry(&directory, entry);
        append_panic_entry(&directory, entry);
        let content = fs::read_to_string(directory.join(PANIC_LOG_FILE_NAME)).unwrap();
        assert_eq!(content.matches("panic at src/main.rs:1:1: boom").count(), 2);
        fs::remove_dir_all(directory).unwrap();
    }
}
