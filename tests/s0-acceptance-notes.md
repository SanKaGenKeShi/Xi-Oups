# S0 真机验收记录

本文件记录 S0 在本机的实测状态。只把本机实际执行并有输出的结果记为「已本机实测」；环境版本探测不替代真机输入、打包或跨进程联调结论。详细操作步骤与通过标准见 `tests/s0-checklist.md`，E2E 用例见 `tests/e2e/`。

记录时间：2026-12-31，工作目录 `E:/Project/XiOpus`。

---

## 1. 已本机实测通过

### 1.1 工具链与运行环境

| 项目 | 执行命令 | 实测结果 |
|---|---|---|
| Node.js / npm | `node -v && npm -v` | `v24.18.0` / `11.16.0` |
| Cargo / Rust 工具链 | `cargo -V`、`npx tauri info` | `cargo 1.101.0 (6b5fa4792 2026-12-16)`；`rustc 1.101.0`；`rustup 1.29.4`；`stable-x86_64-pc-windows-msvc` |
| WebView2 Runtime | `npx tauri info` | `159.0.4402.78`；安装目录 `C:\Program Files (x86)\Microsoft\EdgeWebView\Application` 另见 `159.0.4402.72` |
| 构建工具 | `npx tauri info` | MSVC：Visual Studio 生成工具 2022；Tauri 2.13.1 / tauri-build 2.8.1 / @tauri-apps/cli 2.13.1 |

### 1.2 构建、测试与静态门禁

| 项目 | 执行命令 | 实测结果 |
|---|---|---|
| Rust 单元测试 | `cargo test -j 2 --manifest-path src-tauri/Cargo.toml` | 56 passed / 0 failed（此前的阶段实测计数；当前工作树若存在并行改动的编译错误，以复跑结果为准） |
| 前端构建与类型检查 | `npm run build`（`tsc && vite build`） | 通过，零类型错误；Vite 产出 `dist/` |
| 前端单元测试 | `npx vitest run` | 阶段实测 53 文件 248/248；补齐 `tests/coverage/` 后当前复跑 54 文件 253/253 全绿 |
| 边界守卫 | `npm run check:boundary` | 通过，UTF-8、注释时间性表述、src/core、src/features、src-tauri/src、暂存区、命名规范与禁用依赖均无违规 |
| CLI doctor | `npm run cli -- doctor` | 必需目录 8/8、必需文件 16/16 齐备，通过 |
| CLI s0 环境探测 | `npm run cli -- s0` | 打印清单路径与 Node/npm/Cargo/WebView2/Docs 探测结果，通过 |

### 1.3 中文检索与偏移换算

- **bundled SQLite FTS5 编译选项**：`tests::bundled_sqlite_has_fts5` 通过；`tests::trigram_two_char_chinese_returns_zero` 通过，作为 trigram 不可作中文主检索的反证。
- **CJK unigram+bigram tokenizer 2 字中文命中**：`fts::tests::two_char_chinese_name_matches`、`fts::tests::two_char_word_matches_and_unrelated_word_does_not`、`fts::tests::phrase_order_is_respected` 均通过（含「沈砚」「茶杯」命中与无关词不命中）。
- **UTF-8 → UTF-16 偏移换算**：Rust 侧 `fts::tests::utf8_byte_offsets_convert_to_utf16`、`files::tests::utf16_offset_and_bigram_ranges_handle_emoji_and_chinese` 通过；纯 TS 侧 `tests/utf16-offset.test.ts` 6/6 通过，覆盖 emoji 与「𠮷」代理对。
- **中文路径读写**：`files::tests::chinese_path_atomic_read_write_and_no_temporary_file_left` 通过。

### 1.4 E2E 脚手架与当前 DOM 对齐

`wdio.conf.ts` 与 `tests/e2e/s0-environment.e2e.ts`、`tests/e2e/chinese-ime-acceptance.e2e.ts` 已存在；`src-tauri/target/debug/xiopus.exe` 已产出。`src/App.tsx` 当前挂载 `AppShell`（`.app-shell__brand`、`.app-shell`、`.xi-character-panel`、`.cm-content`），并在外层状态条提供 `[data-testid="backend-probe"]`，显示「后端已连接」与「FTS5 可用」文案。上述选择器已与 `tests/e2e/s0-environment.e2e.ts` 对齐，但真机 WebDriver 冒烟结论见 §2。

---

## 2. 尚未真机验证 / 待复跑

| 项目 | 当前状态与原因 |
|---|---|
| WebView2 中文 IME 6 组矩阵（IME-1 至 IME-6） | **尚未真机验证**。微软拼音与微信输入法的候选框、系统 TSF 组字与多窗口切换无法由 WebDriver 精确驱动；`tests/e2e/chinese-ime-acceptance.e2e.ts` 的 6 组用例均为 `it.skip`，须人工在 Windows + WebView2 真机确认 |
| 真实打包 NSIS 与签名 | **尚未真机验证**。未执行 `npx tauri build --no-binary-patching`，未核验 NSIS 安装包产出与 Authenticode 签名状态；`src-tauri/target/debug/xiopus.exe` 已存在，但仅为 debug 二进制 |
| WebdriverIO embedded provider 连真二进制 | **尚未真机验证**。虽有 `wdio.conf.ts` 与 debug 二进制，但本阶段未取得 4 条冒烟的稳定通过结论；此前尝试出现 WebView2 WebDriver 会话状态错误，须按真实运行结果复核，不得记为通过 |
| 真实 Tauri 窗口中的界面 FTS5 联动 | **尚未真机验证**。Rust 侧 tokenizer 与编译选项已单测通过，且 `[data-testid="backend-probe"]` 文案已对齐，但界面实测须在真实应用窗口确认 |
| macOS 验收（WKWebView 中文 IME、打印 PDF、Keychain、打包公证） | **尚未真机验证**。当前开发机为 Windows，无 Mac 真机结论 |

---

## 3. 诚实性声明

- 已本机实测的仅有 §1 所列命令输出与测试结果；Vitest 阶段计数 53 文件 248/248，当前补齐 `tests/coverage/` 后复跑 54 文件 253/253 全绿。
- 中文 IME 结论只到「`@codemirror/view` 6.44.5 已安装、WebView2 Runtime 159.0.4402.78 存在、6 组真机矩阵以 `it.skip` 留待人工确认」；**不宣称中文输入稳定性已通过真机验收**。
- E2E 脚手架文件与 debug 二进制均已存在，但未把 E2E 冒烟或中文 IME 记为通过；须在真实 WebDriver/手工真机复测后补记结论。
