const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3456;
const ROOT_DIR = __dirname;
const DATA_FILE = path.join(ROOT_DIR, 'data', 'opm_data.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const BLOCKED_PATHS = new Set(['/server.js', '/start.bat', '/.gitignore']);

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload, null, 2));
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);

  if (urlPath === '/api/data' && req.method === 'GET') {
    fs.readFile(DATA_FILE, 'utf8', (err, content) => {
      if (err) {
        return sendJson(res, 500, { error: 'ไม่สามารถอ่านไฟล์ data/opm_data.json ได้', detail: err.message });
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(content);
    });
    return;
  }

  if (urlPath === '/api/data' && req.method === 'PUT') {
    let body = '';
    req.on('data', chunk => {
      body += chunk.toString();
      if (body.length > 5 * 1024 * 1024) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        if (!parsed.inventory || !Array.isArray(parsed.banners) || !Array.isArray(parsed.characters)) {
          return sendJson(res, 400, { error: 'รูปแบบข้อมูลไม่ถูกต้อง' });
        }
        parsed.meta = parsed.meta || {};
        parsed.meta.lastUpdated = new Date().toISOString().slice(0, 10);

        fs.writeFile(DATA_FILE, JSON.stringify(parsed, null, 2) + '\n', 'utf8', (err) => {
          if (err) return sendJson(res, 500, { error: 'บันทึกไฟล์ไม่สำเร็จ', detail: err.message });
          sendJson(res, 200, { ok: true, lastUpdated: parsed.meta.lastUpdated });
        });
      } catch (e) {
        sendJson(res, 400, { error: 'JSON ไม่ถูกต้อง', detail: e.message });
      }
    });
    return;
  }

  if (BLOCKED_PATHS.has(urlPath) || urlPath.startsWith('/.git')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const filePath = path.resolve(ROOT_DIR, relPath);
  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`==============================================`);
  console.log(`  OPM_Plan Server กำลังทำงานอยู่ที่:`);
  console.log(`  http://localhost:${PORT}`);
  console.log(`  ไฟล์ข้อมูล AI: data/opm_data.json`);
  console.log(`==============================================`);
});
