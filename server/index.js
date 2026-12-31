'use strict';
// 一个进程：发网页，也替网页去问 Claude。没有密钥也能开，网页会自动改用内置大脑
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { build, parse } = require('./prompt'), V = process.env, ROOT = path.join(__dirname, '..');
const MOCK = V.AI_PROVIDER === 'mock', READY = MOCK || !!V.ANTHROPIC_API_KEY, MODEL = V.CLAUDE_MODEL || 'claude-opus-5-6', brain = MOCK ? require('./mock') : READY ? require('./claude') : null;
const ACCESS = String(V.ACCESS_CODE || '').trim(), DAILY = +(V.AI_DAILY_CALLS || 1500), MAX = +(V.AI_CONCURRENCY || 8), PER_MIN = +(V.AI_PER_MINUTE || 40);

// 只发网页用得到的文件；服务器代码、测试、文档都不给看
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', webmanifest: 'application/manifest+json', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8' }, files = new Map();
(function scan(dir, deep) { for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) { const p = dir + e.name, ext = e.name.split('.').pop();
  if (e.isDirectory()) { if (deep || ['vendor', 'icons', 'art'].includes(e.name)) scan(p + '/', true); }
  else if (TYPE[ext] && !/^package/.test(e.name)) { const b = fs.readFileSync(path.join(ROOT, p)), zip = /^text|json/.test(TYPE[ext]); files.set('/' + p, { b, gz: zip && zlib.gzipSync(b), type: TYPE[ext], tag: '"' + crypto.createHash('sha1').update(b).digest('base64url') + '"' }); } } })('', false);
files.set('/', files.get('/index.html'));

const same = (a, b) => { const h = x => crypto.createHash('sha256').update(x).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
const ipOf = q => String(q.headers['x-forwarded-for'] || q.socket.remoteAddress).split(',')[0].trim();
const seen = new Map(); // 每个来源这一分钟问了几次、访问码错了几次
setInterval(() => { const now = Date.now(); for (const [k, x] of seen) if (now > x.end) seen.delete(k); }, 60e3).unref();
const count = (k, ms) => { const now = Date.now(); let x = seen.get(k); if (!x || now > x.end) seen.set(k, x = { n: 0, end: now + ms }); return x; };
let running = 0, day = '', stat = null;
function today() { const d = new Date().toISOString().slice(0, 10); if (d !== day) { day = d; stat = { calls: 0, err: 0, in: 0, out: 0 }; } return stat; }
const HTTP = { locked: 401, rate_limited: 429, daily: 429, bad_request: 400, off: 503 };

async function answer(req, res) {
  const send = (code, o) => { if (!res.writableEnded && !res.destroyed) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); } }, no = code => send(HTTP[code] || 502, { error: code });
  const ip = ipOf(req), origin = req.headers.origin;
  try { if (origin && new URL(origin).host !== req.headers.host) return no('bad_request'); } catch { return no('bad_request'); }
  if (!/^application\/json/.test(req.headers['content-type'] || '')) return no('bad_request');
  if (!READY) return no('off');
  if (ACCESS) { // 连错十次歇十分钟
    const w = count('w' + ip, 600e3); let code = ''; try { code = decodeURIComponent(req.headers['x-access'] || ''); } catch {}
    if (w.n >= 10) return no('locked'); if (!same(code, ACCESS)) { if (code) w.n++; return no('locked'); }
  }
  let body = '', q; try { for await (const c of req) { body += c; if (body.length > 20000) return no('bad_request'); } q = JSON.parse(body); if (q.kind === 'hello') return send(200, { ok: true }); q = build(q); } catch { return no('bad_request'); }
  const s = today(); if (s.calls >= DAILY) return no('daily');
  if (++count('q' + ip, 60e3).n > PER_MIN || running >= MAX) return no('rate_limited');
  const stop = new AbortController(); res.on('close', () => { if (!res.writableEnded) stop.abort(); });
  running++; s.calls++;
  try { const r = await brain.ask({ model: MODEL, signal: stop.signal, ...q }); s.in += r.in; s.out += r.out; send(200, q.json ? { data: parse(r.text) } : { text: r.text }); }
  catch (e) { if (e.code !== 'gone') { s.err++; console.error('[ai]', q.kind, e.code || '', String(e.cause?.message || e.message).slice(0, 300)); no(e.code || 'unavailable'); } }
  finally { running--; }
}

const server = http.createServer((q, s) => {
  const p = q.url.split('?')[0], json = o => { s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); s.end(JSON.stringify(o)); };
  if (p === '/api/ask' && q.method === 'POST') return void answer(q, s);
  if (q.method !== 'GET' && q.method !== 'HEAD') { s.writeHead(405); return s.end(); }
  if (p === '/health') return json({ ok: true });
  if (p === '/api/info') return json({ ai: READY, lock: READY && !!ACCESS });
  const f = files.get(p); if (!f) { s.writeHead(404); return s.end('404'); }
  const h = { 'content-type': f.type, etag: f.tag, 'cache-control': /^\/(vendor|icons)\//.test(p) ? 'public, max-age=604800' : 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'SAMEORIGIN', vary: 'accept-encoding' };
  if (q.headers['if-none-match'] === f.tag) { s.writeHead(304, h); return s.end(); }
  const gz = f.gz && /\bgzip\b/.test(q.headers['accept-encoding'] || ''); if (gz) h['content-encoding'] = 'gzip';
  s.writeHead(200, h); s.end(q.method === 'HEAD' ? undefined : gz ? f.gz : f.b);
});
setInterval(() => { if (stat?.calls) console.log('[ai]', day, JSON.stringify(stat)); }, 600e3).unref();
process.on('SIGTERM', () => { if (stat) console.log('[ai]', day, JSON.stringify(stat)); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); });
server.listen(+(V.PORT || 3000), () => console.log(`词联对抗 端口 ${server.address().port}，${MOCK ? '假 Claude' : READY ? 'Claude 已接上，模型 ' + MODEL : '没有密钥，网页用内置大脑'}${ACCESS ? '，要访问码' : ''}`));
