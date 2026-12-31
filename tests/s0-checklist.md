# S0 验收清单

本清单对应 `Docs/EXECUTION.md` §0 的两个最高风险验证（中文 IME、FTS5 两字中文检索）以及一次性环境准备。
每条记录「执行命令 / 操作步骤」「通过标准」「当前验证状态」。状态只允许写「已实测」或「尚未真机验证」，不把公开资料核查写成实测结论。

验证脚手架位于 `tests/fixtures/chinese-manuscript.ts`（两字人名「沈砚」「林清」、三字词「青瓷杯」「夜雨声」「琉璃灯」、中文路径「第一卷/第三章·夜雨.md」、含 emoji 与「𠮷」的偏移样本、含 `<script>` / `[INST]` / `{{var}}` 的注入样本）与 `tests/utf16-offset.test.ts`。

---

## 1. 中文 IME 验收（尚未真机验证）

环境：Windows 优先，Tauri v2 + WebView2 Runtime + CodeMirror 6（`@codemirror/view` ≥ 6.39.10）；macOS 对应 WKWebView + 系统简体中文输入法（P1 真机重跑，当前同样尚未真机验证）。

执行前先确认依赖版本与运行环境：

```bash
npm ls @codemirror/view
npx tauri info
```

通过标准：`@codemirror/view` 解析结果 ≥ 6.39.10，`tauri info` 显示的 WebView2 Runtime 已安装且无缺失构建工具。

### 1.1 三种输入条件 × 两种输入法（6 组矩阵）

启动最小可运行骨架：

```bash
npm run tauri dev
```

在 AppShell 场景编辑区逐组实测：

| 编号 | 条件 | 输入法 | 操作步骤 |
|---|---|---|---|
| IME-1 | 已有文本首次聚焦 | 微软拼音 | 编辑器预置「沈砚把茶杯放在桌上。」，鼠标直接点进句中，输入拼音 `shenyan`、`linqing`、`chabei`，选词上屏 |
| IME-2 | 已有文本首次聚焦 | 微信输入法 | 同 IME-1 |
| IME-3 | 多窗口候选框切换 | 微软拼音 | 打开两个应用窗口（或两个编辑器实例），在 A 窗口调出候选框不提交，切到 B 窗口继续输入，再切回 A 提交 |
| IME-4 | 多窗口候选框切换 | 微信输入法 | 同 IME-3 |
| IME-5 | 动态 decoration 开启 | 微软拼音 | 开启角色名高亮等动态 decoration，输入「沈砚」「林清」「𠮷」并触发悬停 tooltip，观察 composition 期间是否有乱码或吞字 |
| IME-6 | 动态 decoration 开启 | 微信输入法 | 同 IME-5 |

通过标准（每组全部满足）：

- 每个汉字准确上屏，无重复字、吞字、拼音残留、前后文被删。
- 候选框跟随光标，切窗后不残留在错误位置；composition 期间动态 decoration 与 hover 暂停，结束后恢复正常。
- 已完成文本与纯文本真源一致（刷新/保存后重读不变）。
- 组字状态与字数统计与 `[...text].length` 一致。

当前状态：**尚未真机验证**。`tests/e2e/chinese-ime-acceptance.e2e.ts` 中 6 组矩阵均为 `it.skip`，须在装有微软拼音与微信输入法的 Windows 真机上人工操作并留记录；`@codemirror/view` 版本与 WebView2 的关联属于公开资料核查，不能替代真机输入结论。

不通过时的处置：先在 composition 期间暂停动态 decoration 与 hover 复测；仍不可接受时按 `Docs/ARCHITECTURE.md` 评估 Qt 6.12 LTS 切换。

### 1.2 macOS 复测占位（P1，尚未真机验证）

在 Mac 真机执行 `npm run tauri dev`，用 macOS 系统简体中文输入法重跑 IME-1 / IME-3 / IME-5 对应场景，另测 WKWebView 中文输入与打印 PDF。当前无 Mac 真机结论。

---

## 2. FTS5 两字中文检索与 bundled SQLite 编译选项

### 2.1 bundled SQLite FTS5 编译选项

```bash
cargo test -j 2 bundled_sqlite_has_fts5 -- --nocapture
```

前端侧联动读取编译选项：启动 `npm run tauri dev`，确认 `[data-testid="backend-probe"]` 显示「FTS5 可用」。

通过标准：`PRAGMA compile_options` 返回 `ENABLE_FTS5`；链接的是 `rusqlite` 0.44 `features = ["bundled"]` 自带 amalgamation，而非系统 SQLite。

当前状态：已实测 `cargo test -j 2 --manifest-path src-tauri/Cargo.toml` 56 passed / 0 failed（阶段计数），含 `bundled_sqlite_has_fts5`、`trigram_two_char_chinese_returns_zero` 与 `fts.rs` 中文命中用例；当前工作树若并行改动引入编译错误，以复跑为准。前端侧 `[data-testid="backend-probe"]` 显示「FTS5 可用」的文案已对齐，真实窗口联动仍须真机确认。

### 2.2 两字与三字中文检索

```bash
cargo test -j 2 -- --nocapture
```

通过标准：

- 自定义 unigram + bigram tokenizer 下，2 字人名「沈砚」「林清」与 2 字词「茶杯」命中，3 字词「青瓷杯」「夜雨声」「琉璃灯」命中。
- 无关词「铁盔」「马鞍」「松烟墨」不命中，无误召回。
- `trigram_two_char_chinese_returns_zero` 保持通过，作为「trigram 不得作为中文主检索」的反证。
- tokenizer 返回的命中偏移为原文 UTF-8 字节偏移，Rust 侧裁片段后换算 UTF-16 再传给前端；`npx vitest run tests/utf16-offset.test.ts` 覆盖 emoji 与「𠮷」代理对换算。

当前状态：Rust 侧 `fts.rs` 的 2 字/3 字中文命中与无关词不命中用例已在本机通过（见 §2.1 的 56 passed 阶段计数）；`tests/utf16-offset.test.ts` 的纯 TS 换算测试已在本机通过。

---

## 3. 自动化门禁命令

在仓库根目录 `E:/Project/XiOpus` 执行，构建与测试限 2 路并行（CLAUDE.md §4.2.4）。

### 3.1 Rust 测试

```bash
cargo test -j 2
```

通过标准：编译零错误，全部测试通过，包含 `bundled_sqlite_has_fts5`、`trigram_two_char_chinese_returns_zero` 与中文命中用例。

### 3.2 前端构建

```bash
npm run build
```

通过标准：`tsc` 零类型错误（含 `strict`、`noUnusedLocals`、`noUnusedParameters`），`vite build` 成功产出 `dist/`。

### 3.3 单元测试与测试脚手架

```bash
npx vitest run
```

通过标准：Vitest 使用 `vitest.config.ts`，`include` 为 `src/**/*.test.ts` 与 `tests/**/*.test.ts`，`environment: "node"`，零平台依赖；`tests/utf16-offset.test.ts` 全部通过，且随 S1 各模块单测加入后保持全绿。

当前状态：`npx vitest run tests/utf16-offset.test.ts` 已在本机通过（6/6）；全量 `npx vitest run` 阶段实测 53 文件 248/248，补齐 `tests/coverage/` 后当前复跑 54 文件 253/253 全绿。

### 3.4 E2E（脚手架已就位，真机待确认）

```bash
npm run test:e2e
```

通过标准：需 `wdio.conf.ts` 与 `@wdio/tauri-service` 就位后执行真实二进制 IME 与保存/导出链路。当前状态：`wdio.conf.ts` 与 `src-tauri/target/debug/xiopus.exe` 已存在，`tests/e2e/s0-environment.e2e.ts` 已按 `src/App.tsx` 的 `AppShell`（`.app-shell__brand`、`[data-testid="backend-probe"]`）对齐；`tests/e2e/chinese-ime-acceptance.e2e.ts` 的 6 组 IME 为 `it.skip`，须人工真机确认。4 条冒烟此前出现 WebView2 WebDriver 会话状态错误，尚未取得稳定通过结论，**未真机验证**。

---

## 4. 一次性环境准备（逐项记录，不预填通过）

| 项目 | 检查命令 | 通过标准 | 当前状态 |
|---|---|---|---|
| rustup stable MSVC | `rustup show` | default toolchain 为 stable-x86_64-pc-windows-msvc | 已实测 `stable-x86_64-pc-windows-msvc`、`rustup 1.29.4` |
| Visual Studio Build Tools C++ 桌面工作负载 | `npx tauri info`（Windows SDK / MSVC 条目） | 无缺失项，`bundled` SQLite 的 C 编译可通过 | 已实测 Visual Studio 生成工具 2022，`npx tauri info` 无缺失项 |
| WebView2 Runtime | `npx tauri info` | WebView2 Runtime 存在且版本可用 | 已实测 `159.0.4402.78` |
| Windows 仅 NSIS 打包与禁用 binary patching | `npx tauri build --no-binary-patching` | 产出单个 NSIS 安装包，主 exe 签名未因 binary patch 失效 | 尚未真机核验；`disableBinaryPatching` 只能经 CLI 传入，非 `tauri.conf.json` 字段 |

---

## 5. 诚实性声明

- 已在本机实测：工具链与 WebView2 版本探测、Rust 单元测试 56 passed（阶段计数）、`npx vitest run` 当前 54 文件 253/253 全绿（阶段计数原为 53 文件 248/248）、`tests/utf16-offset.test.ts` 6/6、FTS5 编译选项与中文 tokenizer 单测、边界守卫。
- 尚未真机验证：中文 IME 6 组矩阵（`it.skip` 须人工确认）、macOS WKWebView IME 与打印 PDF、真实 Tauri 窗口中的 FTS5 中文检索、NSIS 打包与签名、E2E 全链路。
- 表中「通过标准」来自 `Docs/EXECUTION.md`、`Docs/ARCHITECTURE.md` 与公开资料核查，实测后须把对应状态改为「已实测」并写明日期、输入法版本、WebView2 版本与记录位置（`Docs/`）。
