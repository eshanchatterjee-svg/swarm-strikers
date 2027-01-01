#!/usr/bin/env node
// Plays full matches: against the computer on every level, stadium and nation, the Swarm Cup, and two players on one laptop.
//   node matches.cjs [--only solo,cup,duo] [--rounds 1] [--shots out] [--json out.json]
const fs = require('fs'), { arg, list, serve, launch, open, shot, pool } = require('./lib.cjs'), ONLY = list('only', 'solo,cup,duo'), ROUNDS = +arg('rounds', 1), SHOTS = arg('shots', '');
const problems = [], note = (where, what) => problems.push(where + ': ' + what), sleep = ms => new Promise(r => setTimeout(r, ms));
async function run(page, who, skip, max = 420) { await page.evaluate(w => __match(w), who); for (let t = 0, n = 0; t < max; t += 10, n++) { const r = await page.evaluate(([s]) => __play(1 / 60, 600, s), [skip]); if (n == 3) await shot(page, SHOTS, page.label); if (r) return { ...await page.evaluate(() => __result()), end: r }; } return { ...await page.evaluate(() => __result()), end: 'never' }; }
const stadium = async (page, a) => { await page.evaluate(() => { for (let i = 0; i < 30; i++) __tick(1 / 60); }); const b = page.locator('#ars button').nth(a); await b.click(); await page.evaluate(() => { for (let i = 0; i < 30; i++) __tick(1 / 60); }); if (await page.locator('#argo').isVisible()) await page.click('#argo'); };
function check(name, r, page) { for (const k in r.bad) note(name, `${k} (${r.bad[k].n}x, first after ${r.bad[k].at}s at ${r.bad[k].score}: ${r.bad[k].first})`); if (r.end != 'end') note(name, 'the match never reached the result screen: ' + r.end); for (const e of new Set(page.errors)) note(name, 'game error: ' + e); page.errors.length = 0; }
const jobs = [];
if (ONLY.includes('solo')) for (let r = 0; r < ROUNDS; r++) for (let l = 1; l <= 5; l++) for (let a = 0; a < 4; a++) jobs.push({ kind: 'solo', l, a, n: (l * 3 + a * 5 + r) % 8, touch: (l + a + r) % 2, seed: l * 100 + a * 10 + r + 1 });
if (ONLY.includes('duo')) for (let r = 0; r < ROUNDS; r++) for (const team of [0, 1]) for (let a = 0; a < 4; a++) jobs.push({ kind: 'duo', team, a, l: 2 + r, seed: 900 + a + team * 10 + r * 100 });
if (ONLY.includes('cup')) for (let r = 0; r < ROUNDS + 1; r++) jobs.push({ kind: 'cup', l: r ? 4 : 1, n: (2 + r * 3) % 8, seed: 700 + r });
(async () => {
  const srv = await serve(), browser = await launch();
  const out = await pool(jobs, async j => {
    const name = j.kind == 'solo' ? `level ${j.l}, stadium ${j.a + 1}, nation ${j.n + 1}, ${j.touch ? 'touch' : 'keys'}` : j.kind == 'duo' ? `same laptop, ${j.team ? 'same team' : 'against each other'}, stadium ${j.a + 1}` : `cup on level ${j.l}`;
    const page = await open(browser, srv.url, { size: j.touch ? 'phone' : 'desktop', seed: j.seed, sharp: !!SHOTS, store: { ssLevel: j.l, ssNation: j.n || 0 }, scripts: ['striker.js'] }); page.label = [j.kind, j.team || '', j.l, j.a || 0].join('-'); let res = [];
    try {
      if (j.kind == 'solo') { await page.click('#solo'); await page.locator('#lvs button').nth(j.l - 1).click(); await page.locator('.nat').nth(j.n).click(); await stadium(page, j.a); res.push(await run(page, [[0, j.touch]], j.a % 2));
        const r = res[0]; check(name, r, page); if (r.arena != j.a) note(name, 'played at another stadium: ' + r.arena); if (r.level != j.l) note(name, 'played on another level: ' + r.level); if (r.score[0] == r.score[1]) note(name, 'ended level without a golden goal');
        const after = await page.evaluate(() => { for (let i = 0; i < 120; i++) __tick(1 / 60); dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' })); for (let i = 0; i < 10; i++) __tick(1 / 60); return { view, state, pl: stats.pl, w: stats.w, hold }; });
        if (after.pl != 1) note(name, 'the finished match was not counted towards kits'); if (after.w != (r.score[0] > r.score[1] ? 1 : 0)) note(name, 'the win was counted wrongly'); if (!(after.state == 'play' || after.view == 'arena' || after.view == 'home')) note(name, 'Enter after the match did nothing: ' + JSON.stringify(after)); }
      else if (j.kind == 'duo') { await page.click('#duob'); await page.locator('#duom button').nth(j.team).click(); await page.click('#duogo'); await stadium(page, j.a); res.push(await run(page, [[0, 0], [1, 0]], true)); check(name, res[0], page); }
      else { await page.click('#cupb'); await page.locator('#lvs button').nth(j.l - 1).click(); await page.locator('.nat').nth(j.n).click();
        for (let r = 0; r < 3; r++) { const v = await page.evaluate(() => view); if (v != 'cup') note(name, 'expected the bracket, got ' + v); if (!await page.locator('#cupgo').isVisible()) break; await page.click('#cupgo'); if (await page.evaluate(() => view) == 'arena') await stadium(page, r); const q = await run(page, [[0, 0]], true); res.push(q); check(name + ', round ' + (r + 1), q, page);
          const c = await page.evaluate(() => { for (let i = 0; i < 120; i++) __tick(1 / 60); dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' })); return { n: cup.res.length, mine: cup.res[cup.res.length > 3 ? 2 : 0] && cup.res.map(x => x[0]), text: document.getElementById('cupt').textContent }; });
          if (c.n < r + 1) note(name, 'round ' + (r + 1) + ' was not saved'); q.cup = c.text; if (SHOTS) await shot(page, SHOTS, 'cup-' + j.l + '-after-' + (r + 1)); if (q.score[0] < q.score[1]) break; } }
    } finally { await page.own.close(); } return { name, ...j, res };
  }); await browser.close(); srv.close();
  for (const r of out) { if (r.failed) note([r.kind, r.l, r.a].join(' '), 'tester: ' + r.failed); for (const q of r.res || []) console.log(`${r.name.padEnd(58)} ${q.score.join('-').padEnd(6)}${q.golden ? 'golden goal  ' : ''} ${q.specials} special shots, ${q.played}s of play${q.cup ? '. ' + q.cup : ''}`); }
  if (arg('json', '')) fs.writeFileSync(arg('json', ''), JSON.stringify(out));
  console.log(problems.length ? '\nPROBLEMS\n' + problems.join('\n') : '\nNo problems.'); process.exit(problems.length ? 1 : 0);
})();
