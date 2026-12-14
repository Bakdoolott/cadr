import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    host: { type: "string", default: "127.0.0.1" },
    port: { type: "string", default: "5173" },
  },
});
const port = Number(values.port);
const host = values.host;
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("Укажите порт от 1 до 65535.");
  process.exit(1);
}

const files = new Map([
  ["/", ["./index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["./index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["./styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["./app.js", "text/javascript; charset=utf-8"]],
  ["/photo.js", ["./photo.js", "text/javascript; charset=utf-8"]],
  ["/assets/demo.jpg", ["./assets/demo.jpg", "image/jpeg"]],
  ["/assets/logo.png", ["./assets/logo.png", "image/png"]],
  ["/assets/background.jpg", ["./assets/background.jpg", "image/jpeg"]],
  ["/assets/background.jpeg", ["./assets/background.jpeg", "image/jpeg"]],
  ["/assets/background.png", ["./assets/background.png", "image/png"]],
  ["/assets/background.webp", ["./assets/background.webp", "image/webp"]],
  ["/assets/LICENSE-demo.txt", ["./assets/LICENSE-demo.txt", "text/plain; charset=utf-8"]],
]);

const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' blob:",
  "font-src 'self' https://raw.githubusercontent.com/google/fonts/main/ofl/montserrat/Montserrat%5Bwght%5D.ttf",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const server = createServer(async (request, response) => {
  response.setHeader("Content-Security-Policy", csp);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "text/plain; charset=utf-8");

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end("Метод не поддерживается.");
    return;
  }

  const path = request.url.split("?", 1)[0];
  const file = files.get(path);
  if (!file) {
    response.writeHead(404).end("Страница не найдена.");
    return;
  }

  const [filename, type] = file;
  let body;
  try {
    body = await readFile(new URL(filename, import.meta.url));
  } catch (error) {
    if (error.code === "ENOENT") {
      response.writeHead(404).end("Файл не найден.");
      return;
    }
    response.writeHead(500).end("Не удалось прочитать файл.");
    return;
  }

  response.writeHead(200, { "Content-Type": type, "Content-Length": body.length });
  response.end(request.method === "HEAD" ? undefined : body);
});

server.on("error", (error) => {
  const message = error.code === "EADDRINUSE"
    ? `Порт ${port} занят. Укажите другой через --port.`
    : `Не удалось запустить сервер. ${error.message}`;
  console.error(message);
  process.exitCode = 1;
});

server.listen({ host, port }, () => {
  const address = host.includes(":") ? `[${host}]` : host;
  console.log(`Кадр запущен на http://${address}:${port}`);
});
