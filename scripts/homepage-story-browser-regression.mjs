import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { preview as startPreview } from "vite";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const chromePath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const profileDir = await mkdtemp(join(tmpdir(), "cova-home-story-browser-"));
const screenshotDir = process.env.COVA_HOME_STORY_SCREENSHOT_DIR || "";
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let previewServer;
let previewPort;
let chrome;
let cdp;
let origin;
const consoleErrors = [];
const runtimeErrors = [];
const networkErrors = [];
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });

async function portIsOpen(port) {
  return new Promise(resolve => {
    const socket = connect({ host: "127.0.0.1", port });
    const finish = value => {
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(250);
    socket.once("connect", () => finish(true));
    socket.once("error", () => finish(false));
    socket.once("timeout", () => finish(false));
  });
}

async function waitForPortClosed(port, timeoutMs = 5_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (!(await portIsOpen(port))) return true;
    await sleep(50);
  }
  return false;
}

function connectCdp(wsUrl) {
  return new Promise((resolveConnect, rejectConnect) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const listeners = new Map();
    ws.addEventListener("open", () => resolveConnect({
      send(method, params = {}) {
        const callId = ++id;
        ws.send(JSON.stringify({ id: callId, method, params }));
        return new Promise((resolve, reject) => pending.set(callId, { method, resolve, reject }));
      },
      on(method, listener) {
        const bucket = listeners.get(method) || [];
        bucket.push(listener);
        listeners.set(method, bucket);
      },
      close() { ws.close(); },
    }), { once: true });
    ws.addEventListener("message", event => {
      const message = JSON.parse(String(event.data));
      if (!message.id) {
        for (const listener of listeners.get(message.method) || []) listener(message.params || {});
        return;
      }
      const callback = pending.get(message.id);
      if (!callback) return;
      pending.delete(message.id);
      if (message.error) callback.reject(new Error(`${callback.method}: ${message.error.message}`));
      else callback.resolve(message.result || {});
    });
    ws.addEventListener("error", rejectConnect, { once: true });
  });
}

async function evaluate(expression) {
  const response = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text);
  return response.result.value;
}

async function waitFor(expression, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await evaluate(`Boolean(${expression})`).catch(() => false)) return;
    await sleep(50);
  }
  throw new Error(`Timed out waiting for ${expression}`);
}

async function setViewport(width, height, mobile = false) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile, screenWidth: width, screenHeight: height });
  await cdp.send("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
}

async function navigate(label) {
  await cdp.send('Page.navigate', {url: `${origin}/?home-story=${label}#overview`});
  await waitFor("document.readyState === 'complete' && document.querySelector('#plans') && document.querySelector('[data-feature=\"risk-desk\"]')");
  await evaluate('document.fonts.ready');
  await evaluate("document.querySelector('.cova-closing-primary').scrollIntoView({block:'center',behavior:'instant'}); true");
  await waitFor(`(() => {
    const button=document.querySelector('.cova-closing-primary');
    const r=button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })()`);
}

async function captureScreenshot(name) {
  if (!screenshotDir) return null;
  await mkdir(screenshotDir, { recursive: true });
  const screenshot = await cdp.send("Page.captureScreenshot", { captureBeyondViewport: false, format: "png", fromSurface: true });
  const path = join(screenshotDir, name);
  await writeFile(path, Buffer.from(screenshot.data, "base64"));
  return path;
}

try {
  previewServer = await startPreview({
    root,
    build:{outDir:process.env.COVA_HOME_STORY_BUILD_DIR||'dist'},
    logLevel: "silent",
    preview: { host: "127.0.0.1", port: 0, strictPort: true },
  });
  const previewAddress = previewServer.httpServer.address();
  assert.ok(previewAddress && typeof previewAddress === "object", "Owned Vite preview must expose its bound address.");
  previewPort = previewAddress.port;
  origin = `http://127.0.0.1:${previewPort}`;
  const ownedResponse = await fetch(`${origin}/`);
  assert.ok(ownedResponse.ok, `Owned Vite preview returned ${ownedResponse.status}.`);

  chrome = spawn(chromePath, ["--headless=new", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--remote-debugging-port=0", `--user-data-dir=${profileDir}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const devToolsPath = join(profileDir, "DevToolsActivePort");
  let devToolsPort;
  const started = Date.now();
  while (!devToolsPort && Date.now() - started < 10_000) {
    try { devToolsPort = Number((await readFile(devToolsPath, "utf8")).replaceAll(String.fromCharCode(13), "").split(String.fromCharCode(10))[0]); }
    catch { await sleep(80); }
  }
  assert.ok(devToolsPort);
  const targets = await fetch(`http://127.0.0.1:${devToolsPort}/json/list`).then(response => response.json());
  cdp = await connectCdp(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  cdp.on("Runtime.consoleAPICalled", ({ type, args }) => { if (type === "error") consoleErrors.push(args.map(arg => arg.value ?? arg.description).join(" ")); });
  cdp.on("Runtime.exceptionThrown", ({ exceptionDetails }) => runtimeErrors.push(exceptionDetails.exception?.description || exceptionDetails.text));
  cdp.on("Network.loadingFailed", ({ canceled, errorText, type }) => { if (!canceled && type !== "Other") networkErrors.push(`${type}: ${errorText}`); });
  await Promise.all([cdp.send("Page.enable"), cdp.send("Runtime.enable"), cdp.send("Network.enable")]);

  const widths = [[1920,1080],[1672,941],[1440,1000],[1280,720],[1101,900],[1100,900],[1024,768],[768,900],[761,900],[760,900],[390,844],[320,740]];
  const cases = [];
  for (const [width,height] of widths) {
    await setViewport(width,height,width<=760);
    await navigate(`${width}x${height}`);
    const m = await evaluate(`(() => {
      return {width:innerWidth,height:innerHeight,visualWidth:visualViewport.width,
        rootOverflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
        auth:document.querySelectorAll('[role=dialog][aria-modal=true]').length,
        brokenImages:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length,
        retired:document.querySelectorAll('[data-home-story],[data-passport-tier],.home-story-step,.cova-landing-loop,a[href="#passport"]').length,
        primary:(() => {const button=document.querySelector('.cova-closing-primary'),r=button.getBoundingClientRect();
          return {label:button.textContent.trim(),hittable:button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})()};
    })()`);
    assert.equal(m.width,width);assert.equal(m.visualWidth,width);assert.equal(m.rootOverflow,0);assert.equal(m.auth,0);assert.equal(m.brokenImages,0);
    assert.equal(m.retired,0);assert.equal(m.primary.label,'Sign up');assert.ok(m.primary.hittable,JSON.stringify(m));
    cases.push(m);
    if(screenshotDir) await writeFile(join(screenshotDir,'layout-cases.json'),JSON.stringify(cases,null,2));
    if([1672,1280,768,390,320].includes(width)) await captureScreenshot(`home-${width}.png`);
  }
  assert.equal(new Set(cases.map(x=>`${x.width}x${x.height}`)).size,widths.length);
  assert.deepEqual(consoleErrors,[]);assert.deepEqual(runtimeErrors,[]);assert.deepEqual(networkErrors,[]);
  console.log(JSON.stringify({passed:true,cases:cases.length,passportAbsent:true,consoleErrors,runtimeErrors,networkErrors}));
} finally {
  if (chrome && chrome.exitCode === null) {
    if (cdp) await Promise.race([cdp.send('Browser.close').catch(() => {}), sleep(500)]);
    let started = Date.now();
    while (chrome.exitCode === null && Date.now() - started < 3000) await sleep(50);
    if (chrome.exitCode === null) {
      if (process.platform === "win32" && chrome.pid) await new Promise(resolve => execFile("taskkill.exe", ["/PID", String(chrome.pid), "/T", "/F"], () => resolve()));
      else chrome.kill("SIGTERM");
    }
    started = Date.now();
    while (chrome.exitCode === null && Date.now() - started < 5000) await sleep(50);
    assert.notEqual(chrome.exitCode, null, 'Owned homepage QA Chrome must exit.');
  }
  cdp?.close();
  if (previewServer) {
    await previewServer.close();
    if (previewPort) assert.ok(await waitForPortClosed(previewPort), `Owned Vite preview port ${previewPort} remained open after teardown.`);
  }
  await rm(profileDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
}
