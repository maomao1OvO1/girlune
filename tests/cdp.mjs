// Minimal Chrome DevTools Protocol driver for Girlune browser tests (no npm deps).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import net from "node:net";

// Use CHROME_PATH when set; otherwise look in common Chrome/Edge locations.
const CHROME = process.env.CHROME_PATH || [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser"
].find((candidate) => existsSync(candidate)) || "google-chrome";

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

export async function launchChrome(profileDir, downloadDir) {
  mkdirSync(profileDir, { recursive: true });
  if (downloadDir) mkdirSync(downloadDir, { recursive: true });
  const port = await freePort();
  const args = [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-color-profile=srgb",
    "--window-size=1440,1000",
    "about:blank"
  ];
  const child = spawn(CHROME, args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => { stderr += d.toString(); });
  let targets = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      targets = await r.json();
      if (targets.some((t) => t.type === "page")) break;
    } catch (err) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  const page = targets && targets.find((t) => t.type === "page");
  if (!page) { child.kill(); throw new Error("Chrome page target not available. " + stderr.slice(0, 500)); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = (e) => reject(new Error("ws error: " + (e.message || "unknown")));
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error.data || "")})`));
      else p.resolve(msg.result);
    } else if (msg.method) {
      const arr = listeners.get(msg.method) || [];
      for (const fn of arr) { try { fn(msg.params); } catch (e) { /* listener */ } }
      if (msg.method === "Inspector.targetCrashed") crashed = true;
    }
  };
  let crashed = false;
  let loadCount = 0;
  on("Page.loadEventFired", () => { loadCount++; });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  function on(method, fn) {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  }

  const client = {
    send, on,
    child,
    events: { exceptions: [], consoleErrors: [], logErrors: [] },
    async init() {
      await send("Page.enable");
      await send("Runtime.enable");
      await send("Log.enable");
      await send("Network.enable");
      try { if (downloadDir) await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloadDir }); } catch (e) {}
      on("Runtime.exceptionThrown", (p) => {
        client.events.exceptions.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text);
      });
      on("Runtime.consoleAPICalled", (p) => {
        if (p.type === "error" || p.type === "assert") client.events.consoleErrors.push(p.args.map((a) => a.value || a.description || "").join(" "));
      });
      on("Log.entryAdded", (p) => {
        if (p.entry.level === "error") client.events.logErrors.push(p.entry.text + " " + (p.entry.url || ""));
      });
      return this;
    },
    async eval(expression) {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) {
        throw new Error("Eval failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\nExpression: " + expression.slice(0, 200));
      }
      return r.result.value;
    },
    async viewport(width, height, mobile, deviceScaleFactor = 1) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile, screenWidth: width, screenHeight: height });
      await send("Emulation.setTouchEmulationEnabled", { enabled: !!mobile });
    },
    async goto(url) {
      const before = loadCount;
      await send("Page.navigate", { url });
      const start = Date.now();
      while (loadCount <= before && Date.now() - start < 6000) await new Promise((r) => setTimeout(r, 40));
      await this.waitFor("document.readyState === 'complete' && !!document.getElementById('app')");
      await new Promise((r) => setTimeout(r, 180));
    },
    async reload() {
      const before = loadCount;
      await send("Page.reload", { ignoreCache: true });
      const start = Date.now();
      while (loadCount <= before && Date.now() - start < 6000) await new Promise((r) => setTimeout(r, 40));
      await this.waitFor("document.readyState === 'complete' && !!document.getElementById('app')");
      await new Promise((r) => setTimeout(r, 180));
    },
    async waitFor(expression, timeout = 6000) {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          const v = await this.eval(`Boolean(${expression})`);
          if (v) return true;
        } catch (e) { /* navigating */ }
        await new Promise((r) => setTimeout(r, 60));
      }
      throw new Error("waitFor timeout: " + expression);
    },
    async screenshot(file, opts = {}) {
      const r = await send("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false, ...opts });
      writeFileSync(file, Buffer.from(r.data, "base64"));
      return file;
    },
    async click(selector) {
      const ok = await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; if (el.disabled) return 'disabled'; el.click(); return true; })()`);
      if (ok !== true) throw new Error(`Click failed for ${selector}: ${JSON.stringify(ok)}`);
      await new Promise((r) => setTimeout(r, 40));
    },
    async text(selector) {
      return this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.innerText.replace(/\\s+/g, ' ').trim() : ''; })()`);
    },
    async close() {
      try { ws.close(); } catch (e) {}
      try { child.kill(); } catch (e) {}
    }
  };
  return client;
}
