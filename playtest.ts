// The Clockmaker's Lantern — headless playtest driver.
//
// This script proves the game works end to end without a human at the
// keyboard: it serves game/ from a tiny local HTTP server, opens the page in
// headless Chromium, and plays the whole puzzle chain with real mouse events
// sent over the Chrome DevTools Protocol — talk to Master Bramble, take the
// brass key off the door peg, unlock the old cabinet, take the oil flask,
// oil the great lantern, and strike the spark that lights it.
//
// While it plays it captures four JPEG screenshots into screenshots/ and
// writes two run records into out/: actions.jsonl (one line per screenshot,
// with the world state at that moment) and report.json (the final state plus
// any console errors or failed requests it saw).
//
// Only the Node standard library is used. The DevTools Protocol is spoken
// over the built-in WebSocket client, so there is nothing to install; the
// only outside program needed is a Chromium binary. Run from the repo root:
//
//   node playtest.ts
//
// Exit code 0 means the chain completed, all four screenshots are under the
// 256 KiB dossier cap, and the page stayed clean (no console errors, no
// failed requests). Anything else prints what went wrong and exits 1.

import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const HERE = fileURLToPath(new URL('.', import.meta.url));
const GAME_DIR = join(HERE, 'game');
const SHOTS_DIR = join(HERE, 'screenshots');
const OUT_DIR = join(HERE, 'out');

const VIEWPORT = { width: 1280, height: 860 };
const HTTP_PORT = 8137;
const DEBUG_PORT = 9222;
const SHOT_QUALITY = 85;
const SHOT_MAX_BYTES = 262144;
const SETTLE_MS = 300;
const POLL_MS = 200;
const PAGE_TIMEOUT_MS = 15000;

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

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitUntil(
  check: () => Promise<boolean>,
  timeoutMs: number,
  label: string,
): Promise<void> {
  const started = Date.now();
  for (;;) {
    if (await check()) return;
    if (Date.now() - started > timeoutMs) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await sleep(POLL_MS);
  }
}

function fail(message: string): never {
  throw new Error(message);
}

// ---------------------------------------------------------------------------
// The play: a list of beats, each ending in one screenshot
// ---------------------------------------------------------------------------

type Step = { do: 'click'; id: string } | { do: 'wait'; ms: number };

interface Beat {
  file: string;
  note: string;
  steps: Step[];
}

const BEATS: Beat[] = [
  {
    file: '1-start.jpg',
    note: 'The workshop at dusk, title card up, intro line in the dialogue box, satchel empty.',
    steps: [],
  },
  {
    file: '2-dialogue.jpg',
    note: 'Talking to Master Bramble: his hint, portrait in frame, first task ticked off.',
    steps: [{ do: 'click', id: 'hs-bramble' }],
  },
  {
    file: '3-inventory.jpg',
    note: 'Key taken, cabinet unlocked, oil flask in the satchel and held in hand.',
    steps: [
      { do: 'click', id: 'hs-key' },
      { do: 'click', id: 'hs-cabinet' },
      { do: 'click', id: 'flask-spot' },
    ],
  },
  {
    file: '4-ending.jpg',
    note: 'Lantern oiled, spark struck: the workshop glows gold and the ending card appears.',
    steps: [
      { do: 'click', id: 'hs-lantern' },
      { do: 'wait', ms: 700 },
      { do: 'click', id: 'hs-lantern' },
      { do: 'wait', ms: 1800 },
    ],
  },
];

// The world state the finished game must be in, and the exact action log
// the chain above is supposed to leave behind.
const EXPECTED_LOG = ['bramble', 'key', 'cabinet', 'flask', 'lantern', 'lantern'];

// ---------------------------------------------------------------------------
// Static server for game/
// ---------------------------------------------------------------------------

function serveGame(port: number): Promise<ReturnType<typeof createServer>> {
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const rawPath = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
      const rel = rawPath === '/' ? 'index.html' : rawPath.replace(/^\//, '');
      const abs = resolve(GAME_DIR, rel);
      if (!abs.startsWith(resolve(GAME_DIR))) {
        res.writeHead(403, { 'content-type': 'text/plain' });
        res.end('forbidden');
        return;
      }
      const body = await readFile(abs);
      res.writeHead(200, { 'content-type': MIME[extname(abs)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  return new Promise((resolvePromise, rejectPromise) => {
    server.once('error', rejectPromise);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', rejectPromise);
      resolvePromise(server);
    });
  });
}

// ---------------------------------------------------------------------------
// Chromium over CDP
// ---------------------------------------------------------------------------

function findChrome(): string {
  const home = process.env.HOME ?? '';
  const candidates = [
    process.env.CHROME_PATH,
    join(home, '.cache', 'ms-playwright', 'chromium-1148', 'chrome-linux', 'chrome'),
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
  ];
  for (const path of candidates) {
    if (typeof path === 'string' && path.length > 0 && existsSync(path)) return path;
  }
  fail('no Chromium binary found (set CHROME_PATH or install Chromium)');
}

function launchChrome(binary: string): ChildProcess {
  const profile = join('/tmp', `lantern-playtest-${process.pid}`);
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    'about:blank',
  ];
  const child = spawn(binary, args, { stdio: 'ignore' });
  child.once('error', (err) => {
    fail(`could not start Chromium (${binary}): ${err.message}`);
  });
  return child;
}

interface CdpEnvelope {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string };
}

class DevTools {
  private socket: WebSocket;
  private seq = 0;
  private waiting = new Map<
    number,
    { ok: (value: Record<string, unknown>) => void; bad: (err: Error) => void }
  >();
  private handlers = new Map<string, Array<(params: Record<string, unknown>) => void>>();
  private opened: Promise<void>;

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.opened = new Promise((resolvePromise, rejectPromise) => {
      this.socket.addEventListener('open', () => resolvePromise());
      this.socket.addEventListener('error', () =>
        rejectPromise(new Error('DevTools socket failed to open')),
      );
    });
    this.socket.addEventListener('message', (event) => {
      let msg: CdpEnvelope;
      try {
        msg = JSON.parse(String(event.data)) as CdpEnvelope;
      } catch {
        return;
      }
      if (typeof msg.id === 'number') {
        const entry = this.waiting.get(msg.id);
        if (!entry) return;
        this.waiting.delete(msg.id);
        if (msg.error) entry.bad(new Error(`CDP call failed: ${msg.error.message}`));
        else entry.ok(msg.result ?? {});
        return;
      }
      if (typeof msg.method === 'string') {
        for (const fn of this.handlers.get(msg.method) ?? []) {
          fn(msg.params ?? {});
        }
      }
    });
  }

  static async connect(url: string): Promise<DevTools> {
    const session = new DevTools(url);
    await session.opened;
    return session;
  }

  on(method: string, fn: (params: Record<string, unknown>) => void): void {
    const list = this.handlers.get(method) ?? [];
    list.push(fn);
    this.handlers.set(method, list);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    return new Promise((resolvePromise, rejectPromise) => {
      this.waiting.set(id, { ok: resolvePromise, bad: rejectPromise });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    try {
      this.socket.close();
    } catch {
      // already closed
    }
  }
}

async function pageTargetWs(): Promise<string> {
  const targets = (await (
    await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
  ).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>;
  const page = targets.find((t) => t.type === 'page');
  if (!page) fail('Chromium has no page target to attach to');
  return page.webSocketDebuggerUrl;
}

// ---------------------------------------------------------------------------
// Driving the page: evaluate, click, screenshot
// ---------------------------------------------------------------------------

async function evalInPage(session: DevTools, expression: string): Promise<unknown> {
  const out = await session.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  const details = out.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
  if (details) {
    fail(`page expression failed: ${details.exception?.description ?? details.text ?? 'unknown error'}`);
  }
  return (out.result as { value?: unknown } | undefined)?.value;
}

interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function clickSpot(session: DevTools, id: string): Promise<void> {
  const spot = (await evalInPage(
    session,
    `(() => {
      const el = document.getElementById(${JSON.stringify(id)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    })()`,
  )) as Spot | null;
  if (!spot) fail(`no element with id ${id}`);
  if (spot.w <= 0 || spot.h <= 0) fail(`element #${id} is hidden (zero-size box), cannot click it`);
  const at = { x: Math.round(spot.x), y: Math.round(spot.y) };
  await session.send('Input.dispatchMouseEvent', { ...at, type: 'mouseMoved', button: 'none' });
  await session.send('Input.dispatchMouseEvent', { ...at, type: 'mousePressed', button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { ...at, type: 'mouseReleased', button: 'left', clickCount: 1 });
  await sleep(SETTLE_MS);
}

async function snapShot(session: DevTools, file: string): Promise<number> {
  const out = await session.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: SHOT_QUALITY,
  });
  const data = out.data as string | undefined;
  if (typeof data !== 'string' || data.length === 0) fail(`screenshot ${file} came back empty`);
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > SHOT_MAX_BYTES) {
    fail(`screenshot ${file} is ${bytes.length} bytes, over the ${SHOT_MAX_BYTES} cap`);
  }
  mkdirSync(SHOTS_DIR, { recursive: true });
  writeFileSync(join(SHOTS_DIR, file), bytes);
  return bytes.length;
}

// ---------------------------------------------------------------------------
// Run records: out/actions.jsonl, out/report.json, shots.json
// ---------------------------------------------------------------------------

interface ShotRecord {
  shot: string;
  state: Record<string, unknown>;
  note: string;
}

function writeRunRecords(
  records: ShotRecord[],
  finalState: Record<string, unknown>,
  version: string,
  consoleErrors: string[],
  failedRequests: string[],
): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const actions = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  writeFileSync(join(OUT_DIR, 'actions.jsonl'), actions);
  const report = {
    game: "The Clockmaker's Lantern",
    version,
    shots: records.map((r) => r.shot),
    finalState,
    consoleErrors,
    failedRequests,
    ok: true,
  };
  writeFileSync(join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2) + '\n');

  const shotsFile = {
    shots: BEATS.map((beat) => ({
      actions: beat.steps.map((step) =>
        step.do === 'click' ? { mouse: step.id } : { wait: step.ms },
      ),
      file: beat.file,
      note: beat.note,
    })),
    url: 'index.html',
    viewport: { width: VIEWPORT.width, height: VIEWPORT.height },
  };
  writeFileSync(join(HERE, 'shots.json'), JSON.stringify(shotsFile) + '\n');
}

// ---------------------------------------------------------------------------
// Main run
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const binary = findChrome();
  const server = await serveGame(HTTP_PORT);
  const chrome = launchChrome(binary);
  let session: DevTools | null = null;

  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];

  try {
    await waitUntil(
      async () => {
        try {
          const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
          return res.ok;
        } catch {
          return false;
        }
      },
      PAGE_TIMEOUT_MS,
      'Chromium DevTools to answer',
    );
    session = await DevTools.connect(await pageTargetWs());

    session.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        const args = (params.args as Array<{ value?: unknown; description?: string }>) ?? [];
        consoleErrors.push(
          args.map((a) => String(a.value ?? a.description ?? '')).join(' ') || 'console.error with no message',
        );
      }
    });
    session.on('Runtime.exceptionThrown', (params) => {
      const details = params.exceptionDetails as { exception?: { description?: string }; text?: string };
      consoleErrors.push(details.exception?.description ?? details.text ?? 'uncaught exception');
    });
    session.on('Network.loadingFailed', (params) => {
      failedRequests.push(`${String(params.errorText ?? 'load failed')}`);
    });
    session.on('Network.responseReceived', (params) => {
      const response = params.response as { status?: number; url?: string };
      if (typeof response.status === 'number' && response.status >= 400) {
        failedRequests.push(`${response.status} ${response.url ?? ''}`);
      }
    });

    await session.send('Page.enable');
    await session.send('Runtime.enable');
    await session.send('Network.enable');
    await session.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await session.send('Page.navigate', { url: `http://127.0.0.1:${HTTP_PORT}/index.html` });
    await waitUntil(
      async () =>
        (await evalInPage(
          session as DevTools,
          `typeof window.__game !== 'undefined' && document.readyState === 'complete'`,
        )) === true,
      PAGE_TIMEOUT_MS,
      'the game to boot (window.__game)',
    );

    const records: ShotRecord[] = [];
    for (const beat of BEATS) {
      for (const step of beat.steps) {
        if (step.do === 'click') await clickSpot(session, step.id);
        else await sleep(step.ms);
      }
      const bytes = await snapShot(session, beat.file);
      const state = (await evalInPage(session, 'window.__game.state()')) as Record<string, unknown>;
      records.push({ shot: beat.file, state, note: beat.note });
      console.log(`shot ${beat.file}: ${bytes.toLocaleString('en-US')} bytes`);
    }

    // ---- checks: the chain really finished, and the page stayed clean ----
    const finalState = records[records.length - 1].state;
    const flags = ['talked', 'hasKey', 'cabinetOpen', 'hasOil', 'oiled', 'lit'];
    for (const flag of flags) {
      if (finalState[flag] !== true) fail(`final state: ${flag} is not true`);
    }
    if (finalState.selected !== 'oil') fail(`final state: selected is not 'oil'`);
    if (JSON.stringify(finalState.log) !== JSON.stringify(EXPECTED_LOG)) {
      fail(`final state: action log is ${JSON.stringify(finalState.log)}, expected ${JSON.stringify(EXPECTED_LOG)}`);
    }
    const endingShown = await evalInPage(
      session,
      `document.getElementById('ending').classList.contains('show')`,
    );
    if (endingShown !== true) fail('ending card is not showing after the lantern is lit');
    if (consoleErrors.length > 0) fail(`console errors: ${consoleErrors.join(' | ')}`);
    if (failedRequests.length > 0) fail(`failed requests: ${failedRequests.join(' | ')}`);

    const version = String(await evalInPage(session, 'window.__game.version'));
    writeRunRecords(records, finalState, version, consoleErrors, failedRequests);

    console.log('playtest ok: full chain played, 4 shots, no console errors, no failed requests');
  } finally {
    if (session) session.close();
    chrome.kill('SIGKILL');
    server.close();
  }
}

main().catch((err: unknown) => {
  console.error(`playtest failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
