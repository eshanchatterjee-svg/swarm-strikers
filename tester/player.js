// The robot player. It runs inside the page, but only plays through real key presses, stick drags and button taps, and it sees the match
// a moment late, like a person does. Nothing here changes the game.
(() => {
  const PERSONAS = {
    // react = seconds behind the match, wobble = how far off their aim is (radians), rethink = seconds between steering changes
    careful:  { react: .22, wobble: .08, rethink: .12, tap: .08 },
    beginner: { react: .42, wobble: .3, rethink: .25, tap: .12 },
    // does what the card says, but lets go of the stick to press a button, as one-handed phone players do
    letsgo:   { react: .3, wobble: .15, rethink: .15, tap: .1, letsgo: true },
    // presses things at random, to look for places where a lesson can get stuck
    masher:   { react: .2, wobble: 3, rethink: .5, tap: .08, mash: true },
  };
  const rnd = (a, b) => a + __rand() * (b - a), hyp = Math.hypot;
  let me, touch, t, seen, down, stickOn, dir, dirAt, plan, busyTill, tryNo;
  const btn = c => document.querySelector('[data-k="' + c + '"]');
  const KEY = { J: 'KeyJ', K: 'KeyK', L: 'KeyL', S: 'Space' };
  const pe = (el, type, x, y, id) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
  function press(k) { if (down[k]) return; down[k] = 1;
    if (!touch) return key('keydown', KEY[k]);
    const b = btn(KEY[k]), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    // a button that is hidden or covered can't be pressed by a real thumb either
    if (!r.width || document.elementFromPoint(x, y) !== b) { log.blocked.add(k); return; } pe(b, 'pointerdown', x, y, 10); }
  function lift(k) { if (!down[k]) return; delete down[k]; touch ? pe(btn(KEY[k]), 'pointerup', 0, 0, 10) : key('keyup', KEY[k]); }
  const WAYS = { KeyD: 0, KeyA: 0, KeyS: 0, KeyW: 0 };
  function steer(d) {
    if (touch) { const s = document.getElementById('stick'), r = s.getBoundingClientRect(), x = r.left + 60, y = r.top + 60;
      if (!d) { if (stickOn) pe(s, 'pointerup', x, y, 11); stickOn = 0; return; }
      if (!stickOn) pe(s, 'pointerdown', x, y, 11); stickOn = 1; pe(s, 'pointermove', x + d[0] * 45, y + d[1] * 45, 11); return; }
    const w = d ? { KeyD: d[0] > .38, KeyA: d[0] < -.38, KeyS: d[1] > .38, KeyW: d[1] < -.38 } : {};
    for (const k in WAYS) if (!!w[k] != !!WAYS[k]) { WAYS[k] = w[k] ? 1 : 0; key(w[k] ? 'keydown' : 'keyup', k); } }
  const queue = [];                                   // [when, function]
  const at = (s, f) => queue.push([t + s, f]);
  const tap = (k, s = 0) => { at(s, () => press(k)); at(s + me.tap, () => lift(k)); };
  const hold = (k, len) => { press(k); at(len, () => lift(k)); };
  const wait = s => { busyTill = t + s; };
  let log;
  function look() { // what can be seen on the screen right now
    // people judge where a moving player will be by the time they react, but not perfectly
    const L = lesson(), q = me.react * .75, pl = p => ({ i: P.indexOf(p), x: p.x + p.vx * q, y: p.y + p.vy * q, t: p.t, gk: !!p.gk, stun: p.stun > 0, off: !!p.off, wu: p.wu > 0, air: p.ju > 0, z: p.z });
    return { at: t, k: L && L.k, me: pl(ctrl), all: P.map(pl), own: B.o ? P.indexOf(B.o) : -1, ball: { x: B.x + B.vx * q, y: B.y + B.vy * q, z: B.z }, sp: !!B.sp, spT: B.sp ? B.sp.t : -1,
      green: !!B.sp && B.sp.left < B.sp.win && !B.sp.tried, top: ctrl.ju > 0 && onTop(ctrl), line: tutLine(), full: power[0] >= 100, tackles: Math.floor(tk[0]),
      ring: L && L.ring, mark: L && L.marks ? tut.mark : -1, W, MID, tryNo }; }
  // where to run to: straight there, with this person's wobble
  let goal = null;
  const run = (x, y) => { goal = [x, y]; }, away = (s, q) => run(s.me.x + (s.me.x - q.x), s.me.y + (s.me.y - q.y) || s.me.y + 1), stop = () => { goal = null; };
  const D = (a, b) => hyp(a.x - b.x, a.y - b.y);
  const PLAY = {
    move: s => run(...s.ring),
    shoot: s => { run(s.W, s.MID); if (s.own == s.me.i && !plan.shot && s.me.x > plan.from) { plan.shot = 1; hold('K', plan.hold); } },
    special: s => { const f = s.all[11]; if (plan.shot) return; if (D(f, s.me) < 190 && t - plan.t0 < 2.5) run(s.me.x + (s.me.x - f.x), s.me.y - 120); else { plan.shot = 1; stop(); tap('S'); } },
    volley: s => { run(s.W, s.MID); if (s.own == s.me.i && !plan.shot) { plan.shot = 1; tap('L'); tap('K', me.react + rnd(.1, .5)); } },
    air: s => { run(s.W, s.MID); if (!plan.jump) { plan.jump = 1; tap('L'); } else if (/NOW/i.test(s.line) && !plan.shot) { plan.shot = 1; tap('S'); } else if (!s.me.air && plan.jump && t - plan.t0 > 2.5 && !plan.shot) { plan.jump = 0; plan.t0 = t; } },
    // run at them, jump about two steps away, press jump again, then run on after the ball
    flick: s => { const f = s.all[11], d = f.x - s.me.x;
      if (plan.jump) { if (s.own == s.me.i && !s.me.air && t - plan.jump > 1.6 && d > 0) plan.jump = 0; return s.own < 0 ? run(s.ball.x + 10, s.ball.y) : run(s.W, me.letsgo ? s.me.y : f.y); }
      run(s.W, f.y); if (d < plan.gap) { plan.jump = t; tap('L'); tap('L', plan.two); if (me.letsgo) { steer(null); wait(plan.two + me.react); } } },
    tackle: s => { const f = s.all[11]; run(f.x, f.y); if (D(f, s.me) < 62 && t > plan.next) { plan.next = t + .8; tap('K'); } },
    wind: s => PLAY.tackle(s),
    save: s => { stop(); if (s.green && !plan.shot) { plan.shot = 1; tap('K'); } },
    block: s => { hyp(s.ring[0] - s.me.x, s.ring[1] - s.me.y) > 16 ? run(...s.ring) : stop(); },
    live: s => { const o = s.all[s.own]; if (s.sp && s.spT) { if (s.green && t > plan.next) { plan.next = t + 9; tap('K'); } return; }
      if (s.own == s.me.i) { run(s.W, s.MID); const f = s.all[11]; if (s.full && D(f, s.me) > 150 && t > plan.next) { plan.next = t + 2; tap('S'); } else if (s.me.x > 1330 && t > plan.next) { plan.next = t + 1.2; hold('K', plan.hold); } }
      else if (o && o.t && !o.gk) PLAY.chaseBall(s, o); else run(s.ball.x, s.ball.y); },
    chaseBall: (s, o) => { run(o.x, o.y); if (D(o, s.me) < 62 && t > plan.next && s.tackles) { plan.next = t + .8; tap('K'); } },
    swap: s => { stop(); if (s.me.i != s.mark && t > plan.next) { plan.next = t + 1.2; tap('J'); } },
    choose: s => { const m = s.all[s.mark]; if (s.me.i == s.mark) return stop(); run(m.x, m.y); if (t > plan.next) { plan.next = t + 1.2; tap('J', .15); } },
    slide: s => PLAY.chaseBall(s, s.all[11]),
    // these say to change player first; then stand in the way and slide
    chase: s => { const o = s.all[s.own]; if (!plan.sw) { stop(); if (t > plan.next) { plan.sw = 1; plan.next = t + .7; tap('J'); } return; } if (o && o.t) PLAY.chaseBall(s, o); },
    follow: s => { const o = s.all[s.own]; if (/Run at/.test(s.line)) return run(s.all[11].x, s.all[11].y); if (!plan.sw) { stop(); if (t - plan.t0 > .1) { plan.sw = 1; tap('J', .15); wait(.35); } return; } if (o && o.t) PLAY.chaseBall(s, o); else run(s.ball.x, s.ball.y); },
    stop: s => { const o = s.all[s.own]; if (!o || !o.t || o.gk) return run(s.ball.x, s.ball.y); if (D(o, s.me) > 170 && t > plan.next) { stop(); plan.next = t + 1; tap('J', .15); wait(.3); return; } PLAY.chaseBall(s, o); },
    pass: s => { stop(); if (s.own == s.me.i && t > plan.next) { plan.next = t + 1; tap('J'); } },
    aim: s => { if (s.own != s.me.i) return stop(); const m = s.all[s.mark]; if (s.mark == s.me.i) return stop(); run(m.x, m.y); if (t > plan.next) { plan.next = t + 1.2; tap('J', .15); } },
    corner: s => { const dn = /down/.test(s.line); goal = null; plan.push = [.75, dn ? .66 : -.66]; if (!plan.shot && t - plan.t0 > .35) { plan.shot = 1; hold('K', plan.hold); } },
    give: s => { const passed = !/before they reach you/.test(s.line); if (!passed) { stop(); if (t > plan.next) { plan.next = t + 1; tap('J'); } return; } plan.push = null; run(s.W, s.MID);
      if (s.own == s.me.i && s.me.i != 5 && !plan.shot) { plan.shot = 1; hold('K', plan.hold); } },
    free: s => { const passed = !/to your free/.test(s.line); stop(); if (!passed) { if (t > plan.next) { plan.next = t + 1; tap('J'); } return; } if (s.own == s.me.i && s.me.i != 5 && t > plan.next) { plan.next = t + 2; tap('S'); } },
    score: s => { const o = s.own; if (o < 0) return run(s.ball.x, s.ball.y); if (o != s.me.i) return s.all[o].t ? PLAY.chaseBall(s, s.all[o]) : stop(); run(s.W, s.MID); const near = s.all.some(e => e.t && !e.gk && !e.stun && !e.off && D(e, s.me) < 130);
      if (near && t > plan.next) { plan.next = t + .8; tap('J'); } else if (s.me.x > 1150 && t > plan.next) { plan.next = t + 1.5; s.full ? tap('S') : hold('K', plan.hold); } },
  };
  function freshTry() { queue.length = 0; for (const k of Object.keys(down)) lift(k); steer(null); dir = null; busyTill = 0; goal = null; tryNo++; seen = [];
    plan = { t0: t, next: 0, hold: rnd(.2, .6), from: rnd(1380, 1450), gap: rnd(85, 150), two: rnd(.15, .4) }; plan.gap = Math.max(plan.gap, 60); }
  function act() {
    for (let i = 0; i < queue.length; i++) if (queue[i][0] <= t) { const f = queue.splice(i--, 1)[0][1]; f(); }
    seen.push(look()); while (seen.length > 1 && seen[1].at <= t - me.react) seen.shift(); const s = seen[0]; if (s.at > t - me.react) return;
    if (me.mash) { if (__rand() < .06) tap('JKLS'[Math.floor(__rand() * 4)]); if (t > (dirAt || 0)) { dirAt = t + me.rethink; const a = __rand() * 6.283; steer(__rand() < .3 ? null : [Math.cos(a), Math.sin(a)]); } return; }
    if (t < busyTill) return; (PLAY[s.k])(s);
    if (plan.push && !goal) return steer(plan.push); if (!goal) { steer(null); dirAt = 0; return; }
    if (t < dirAt) return; dirAt = t + me.rethink; const x = goal[0] - s.me.x, y = goal[1] - s.me.y, d = hyp(x, y); if (d < 6) return steer(null);
    const a = Math.atan2(y, x) + rnd(-me.wobble, me.wobble); const m = touch && s.k == 'block' ? Math.min(1, Math.max(.35, d / 50)) : 1; steer([Math.cos(a) * m, Math.sin(a) * m]); }
  // Play one whole course. Returns, for each lesson, every try: did it work, what the game said, and how long it took.
  window.__begin = (o) => { me = PERSONAS[o.persona]; touch = o.touch; t = 0; down = {}; stickOn = 0; seen = []; tryNo = 0; dirAt = 0; log = { lessons: [], blocked: new Set(), arena, events: [] }; __cur = null; freshTry(); };
  let __cur = null, started = 0, gone = null, cardT = 0;
  // one frame. Returns 'card' when a new lesson card opened, 'end' when the course is finished.
  window.__frame = (dt, limit) => { t += dt;
    if (!tut || !lesson()) return 'end';
    if (tut.card) { if (!__cur || __cur.i != tut.i) { __cur = { i: tut.i, k: lesson().k, h: lesson().h, tries: [] }; log.lessons.push(__cur); cardT = t; for (const k of Object.keys(down)) lift(k); steer(null); return 'card'; }
      if (t - cardT > .5) { document.getElementById('tutgo').click(); freshTry(); started = t; gone = null; } return ''; }
    if (tut.over) { if (gone != tut.over) { gone = tut.over; __cur.tries.push({ ok: tut.over.ok ? 1 : 0, why: tut.over.ok ? msg : tut.over.why, s: +(t - started).toFixed(1) }); steer(null); for (const k of Object.keys(down)) lift(k); queue.length = 0;
        if (!tut.over.ok && __cur.tries.length >= limit.tries) { __cur.skipped = 1; document.getElementById('tsk').click(); } } return ''; }
    if (gone) { gone = null; freshTry(); started = t; }
    if (t - started > limit.stuck) { const o = B.o; __cur.tries.push({ ok: 0, stuck: 1, why: 'STUCK: ' + tutLine(), s: limit.stuck, state: { own: o ? P.indexOf(o) : -1, ctrl: P.indexOf(ctrl), me: [ctrl.x | 0, ctrl.y | 0], ball: [B.x | 0, B.y | 0], sp: !!B.sp } }); __cur.skipped = 1; steer(null); document.getElementById('tsk').click(); return ''; }
    act(); return ''; };
  window.__report = () => ({ ...log, blocked: [...log.blocked], arena: PITCH[arena].n });
})();
