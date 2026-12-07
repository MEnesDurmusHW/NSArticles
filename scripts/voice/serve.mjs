// Kayıt ekranını yerel sunucuda açar: node scripts/voice/serve.mjs [tr|en]
// localhost güvenli bağlam sayıldığı için mikrofon ve klasör seçimi sorunsuz çalışır.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const root = fileURLToPath(new URL('../../', import.meta.url));
const lang = process.argv[2] === 'en' ? 'en' : 'tr';
const port = Number(process.env.PORT) || 8765;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.m4a': 'audio/mp4', '.json': 'application/json' };

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(root, path.endsWith('/') ? path + 'index.html' : path));
    const head = { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
    /* Safari ses/video için byte aralığı ister */
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : body.length - Number(m[2]);
      const end = m[1] && m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1;
      res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${body.length}`, 'Content-Length': end - start + 1 });
      res.end(body.subarray(start, end + 1));
      return;
    }
    res.writeHead(200, head);
    res.end(body);
  } catch {
    res.writeHead(404); res.end('404');
  }
}).listen(port, '127.0.0.1', () => {
  const url = `http://localhost:${port}/scripts/voice/recorder.html?lang=${lang}`;
  console.log(`Kayıt ekranı: ${url}\nDurdurmak için Ctrl+C.`);
  if (!process.argv.includes('--no-open')) execFile('open', ['-a', 'Google Chrome', url], err => { if (err) console.log('Chrome açılamadı, adresi elle aç.'); });
});
