import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

/** Only these folders are reachable from the network; `data/` never is. */
export function createServer({ app, root, tlsDir }) {
  const mounts = [['/shared/', path.join(root, 'shared')], ['/presets/', path.join(root, 'presets')], ['/', path.join(root, 'public')]];

  const onRequest = (req, res) => {
    let url;
    try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (url === '/api/health') {
      res.writeHead(200, { 'content-type': TYPES['.json'], 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, frames: app.loop.stats.frames, lateFrames: app.loop.stats.late, artnetPackets: app.output.frames,
        artnetError: app.output.problem, stations: app.clients.size }));
      return;
    }
    if (url === '/' || url === '/mobile' || url === '/mobile/') url = '/index.html';
    const [prefix, dir] = mounts.find(([p]) => url.startsWith(p));
    const file = path.join(dir, url.slice(prefix.length));
    if (!file.startsWith(dir + path.sep) || url.includes('\0')) { res.writeHead(404).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
  };

  const cert = path.join(tlsDir, 'cert.pem'); const key = path.join(tlsDir, 'key.pem');
  const secure = fs.existsSync(cert) && fs.existsSync(key);
  const server = secure ? https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, onRequest) : http.createServer(onRequest);

  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 4 * 1024 * 1024, perMessageDeflate: false,
    // Foreign web pages opened on a station must not be able to drive the lights.
    verifyClient: ({ req, origin }) => {
      if (!origin) return true; // audio helper, scripts
      try { return new URL(origin).host === req.headers.host; } catch { return false; }
    },
  });
  wss.on('connection', (ws, req) => app.connect(ws, req.socket.remoteAddress, new URL(req.url, 'http://x').searchParams.get('role') === 'mobile' ? 'mobile' : 'desk'));
  wss.on('error', () => {}); // reported through the http server
  return { server, secure };
}
