import type { Options } from '@wdio/types';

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
