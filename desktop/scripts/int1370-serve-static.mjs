#!/usr/bin/env node
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || 18780);
const file = path.resolve(
  process.argv[3] || path.join(__dirname, "int1370-path1-page.html"),
);

const html = fs.readFileSync(file, "utf8");
const server = http.createServer((_req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(html);
});
server.listen(port, "127.0.0.1", () => {
  console.log(`serving ${file} at http://127.0.0.1:${port}/`);
});
