import type { Options } from '@wdio/types';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedE2EProject } from './tests/fixtures/e2e-project';

// E2E 使用旧 debug 二进制时空 parentDirectory 会落 cwd；
// 固定项目根与数据目录到临时位置，避免污染源码根目录或用户真实作品库。
const e2eProjectsRoot = mkdtempSync(join(tmpdir(), 'xiopus-e2e-projects-'));
process.env.XIOPUS_PROJECTS_ROOT = e2eProjectsRoot;
process.env.XIOPUS_DATA_DIR = join(e2eProjectsRoot, 'runtime');
seedE2EProject(e2eProjectsRoot);

export const config: Options.Testrunner = {
  runner: 'local',
  specs: ['./tests/e2e/**/*.e2e.ts'],
  maxInstances: 1,
  capabilities: [
    {
      browserName: 'tauri',
      'tauri:options': {
        application: './src-tauri/target/debug/xiopus.exe',
      },
    },
  ],
  logLevel: 'warn',
  waitforTimeout: 10000,
  connectionRetryTimeout: 90000,
  connectionRetryCount: 3,
  framework: 'mocha',
  reporters: ['spec'],
  services: [
    [
      '@wdio/tauri-service',
      {
        driverProvider: 'embedded',
      },
    ],
  ],
  // debug 二进制默认指向 devUrl，脱离 tauri dev 时须让其嵌入 dist 并走 tauri://localhost。
  onPrepare: function prepareEmbeddedFrontend() {
    execFileSync('npm', ['run', 'build'], { cwd: process.cwd(), stdio: 'inherit', shell: process.platform === 'win32' });
    execFileSync('cargo', ['build', '-j', '2', '--offline', '--manifest-path', 'src-tauri/Cargo.toml', '--bin', 'xiopus'], {
      cwd: process.cwd(),
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, TAURI_CONFIG: '{"build":{"devUrl":null}}' },
    });
  },
  // Windows WebView2 冷启动期间 ExecuteScriptWithResult 可能返回 0x8007139F，
  // 等主文档与 React 工作台真正挂载后再执行用例。
  before: async function waitForWebViewReady() {
    await browser.waitUntil(
      async () => {
        try {
          return await browser.execute(() =>
            document.readyState === 'complete' &&
            document.getElementById('root') !== null &&
            document.querySelector('.app-shell') !== null,
          );
        } catch {
          return false;
        }
      },
      { timeout: 30000, interval: 250, timeoutMsg: 'WebView2 工作台未在 30s 内就绪' },
    );
    await browser.pause(1000);
  },
  mochaOpts: {
    ui: 'bdd',
    timeout: 120000,
  },
};
