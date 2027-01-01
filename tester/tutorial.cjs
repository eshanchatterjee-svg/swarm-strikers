#!/usr/bin/env node
// Game tester: plays the tutorial the way people do and reports what goes wrong. See README.md in this folder.
//   node tutorial.cjs [--game ../index.html] [--course solo|def|off] [--rounds 5] [--persona careful,beginner] [--input touch,keys] [--nation 0,3] [--shots out] [--json out.json]
const fs = require('fs'), path = require('path'), { arg, list, serve, launch, open, shot: snap } = require('./lib.cjs');
const ROUNDS = +arg('rounds', 4), SHOTS = arg('shots', ''), ONLY = arg('lesson', '');
const COURSES = list('course', 'solo,def,off'), PERSONAS = list('persona', 'careful,beginner,letsgo,masher'), INPUTS = list('input', 'touch,keys'), NATIONS = list('nation', '0,3').map(Number);
const FPS = +arg('fps', 60), LIMIT = { tries: +arg('tries', 8), stuck: +arg('stuck', 40) };

async function play(browser, url, o) {
  const phone = o.input == 'touch', page = await open(browser, url, { size: phone ? 'phone' : 'desktop', seed: o.seed, sharp: !!SHOTS, store: { ssNation: o.nation }, scripts: ['player.js'] }), errors = page.errors;
  await page.click('#tutb'); await page.locator('#tutl button').nth(['solo', 'def', 'off'].indexOf(o.course)).click();
  await page.evaluate(o => __begin(o), { persona: o.persona, touch: phone });
  const shot = n => snap(page, SHOTS, `${o.course}-${o.input}-${n}`);
  if (ONLY) await page.evaluate(k => { while (lesson() && lesson().k != k) tutNext(); }, ONLY);
  for (let n = 0; n < 4000; n++) {
    const r = await page.evaluate(([dt, L, only, sh]) => { for (let i = 0; i < 240; i++) { __tick(dt); const r = __frame(dt, L); if (only && lesson() && lesson().k != only) return 'end'; if (r == 'end' || r && sh) return r; } return ''; }, [1 / FPS, LIMIT, ONLY, !!SHOTS]);
    if (r == 'end') break;
    if (r == 'card') { const i = await page.evaluate(() => tut.i + 1 + lesson().k); await shot(i + '-card'); await page.evaluate(([dt, L]) => { for (let i = 0; i < 80; i++) { __tick(dt); __frame(dt, L); } }, [1 / FPS, LIMIT]); await shot(i + '-play'); }
  }
  const rep = await page.evaluate(() => __report()); if (ONLY) rep.lessons = rep.lessons.filter(l => l.k == ONLY); await page.own.close(); return { ...o, ...rep, errors };
}
(async () => {
  const srv = await serve(), url = srv.url, jobs = [], out = [];
  for (const course of COURSES) for (const persona of PERSONAS) for (const input of INPUTS) for (const nation of NATIONS) for (let i = 0; i < ROUNDS; i++) jobs.push({ course, persona, input, nation, seed: 1 + i * 7919 + nation * 31 });
  const browser = await launch();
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
