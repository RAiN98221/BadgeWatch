// A small static file server for the demo page and the test pages, bound to this machine only.
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

/** Serves the files under `root`. Port 0 picks any free port. */
export async function startServer(root, port = 0) {
  const base = path.resolve(root);
  const server = http.createServer(async (request, response) => {
    let { pathname } = new URL(request.url, 'http://localhost');
    if (pathname === '/favicon.ico') {
      // Chrome asks for this on every page; these pages have none.
      response.writeHead(204).end();
      return;
    }
    if (pathname.endsWith('/')) pathname += 'index.html';
    try {
      const file = path.join(base, decodeURIComponent(pathname));
      if (!file.startsWith(base + path.sep)) {
        response.writeHead(403).end();
        return;
      }
      const body = await readFile(file);
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve));
  return {
    origin: `http://localhost:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
