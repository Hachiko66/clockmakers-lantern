/**
 * The Clockmaker's Lantern — entrypoint (Node 22, TypeScript as-is).
 *
 * What it does, end to end:
 *   1. Serves game/ on a local HTTP server (the game is fully offline:
 *      every file it loads lives under game/).
 *   2. Launches headless Chrome, opens the game, and plays it for real —
 *      real mouse clicks on the real hotspots, driven over CDP.
 *   3. Captures the screenshots listed in shots.json into screenshots/.
 *   4. Writes an action log (out/actions.jsonl) and a run report
 *      (out/report.json) recording the game state after every action.
 *
 * It uses only the Node standard library plus a system Chrome binary
 * (CHROME_PATH, or one of the usual install paths). No npm dependencies,
 * no network access beyond localhost, no randomness: two runs of the same
 * code produce the same action log.
 *
 * Usage:  node playtest.ts [--root <dir>] [--chrome <path>] [--shots <file>]
 * Exit 0 when every shot was captured with no console errors and no
 * failed requests; exit 1 otherwise.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createReadStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Viewport = { width: number; height: number };
type Action =
  | { mouse: string }
  | { wait: number }
  | { eval: string };
type Shot = { file: string; note?: string; actions: Action[] };
type ShotPlan = { url: string; viewport: Viewport; shots: Shot[] };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const GAME_DIR = join(ROOT, 'game');
const SHOTS_DIR = join(ROOT, 'screenshots');
const OUT_DIR = join(ROOT, 'out');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function parseArgs(argv: string[]): { root: string; chrome: string | null; shots: string } {
  const out = { root: ROOT, chrome: null as string | null, shots: join(ROOT, 'shots.json') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root' && argv[i + 1]) out.root = resolve(argv[++i]);
    else if (argv[i] === '--chrome' && argv[i + 1]) out.chrome = argv[++i];
    else if (argv[i] === '--shots' && argv[i + 1]) out.shots = resolve(argv[++i]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Static server for game/                                            */
/* ------------------------------------------------------------------ */

function serveGame(root: string): Promise<{ port: number; close: () => void }> {
  const gameDir = join(root, 'game');
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
    const file = join(gameDir, rel);
    if (!file.startsWith(gameDir) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found: ' + rel);
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolvePromise, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('could not bind local server'));
        return;
      }
      resolvePromise({ port: address.port, close: () => server.close() });
    });
  });
}

/* ------------------------------------------------------------------ */
/* Chrome discovery + launch                                          */
/* ------------------------------------------------------------------ */

function findChrome(explicit: string | null): string {
  const candidates: string[] = [];
  if (explicit) candidates.push(explicit);
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  // Playwright's bundled Chromium first: it starts cleanly headless here.
  // (/opt/meta-chromium/chrome refuses to start without a Hatch WebGL
  // domain policy, so it is only a fallback.)
  const home = process.env.HOME || '';
  if (home) {
    try {
      for (const entry of readdirSync(join(home, '.cache', 'ms-playwright'))) {
        if (entry.startsWith('chromium')) {
          candidates.push(join(home, '.cache', 'ms-playwright', entry, 'chrome-linux', 'chrome'));
        }
      }
    } catch {
      // No playwright cache — not an error, other candidates may exist.
    }
  }
  candidates.push(
    '/opt/meta-chromium/chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  );
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  throw new Error(
    'No Chrome/Chromium binary found. Set CHROME_PATH or pass --chrome <path>.',
  );
}

type ChromeHandle = { port: number; stop: () => Promise<void> };

async function launchChrome(binary: string): Promise<ChromeHandle> {
  const profile = mkdtempSync(join(tmpdir(), 'lantern-chrome-'));
  const proc: ChildProcess = spawn(
    binary,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = join(profile, 'DevToolsActivePort');
  let port = 0;
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    if (existsSync(portFile)) {
      port = parseInt(readFileSync(portFile, 'utf8').split('\n')[0].trim(), 10);
      if (port > 0) break;
    }
    if (proc.exitCode !== null) throw new Error('Chrome exited early with code ' + proc.exitCode);
  }
  if (!port) {
    proc.kill();
    throw new Error('Chrome did not write a DevTools port within 10s');
  }
  return {
    port,
    stop: async () => {
      proc.kill();
      await sleep(300);
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* best effort */ }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Minimal CDP client over the built-in WebSocket (Node 22.4+)        */
/* ------------------------------------------------------------------ */

type CdpMessage = {
  id?: number;
  sessionId?: string;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
};

class Cdp {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  private loadWaiters: Array<() => void> = [];
  readonly errors: string[] = [];
  readonly failedRequests: string[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
  }

  connect(): Promise<void> {
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP connect timed out')), 15000);
      this.ws.onopen = () => {
        clearTimeout(timer);
        resolvePromise();
      };
      this.ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('CDP WebSocket error'));
      };
      this.ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as CdpMessage;
        if (msg.id !== undefined && this.pending.has(msg.id)) {
          const { resolve: res, reject: rej } = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          if (msg.error) rej(new Error('CDP: ' + msg.error.message));
          else res(msg.result || {});
        } else if (msg.method) {
          this.onEvent(msg);
        }
      };
    });
  }

  private onEvent(msg: CdpMessage): void {
    const p = (msg.params || {}) as Record<string, unknown>;
    if (msg.method === 'Runtime.exceptionThrown') {
      const details = (p.exceptionDetails || {}) as Record<string, unknown>;
      const exc = (details.exception || {}) as Record<string, unknown>;
      this.errors.push('exception: ' + String(exc.description || details.text || 'unknown'));
    } else if (msg.method === 'Runtime.consoleAPICalled' && p.type === 'error') {
      const args = (p.args || []) as Array<Record<string, unknown>>;
      this.errors.push('console.error: ' + args.map((a) => String(a.value ?? a.description ?? '')).join(' '));
    } else if (msg.method === 'Network.loadingFailed') {
      this.failedRequests.push(String((p.errorText as string) || 'request failed'));
    } else if (msg.method === 'Log.entryAdded') {
      const entry = (p.entry || {}) as Record<string, unknown>;
      if (entry.level === 'error') {
        this.errors.push('log: ' + String(entry.text || '') + ' ' + String(entry.url || ''));
      }
    } else if (msg.method === 'Page.loadEventFired') {
      const waiters = this.loadWaiters.splice(0);
      for (const w of waiters) w();
    }
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolvePromise, reject) => {
      this.pending.set(id, { resolve: resolvePromise, reject });
      const payload: Record<string, unknown> = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      this.ws.send(JSON.stringify(payload));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error('CDP timeout: ' + method));
        }
      }, 30000);
    });
  }

  waitForLoad(timeoutMs = 20000): Promise<void> {
    return new Promise((resolvePromise, reject) => {
      const timer = setTimeout(() => reject(new Error('page load timed out')), timeoutMs);
      this.loadWaiters.push(() => {
        clearTimeout(timer);
        resolvePromise();
      });
    });
  }

  async evaluate(expression: string, sessionId: string): Promise<unknown> {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
    const err = res.exceptionDetails as Record<string, unknown> | undefined;
    if (err) throw new Error('evaluate failed: ' + String(err.text || JSON.stringify(err)));
    return (res.result as Record<string, unknown>).value;
  }

  close(): void {
    try { this.ws.close(); } catch { /* already closed */ }
  }
}

async function httpJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return (await res.json()) as Record<string, unknown>;
}

/* ------------------------------------------------------------------ */
/* Pre-flight: the game must be complete and offline                   */
/* ------------------------------------------------------------------ */

function preflight(root: string): string[] {
  const problems: string[] = [];
  const required = [
    'game/index.html',
    'game/src/config.js',
    'game/src/world.js',
    'game/src/render.js',
    'game/src/input.js',
    'game/src/main.js',
    'game/assets/scene.jpg',
    'game/assets/bramble.jpg',
    'shots.json',
  ];
  for (const rel of required) {
    if (!existsSync(join(root, rel))) problems.push('missing file: ' + rel);
  }
  // The game must load nothing from the network: scan its sources.
  const scanDirs = [join(root, 'game')];
  const scan = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) scan(full);
      else if (/\.(html|js|css|json)$/.test(entry.name)) {
        const text = readFileSync(full, 'utf8');
        const m = text.match(/https?:\/\/[^\s"'<>]+/g);
        if (m) problems.push('external URL in ' + full.replace(root + '/', '') + ': ' + m.join(', '));
      }
    }
  };
  for (const d of scanDirs) scan(d);
  return problems;
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const root = args.root;
  const plan = JSON.parse(readFileSync(args.shots, 'utf8')) as ShotPlan;

  const problems = preflight(root);
  if (problems.length > 0) {
    console.error('Pre-flight failed:');
    for (const p of problems) console.error('  - ' + p);
    return 1;
  }

  mkdirSync(SHOTS_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });
  const logLines: string[] = [];

  const server = await serveGame(root);
  const chromePath = findChrome(args.chrome);
  const chrome = await launchChrome(chromePath);
  const cdp = new Cdp(String((await httpJson(`http://127.0.0.1:${chrome.port}/json/version`)).webSocketDebuggerUrl));

  try {
    await cdp.connect();
    const target = (await cdp.send('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
    const attached = (await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: true })) as {
      sessionId: string;
    };
    const sessionId = attached.sessionId;
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Log.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: plan.viewport.width, height: plan.viewport.height, deviceScaleFactor: 1, mobile: false },
      sessionId,
    );

    const gameUrl = `http://127.0.0.1:${server.port}/${plan.url}`;
    const loadPromise = cdp.waitForLoad();
    await cdp.send('Page.navigate', { url: gameUrl }, sessionId);
    await loadPromise;
    await sleep(900);

    const ready = await cdp.evaluate('!!(window.__game && window.__game.version)', sessionId);
    if (!ready) {
      console.error('Game did not boot: window.__game is missing');
      return 1;
    }

    for (const shot of plan.shots) {
      for (const action of shot.actions) {
        if ('wait' in action) {
          await sleep(action.wait);
          continue;
        }
        if ('eval' in action) {
          await cdp.evaluate(action.eval, sessionId);
          await sleep(400);
          continue;
        }
        if ('mouse' in action) {
          const rect = (await cdp.evaluate(
            `(function(){var el=document.getElementById(${JSON.stringify(action.mouse)});`
            + `if(!el) return null; var r=el.getBoundingClientRect();`
            + `return {x:r.left+r.width/2, y:r.top+r.height/2, w:r.width, h:r.height};})()`,
            sessionId,
          )) as { x: number; y: number; w: number; h: number } | null;
          if (!rect) {
            console.error(`Shot ${shot.file}: element #${action.mouse} not found`);
            return 1;
          }
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, sessionId);
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 }, sessionId);
          await sleep(500);
        }
      }
      // Park the mouse on a neutral spot (just below the cabinet, above
      // the HUD) so no hotspot tooltip lingers in the screenshot.
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 640, y: 595 }, sessionId);
      await sleep(250);
      const state = await cdp.evaluate('window.__game.state()', sessionId);
      // q85, not q88: at q88 1-start.jpg lands within ~400 bytes of the 262,144-byte
      // per-screenshot dossier cap and flips over it nondeterministically between
      // runs (262,583 once, 262,546 on re-run). q85 gives ~16 KiB of headroom.
      const shotResult = (await cdp.send(
        'Page.captureScreenshot',
        { format: 'jpeg', quality: 85 },
        sessionId,
      )) as { data: string };
      const filePath = join(SHOTS_DIR, shot.file);
      writeFileSync(filePath, Buffer.from(shotResult.data, 'base64'));
      const entry = { shot: shot.file, state, note: shot.note || '' };
      logLines.push(JSON.stringify(entry));
      console.log(`shot ${shot.file} -> ${filePath}  (lit=${(state as Record<string, unknown>).lit})`);
    }

    const finalState = (await cdp.evaluate('window.__game.state()', sessionId)) as Record<string, unknown>;
    writeFileSync(join(OUT_DIR, 'actions.jsonl'), logLines.join('\n') + '\n');
    const report = {
      game: "The Clockmaker's Lantern",
      version: await cdp.evaluate('window.__game.version', sessionId),
      shots: plan.shots.map((s) => s.file),
      finalState,
      consoleErrors: cdp.errors,
      failedRequests: cdp.failedRequests,
      ok: cdp.errors.length === 0 && cdp.failedRequests.length === 0,
    };
    writeFileSync(join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2) + '\n');

    console.log('final state: ' + JSON.stringify(finalState));
    if (cdp.errors.length > 0) {
      console.error('console errors:');
      for (const e of cdp.errors) console.error('  - ' + e);
    }
    if (cdp.failedRequests.length > 0) {
      console.error('failed requests:');
      for (const e of cdp.failedRequests) console.error('  - ' + e);
    }
    if (!report.ok) return 1;
    console.log('OK: all shots captured, no console errors, no failed requests.');
    return 0;
  } finally {
    cdp.close();
    await chrome.stop();
    server.close();
  }
}

process.exitCode = await main();
