// Renders src/img/logo.svg to src-tauri/app-icon.png (1024 x 1024, transparent) with a headless Chromium/Edge started
// with --remote-debugging-port=9333 and the preview served on 127.0.0.1:47821 (see README).
// `npx @tauri-apps/cli icon src-tauri/app-icon.png` then makes every size (.ico, .icns, the PNGs); CI does that step.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const t = await (await fetch('http://127.0.0.1:9333/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 256, height: 256, deviceScaleFactor: 4, mobile: false });
await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
await send('Page.navigate', { url: 'http://127.0.0.1:47821/img/logo.svg' });
await new Promise(r => setTimeout(r, 1200));
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(join(root, 'src-tauri', 'app-icon.png'), Buffer.from(shot.result.data, 'base64'));
await send('Page.close'); ws.close();
console.log('src-tauri/app-icon.png');
process.exit(0);
