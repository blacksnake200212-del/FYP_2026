// TEST ONLY. Serves web_dashboard with made-up data so every page can be tried without a dam, an
// account, or the real Supabase project.
//   node tools/dashboard_mock/server.js      then open http://localhost:4100
//   Sign in with any email and the password: test-only
//   Options: ?level=88 (water level), ?offline (node stopped), ?silent (node never confirms commands)
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', 'web_dashboard');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml' };

http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  const file = name === '/mock_supabase.js' ? path.join(__dirname, 'mock_supabase.js') : path.join(ROOT, path.basename(name === '/' ? 'index.html' : name));
  fs.readFile(file, (err, body) => {
    const type = TYPES[path.extname(file)];
    if (err || !type) { res.writeHead(404); res.end('Not found'); return; }
    let out = body;
    if (file.endsWith('index.html')) {
      out = body.toString()
        .replace(/<script src="https:\/\/cdn[^"]*supabase-js[^"]*"><\/script>/, '<script src="/mock_supabase.js"></script>')
        .replace('<title>', '<title>[TEST DATA] ');
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(out);
  });
}).listen(Number(process.env.PORT) || 4100, '127.0.0.1', () => console.log('Dashboard with TEST DATA: http://localhost:4100'));
