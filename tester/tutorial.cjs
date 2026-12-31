#!/usr/bin/env node
// Game tester: plays the tutorial the way people do and reports what goes wrong. See README.md in this folder.
//   node tutorial.cjs [--game ../index.html] [--course solo|def|off] [--rounds 5] [--persona careful,beginner] [--input touch,keys] [--nation 0,3] [--shots out] [--json out.json]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'), http = require('http');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; }, list = (n, d) => arg(n, d).split(',');
const GAME = path.resolve(arg('game', path.join(__dirname, '..', 'index.html'))), ROUNDS = +arg('rounds', 4), SHOTS = arg('shots', ''), ONLY = arg('lesson', '');
const COURSES = list('course', 'solo,def,off'), PERSONAS = list('persona', 'careful,beginner,letsgo,masher'), INPUTS = list('input', 'touch,keys'), NATIONS = list('nation', '0,3').map(Number);
const FPS = +arg('fps', 60), LIMIT = { tries: +arg('tries', 8), stuck: +arg('stuck', 40) };
const need = m => { try { return require.resolve(m); } catch (e) { return null; } };
const three = arg('three', need('three') && path.join(path.dirname(need('three')), 'three.min.js'));
if (!three) { console.error('Run "npm install" in this folder first (three.js is missing).'); process.exit(2); }

// The page's clock and dice belong to the tester: a match runs as fast as the computer can, and the same seed gives the same match.
const before = seed => `(()=>{let a=${seed}>>>0;const mk=s=>()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
 Math.random=mk(a);window.__rand=mk(a^0x5bd1e995);let now=1000,q=[];performance.now=()=>now;window.requestAnimationFrame=f=>q.push(f);window.cancelAnimationFrame=()=>{};
 window.__tick=dt=>{now+=dt*1000;const l=q;q=[];for(const f of l)f(now)};Element.prototype.setPointerCapture=()=>{};window.__paint=false})()`;
const quiet = `;{const W=THREE.WebGLRenderer;THREE.WebGLRenderer=function(p){const r=new W(p),f=r.render;r.render=function(...a){if(window.__paint)return f.apply(r,a)};return r}}`;

async function play(browser, url, o) {
  const phone = o.input == 'touch', ctx = await browser.newContext(phone ? { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 } : { viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() == 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route('**/*', r => { const u = r.request().url(); if (/three\.min\.js/.test(u)) return r.fulfill({ contentType: 'text/javascript', body: fs.readFileSync(three, 'utf8') + quiet }); return u.startsWith(url) || u.startsWith('blob:') || u.startsWith('data:') ? r.continue() : r.abort(); });
  await page.addInitScript(before(o.seed)); await page.addInitScript(`try{localStorage.ssNation=${o.nation}}catch(e){}`); await page.addInitScript(fs.readFileSync(path.join(__dirname, 'player.js'), 'utf8'));
  await page.goto(url); await page.evaluate(() => { for (let i = 0; i < 5; i++) __tick(1 / 60); });
  await page.click('#tutb'); await page.locator('#tutl button').nth(['solo', 'def', 'off'].indexOf(o.course)).click();
  await page.evaluate(o => __begin(o), { persona: o.persona, touch: phone });
  const shot = async n => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.evaluate(() => { __paint = true; __tick(0); __paint = false; }); await page.screenshot({ path: path.join(SHOTS, `${o.course}-${o.input}-${n}.png`) }); };
  if (ONLY) await page.evaluate(k => { while (lesson() && lesson().k != k) tutNext(); }, ONLY);
  for (let n = 0; n < 4000; n++) {
    const r = await page.evaluate(([dt, L, only, sh]) => { for (let i = 0; i < 240; i++) { __tick(dt); const r = __frame(dt, L); if (only && lesson() && lesson().k != only) return 'end'; if (r == 'end' || r && sh) return r; } return ''; }, [1 / FPS, LIMIT, ONLY, !!SHOTS]);
    if (r == 'end') break;
    if (r == 'card') { const i = await page.evaluate(() => tut.i + 1 + lesson().k); await shot(i + '-card'); await page.evaluate(([dt, L]) => { for (let i = 0; i < 80; i++) { __tick(dt); __frame(dt, L); } }, [1 / FPS, LIMIT]); await shot(i + '-play'); }
  }
  const rep = await page.evaluate(() => __report()); if (ONLY) rep.lessons = rep.lessons.filter(l => l.k == ONLY); await ctx.close(); return { ...o, ...rep, errors };
}
(async () => {
  const srv = http.createServer((q, s) => { const f = q.url.split('?')[0] == '/' ? GAME : path.join(path.dirname(GAME), path.basename(q.url.split('?')[0])); fs.readFile(f, (e, b) => { s.writeHead(e ? 404 : 200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'application/octet-stream' }); s.end(e ? '' : b); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${srv.address().port}/`, jobs = [], out = [];
  for (const course of COURSES) for (const persona of PERSONAS) for (const input of INPUTS) for (const nation of NATIONS) for (let i = 0; i < ROUNDS; i++) jobs.push({ course, persona, input, nation, seed: 1 + i * 7919 + nation * 31 });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  await Promise.all(Array.from({ length: Math.min(+arg('workers', require('os').cpus().length), jobs.length) }, async () => { for (let j; j = jobs.shift();) try { out.push(await play(browser, url, j)); } catch (e) { out.push({ ...j, lessons: [], blocked: [], errors: ['Tester: ' + e.message.split('\n')[0]] }); } }));
  await browser.close(); srv.close();
  if (arg('json', '')) fs.writeFileSync(arg('json', ''), JSON.stringify(out));
  let bad = 0; const errs = {}, blocked = {};
  for (const r of out) { for (const e of r.errors) errs[e] = (errs[e] || 0) + 1; if (r.persona != 'masher') for (const b of r.blocked) blocked[r.course + ' ' + b] = 1; }
  for (const c of COURSES) { console.log(`\n${c}`); const ks = []; for (const r of out) if (r.course == c) for (const l of r.lessons) if (!ks.includes(l.k)) ks.push(l.k);
    for (const k of ks) for (const mash of [false, true]) { const L = out.filter(r => r.course == c && (r.persona == 'masher') == mash).flatMap(r => r.lessons).filter(l => l.k == k); if (!L.length) continue;
      const tries = L.flatMap(l => l.tries), first = L.filter(l => l.tries[0] && l.tries[0].ok).length, gave = L.filter(l => l.skipped && !l.tries.some(t => t.stuck)).length, stuck = L.filter(l => l.tries.some(t => t.stuck)).length, why = {};
      for (const t of tries) if (!t.ok) why[t.why] = (why[t.why] || 0) + 1; const w = Math.round(tries.filter(t => t.ok).length / Math.max(1, tries.length) * 100);
      const problem = stuck && !(mash && k == 'move') || // nobody finds the ring by pressing at random
        !mash && (gave || w < 60); if (problem) bad++;
      console.log(`${problem ? 'PROBLEM' : 'ok     '} ${(k + (mash ? ' (random presses)' : '')).padEnd(26)} first try ${String(Math.round(first / L.length * 100)).padStart(3)}%  tries that work ${String(w).padStart(3)}%  gave up ${gave}  stuck ${stuck}  of ${L.length}`);
      if (!mash || stuck) for (const [m, n] of Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 3)) if (!mash || /STUCK/.test(m)) console.log(`          ${n}x ${m}`); } }
  if (Object.keys(blocked).length) { bad++; console.log('\nButtons that were needed but hidden or covered: ' + Object.keys(blocked).join(', ')); }
  if (Object.keys(errs).length) { bad++; console.log('\nGame errors:'); for (const e in errs) console.log(`  ${errs[e]}x ${e}`); }
  console.log(bad ? `\n${bad} thing${bad > 1 ? 's' : ''} to look at.` : '\nEvery lesson can be finished.'); process.exit(bad ? 1 : 0);
})();
