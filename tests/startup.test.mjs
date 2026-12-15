import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { browserCommand, openBrowser } from "../scripts/open-browser.mjs";
import { startServer, parsePort } from "../scripts/serve.mjs";

test("browser launch uses platform argument arrays, no shell; rejects remote URLs", () => {
  assert.deepEqual(browserCommand("win32", "http://127.0.0.1:4177"), [
    "rundll32.exe",
    ["url.dll,FileProtocolHandler", "http://127.0.0.1:4177/"],
  ]);
  assert.deepEqual(browserCommand("darwin", "http://127.0.0.1:4180"), [
    "open",
    ["http://127.0.0.1:4180/"],
  ]);
  assert.deepEqual(browserCommand("linux", "http://127.0.0.1:4180"), [
    "xdg-open",
    ["http://127.0.0.1:4180/"],
  ]);
  for (const url of [
    "https://example.com",
    "file:///tmp/x",
    "http://127.0.0.1.evil:4177",
    "http://name:password@127.0.0.1:4177",
  ])
    assert.throws(() => browserCommand("win32", url));
  assert.throws(() => browserCommand("unknown", "http://127.0.0.1:4177"));
});
test("opener handles absent executable and unsuccessful process without shell or server crash", async () => {
  const mock = (event, code) => () => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit(event, code));
    return child;
  };
  await assert.rejects(
    openBrowser("http://127.0.0.1:4177", {
      spawnProcess: mock("error", new Error("not installed")),
    }),
    /not installed/,
  );
  await assert.rejects(
    openBrowser("http://127.0.0.1:4177", { spawnProcess: mock("exit", 1) }),
  );
  await openBrowser("http://127.0.0.1:4177", {
    spawnProcess: (cmd, args, opts) => {
      assert.equal(opts.shell, false);
      assert.equal(opts.windowsHide, true);
      return mock("exit", 0)();
    },
  });
});
test("PORT validation rejects malformed, out-of-range and injection strings", () => {
  assert.equal(parsePort(undefined), 4177);
  assert.equal(parsePort("4187"), 4187);
  for (const p of ["0", "-1", "65536", "1.5", "x", "4177; echo", ""])
    assert.throws(() => parsePort(p));
});
test("server is reachable before opening browser; requests do not reopen it; opt-out works", async (t) => {
  let calls = 0;
  const { server, url, opening } = await startServer({
    port: 0,
    log: () => {},
    launch: async (address) => {
      calls++;
      assert.equal((await fetch(address)).status, 200);
    },
  });
  t.after(() => server.close());
  await opening;
  assert.equal(calls, 1);
  const health = await (await fetch(url + "/__lavka_health")).json();
  assert.equal(health.app, "lavka-shop-game");
  assert.match(health.installation, /^[a-f0-9]{64}$/);
  assert.equal((await fetch(url)).status, 200);
  assert.equal(calls, 1);
  const head = await fetch(url, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await fetch(url, { method: "POST" })).status, 405);
  const second = await startServer({
    port: 0,
    open: false,
    log: () => {},
    launch: () => {
      throw new Error("must not launch");
    },
  });
  t.after(() => second.server.close());
  await second.opening;
});
test("busy port never opens browser; browser failure leaves a working server", async (t) => {
  const first = await startServer({ port: 0, open: false, log: () => {} });
  t.after(() => first.server.close());
  await assert.rejects(
    startServer({
      port: first.server.address().port,
      log: () => {},
      launch: () => {
        throw new Error("must not launch");
      },
    }),
    { code: "EADDRINUSE" },
  );
  let warning = "";
  const other = await startServer({
    port: 0,
    log: (m) => (warning += m),
    launch: () => Promise.reject(new Error("unavailable")),
  });
  t.after(() => other.server.close());
  await other.opening;
  assert.match(warning, /Откройте/);
  assert.equal((await fetch(other.url)).status, 200);
});
