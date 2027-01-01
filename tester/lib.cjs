// Shared by the testers: serves the game, opens it in a browser, and owns its clock and dice so that matches run fast and repeat exactly.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), http = require('http');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; }, list = (n, d) => arg(n, d).split(',');
const GAME = path.resolve(arg('game', path.join(__dirname, '..', 'index.html')));
const need = m => { try { return require.resolve(m); } catch (e) { return null; } }, three = arg('three', need('three') && path.join(path.dirname(need('three')), 'three.min.js'));
if (!three) { console.error('Run "npm install" in this folder first (three.js is missing).'); process.exit(2); }
// The page's clock and dice belong to the tester: a match runs as fast as the computer can, and the same seed gives the same match.
const clock = `let now=1000,q=[];performance.now=()=>now;window.requestAnimationFrame=f=>q.push(f);window.cancelAnimationFrame=()=>{};window.__tick=dt=>{now+=dt*1000;const l=q;q=[];for(const f of l)f(now)};`;
const before = (seed, real) => `(()=>{let a=${seed}>>>0;const mk=s=>()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
 ${real ? '' : 'Math.random=mk(a);'}window.__rand=mk(a^0x5bd1e995);${real ? '' : clock}Element.prototype.setPointerCapture=()=>{};window.__paint=false})()`;
const quiet = `;{const W=THREE.WebGLRenderer;THREE.WebGLRenderer=function(p){const r=new W(p),f=r.render;r.render=function(...a){if(window.__paint)return f.apply(r,a)};return r}}`;
const SIZES = { desktop: [1280, 720], laptop: [1366, 640], phone: [844, 390, 1], small: [667, 375, 1], upright: [390, 844, 1], tablet: [1024, 768, 1] };
async function serve() {
  const srv = http.createServer((q, s) => { const n = q.url.split('?')[0], f = n == '/' ? GAME : path.join(path.dirname(GAME), path.basename(n)); fs.readFile(f, (e, b) => { s.writeHead(e ? 404 : 200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); s.end(e ? '' : b); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => srv.close() }; }
const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
// o = { size, seed, real: keep the real clock, sharp: pictures at twice the size, store: saved settings, scripts: files to load, ctx: share a browser profile, query }
async function open(browser, url, o = {}) {
  const [width, height, touch] = SIZES[o.size || 'desktop'], ctx = o.ctx || await browser.newContext({ viewport: { width, height }, hasTouch: !!touch, isMobile: !!touch, deviceScaleFactor: o.sharp ? 2 : 1 });
  const page = await ctx.newPage(), errors = []; page.errors = errors; page.own = ctx;
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() == 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route('**/*', r => { const u = r.request().url(); if (/three\.min\.js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(three, 'utf8') + quiet }); return u.startsWith(url) || u.startsWith('blob:') || u.startsWith('data:') ? r.continue() : r.abort(); });
  await page.addInitScript(before(o.seed || 1, o.real)); if (o.store) await page.addInitScript(s => { try { for (const k in s) if (localStorage[k] == null) localStorage[k] = s[k]; } catch (e) {} }, o.store);
  for (const f of o.scripts || []) await page.addInitScript(fs.readFileSync(path.join(__dirname, f), 'utf8'));
  await page.goto(url + (o.query || '')); if (!o.real) await page.evaluate(() => { for (let i = 0; i < 5; i++) __tick(1 / 60); }); return page; }
async function shot(page, dir, name, real) { if (!dir) return; fs.mkdirSync(dir, { recursive: true }); await page.evaluate(real => { __paint = true; if (!real) { __tick(0); __paint = false; } }, real); if (real) { await page.waitForTimeout(300); } await page.screenshot({ path: path.join(dir, name + '.png') }); if (real) await page.evaluate(() => { __paint = false; }); }
// run jobs side by side, one per processor core unless told otherwise
async function pool(jobs, f, n = +arg('workers', require('os').cpus().length)) { const out = [], q = [...jobs]; await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { for (let j; j = q.shift();) try { out.push(await f(j)); } catch (e) { out.push({ ...j, failed: e.message.split('\n')[0] }); } })); return out; }
module.exports = { arg, list, serve, launch, open, shot, pool, SIZES };
