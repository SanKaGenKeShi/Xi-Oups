import { createServer } from 'node:net';

// Chromium / WebView2 拒绝连接的端口（含 1720、1723、6000 等），
// Windows 动态保留段由 bind 探测自然排除。
const RESTRICTED_PORTS = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95,
  101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179,
  389, 427, 465, 512, 513, 526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636,
  989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 5060, 5061, 6000, 6566,
  6665, 6666, 6667, 6668, 6669, 6697, 10080,
]);

function canBind(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

export async function selectDevPorts(startPort = 1722, candidates = 64) {
  for (let port = startPort; port < startPort + candidates; port += 1) {
    const hmrPort = port + 1;
    if (RESTRICTED_PORTS.has(port) || RESTRICTED_PORTS.has(hmrPort)) continue;
    if (!(await canBind(port))) continue;
    if (!(await canBind(hmrPort))) continue;
    return { port, hmrPort };
  }
  throw new Error(`在 ${startPort} 起的 ${candidates} 个端口内找不到可用开发端口`);
}
