#!/usr/bin/env node
/**
 * Minimal loopback static server for agent App tabs (path 2).
 * Usage: node serve-agent-app-static.mjs <port> <file-or-directory>
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.argv[2]);
const rootArg = process.argv[3];

if (!Number.isInteger(port) || port <= 0 || port > 65535 || !rootArg) {
  console.error(
    "usage: serve-agent-app-static.mjs <port> <file-or-directory>",
  );
  process.exit(2);
}

const root = path.resolve(rootArg);
let stat;
try {
  stat = fs.statSync(root);
} catch (error) {
  console.error(`cannot read path: ${root} (${error.message})`);
  process.exit(2);
}

const isFile = stat.isFile();
const isDir = stat.isDirectory();
if (!isFile && !isDir) {
  console.error(`path is not a file or directory: ${root}`);
  process.exit(2);
}

if (isDir && !fs.existsSync(path.join(root, "index.html"))) {
  console.error(`directory has no index.html: ${root}`);
  process.exit(2);
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".html":
    case ".htm":
      return "text/html; charset=utf-8";
    case ".js":
    case ".mjs":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".ico":
      return "image/x-icon";
    case ".woff2":
      return "font/woff2";
    case ".woff":
      return "font/woff";
    case ".txt":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

function resolveRequestPath(urlPath) {
  if (isFile) {
    return root;
  }
  const decoded = decodeURIComponent(urlPath.split("?")[0] ?? "/");
  const relative =
    decoded === "/" || decoded === ""
      ? "index.html"
      : decoded.replace(/^\/+/, "");
  const candidate = path.resolve(root, relative);
  if (!candidate.startsWith(root)) {
    return null;
  }
  return candidate;
}

const server = http.createServer((req, res) => {
  const target = resolveRequestPath(req.url ?? "/");
  if (!target) {
    res.writeHead(403, { "Cache-Control": "no-store" });
    res.end("Forbidden");
    return;
  }
  fs.readFile(target, (error, body) => {
    if (error) {
      if (isDir && (req.url === "/" || req.url === "")) {
        const indexPath = path.join(root, "index.html");
        fs.readFile(indexPath, (indexError, indexBody) => {
          if (indexError) {
            res.writeHead(404, { "Cache-Control": "no-store" });
            res.end("Not found");
            return;
          }
          res.writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          });
          res.end(indexBody);
        });
        return;
      }
      res.writeHead(404, { "Cache-Control": "no-store" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": contentTypeFor(target),
      "Cache-Control": "no-store",
    });
    res.end(body);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`serving ${root} at http://127.0.0.1:${port}/`);
});
