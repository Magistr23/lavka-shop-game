import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openBrowser } from "./open-browser.mjs";
import { createHash } from "node:crypto";
const root = fileURLToPath(new URL("../dist/", import.meta.url));
const installation = createHash("sha256")
  .update(
    path.resolve(root).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase(),
  )
  .digest("hex");
export function parsePort(raw) {
  if (raw === undefined) return 4177;
  if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535)
    throw new Error("PORT должен быть целым числом от 1 до 65535.");
  return Number(raw);
}
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};
export async function startServer({
  port = 4177,
  open = true,
  launch = openBrowser,
  log = console.log,
} = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      if (!["GET", "HEAD"].includes(req.method)) {
        res.writeHead(405, { Allow: "GET, HEAD" });
        return res.end();
      }
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/__lavka_health") {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        return res.end(
          req.method === "HEAD"
            ? undefined
            : JSON.stringify({
                app: "lavka-shop-game",
                version: "1.2.0",
                installation,
              }),
        );
      }
      const file = path.resolve(
        root,
        "." +
          decodeURIComponent(
            url.pathname === "/" ? "/index.html" : url.pathname,
          ),
      );
      if (!file.startsWith(root) || !(await stat(file)).isFile())
        throw new Error("Not found");
      const data = await readFile(file);
      res.writeHead(200, {
        "Content-Type": mime[path.extname(file)] || "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
      });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Файл не найден");
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  log(`Лавка: ${url}`);
  const opening = open
    ? Promise.resolve()
        .then(() => launch(url))
        .catch(() =>
          log(`Браузер не открылся автоматически. Откройте ${url} вручную.`),
        )
    : Promise.resolve();
  return { server, url, opening };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    await startServer({
      port: parsePort(process.env.PORT),
      open:
        process.env.LAVKA_NO_OPEN !== "1" &&
        !process.argv.includes("--no-open"),
    });
  } catch (error) {
    console.error(
      error.code === "EADDRINUSE"
        ? "Порт уже занят. Остановите предыдущий запуск игры или задайте другой PORT. Браузер не открывался."
        : `Не удалось запустить игру: ${error.message}`,
    );
    process.exitCode = 1;
  }
}
