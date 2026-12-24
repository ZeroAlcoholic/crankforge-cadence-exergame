/**
 * Opens the game in its own headless Chrome (DevTools protocol) for checks and screenshots.
 * Its profile (about 100-200 MB of cache) lives only as long as the script that opened it: it is deleted
 * when the script ends, also after an error or process.exit(). A script that was killed
 * leaves one behind, which the next run on the same port deletes first.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROFILES = new URL('../.tmp/browser/', import.meta.url);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export async function open(url, { port = 9333, w = 786, h = 393, dpr = 2.75 } = {}) {
  if (!Number.isInteger(port)) throw new Error(`browser: port must be a whole number, got ${port}`); // it names the folder that gets deleted
  const dir = fileURLToPath(new URL(String(port), PROFILES));
  // Chrome's child processes let go of their files a moment after it ends: retry.
  const removeProfile = () => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  removeProfile();
  mkdirSync(dir, { recursive: true });
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' });
  const exited = new Promise((r) => proc.once('exit', r));
  const onExit = () => { proc.kill(); removeProfile(); };
  process.once('exit', onExit);
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === 'page'); } catch {}
  }
  if (!page) throw new Error('chrome did not start');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const wait = new Map(); const logs = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w[1](new Error(d.error.message)) : w[0](d.result); }
    else if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text));
    else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.type + ' ' + d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') logs.push('log ' + d.params.entry.text + ' ' + (d.params.entry.url || ''));
  };
  const send = (method, params = {}) => new Promise((r, j) => { wait.set(++id, [r, j]); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile: true, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const evaluate = async (fn, ...args) => {
    const src = typeof fn === 'string' ? fn : `(${fn})(${args.map((a) => JSON.stringify(a)).join(',')})`;
    const r = await send('Runtime.evaluate', { expression: src, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const key = async (k, code = k, keyCode = 0) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: keyCode }); };
  const shot = async (file) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(file, Buffer.from(r.data, 'base64')); };
  await send('Page.navigate', { url });
  for (let i = 0; i < 240; i++) { await new Promise((r) => setTimeout(r, 500)); if (await evaluate(() => window.__crankforge?.phase === 'title')) break; }
  if (await evaluate(() => window.__crankforge?.phase) !== 'title') throw new Error('page did not reach the title: ' + logs.join('\n'));
  return { send, evaluate, key, shot, logs, close: async () => {
    // The socket can close before the answer to Browser.close: wait for the process instead.
    send('Browser.close').catch(() => {});
    const late = setTimeout(() => proc.kill(), 3000);
    await exited;
    clearTimeout(late);
    process.off('exit', onExit);
    removeProfile();
  } };
}
