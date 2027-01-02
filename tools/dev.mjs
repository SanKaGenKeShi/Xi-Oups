#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectDevPorts } from './dev-port.mjs';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const { port, hmrPort } = await selectDevPorts();
const config = JSON.parse(readFileSync(join(projectRoot, 'src-tauri/tauri.conf.json'), 'utf8'));
config.build.devUrl = `http://localhost:${port}`;
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'xiopus-dev-config-'));
const configPath = join(temporaryDirectory, 'tauri.conf.json');
writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');

const env = {
  ...process.env,
  XIOPUS_DEV_PORT: String(port),
  TAURI_DEV_HOST: process.env.TAURI_DEV_HOST ?? '127.0.0.1',
  VITE_HMR_PORT: String(hmrPort),
};

console.log(`XiOpus 开发端口：${port}（HMR ${hmrPort}）`);
try {
  const result = spawnSync(
    'npx',
    ['tauri', 'dev', '--config', configPath],
    { cwd: projectRoot, stdio: 'inherit', env, shell: process.platform === 'win32' },
  );
  process.exit(result.status ?? 1);
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
