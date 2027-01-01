// The robot match player. Like player.js it plays only through keys or touch buttons and sees the match a moment late.
// It also watches the rules of the game itself: nothing may vanish, freeze or break.
(() => {
  const H = Math.hypot, R = () => __rand(), rnd = (a, b) => a + R() * (b - a);
  const key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
  const pe = (el, type, x, y, id) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }));
  function Bot(seat, touch, react = .2) {
    const down = {}, q = [], seen = []; let t = 0, next = 0, think = 0, stick = 0, wasDir = '', fl = 0;
    const two = () => !!(mp && mp.local), code = a => (two() ? KEYSETS[1][a][seat] : BIND[a][0]), CODE = { pass: 'KeyJ', shoot: 'KeyK', jump: 'KeyL', special: 'Space' };
    const el = a => document.querySelector('.t[data-k="' + CODE[a] + '"]');
    const press = a => { if (down[a]) return; down[a] = 1; if (!touch) return key('keydown', code(a)); const r = el(a).getBoundingClientRect(); pe(el(a), 'pointerdown', r.left + 20, r.top + 20, 20); };
    const lift = a => { if (!down[a]) return; delete down[a]; touch ? pe(el(a), 'pointerup', 0, 0, 20) : key('keyup', code(a)); };
    const tap = (a, s = 0, len = .08) => { q.push([t + s, () => press(a)], [t + s + len, () => lift(a)]); used[a] = (used[a] || 0) + 1; };
    const steer = (x, y) => { const m = H(x, y); if (m > 1) { x /= m; y /= m; }
      if (touch) { const s = document.getElementById('stick'), r = s.getBoundingClientRect(), X = r.left + 60, Y = r.top + 60; if (!m) { if (stick) pe(s, 'pointerup', X, Y, 21); stick = 0; return; } if (!stick) pe(s, 'pointerdown', X, Y, 21); stick = 1; pe(s, 'pointermove', X + x * 45, Y + y * 45, 21); return; }
      for (const [a, on] of [['right', x > .38], ['left', x < -.38], ['down', y > .38], ['up', y < -.38]]) on ? press(a) : lift(a); };
    const look = () => { const c = seat == cur ? ctrl : seats[seat].ctrl, f = p => ({ p, x: p.x + p.vx * react * .7, y: p.y + p.vy * react * .7, t: p.t, gk: p.gk, stun: p.stun > 0, wu: p.wu > 0, air: p.ju > 0, top: p.ju > 0 && onTop(p) }); return { at: t, me: f(c), all: P.map(f), o: B.o ? P.indexOf(B.o) : -1, b: { x: B.x + B.vx * react * .7, y: B.y + B.vy * react * .7 }, sp: B.sp ? { t: B.sp.t, green: B.sp.left < B.sp.win, sv: B.sp.sv } : null }; };
    this.release = () => { q.length = 0; for (const a in down) lift(a); steer(0, 0); };
    this.used = {}; const used = this.used;
    this.step = dt => { t += dt; for (let i = 0; i < q.length; i++) if (q[i][0] <= t) q.splice(i--, 1)[0][1]();
      seen.push(look()); while (seen.length > 1 && seen[1].at <= t - react) seen.shift(); const s = seen[0], me = s.me, side = me.t, dir = side ? -1 : 1, gx = side ? 0 : W, o = s.all[s.o], D = e => H(e.x - me.x, e.y - me.y);
      const go = (x, y) => { if (t < think) return; think = t + .1; const a = Math.atan2(y - me.y, x - me.x) + rnd(-.12, .12); H(x - me.x, y - me.y) < 8 ? steer(0, 0) : steer(Math.cos(a), Math.sin(a)); };
      if (s.sp) { if (s.sp.t != side && s.sp.green && t > next) { next = t + 2; tap('shoot'); } if (s.sp.t != side && !s.sp.sv) go(me.x, MID); return; }
      if (o && o.p == me.p) { const foes = s.all.filter(e => e.t != side && !e.gk && !e.stun), near = Math.min(...foes.map(D)), ahead = foes.some(e => D(e) < 125 && (e.x - me.x) * dir > 20), gap = Math.abs(gx - me.x), full = power[side] >= 100;
        if (me.air) { if (fl == 1 && t > next) { fl = 0; tap('jump'); next = t + .8; } else if (fl == 2 && me.top) { fl = 0; tap('special'); } else if (fl == 3 && me.top) { fl = 0; tap('shoot'); } return; }
        go(gx, gap < 500 ? MID : me.y + (MID - me.y) * .3); if (t < next) return;
        if (full && near > 130 && gap < 900) { if (R() < .3) { fl = 2; tap('jump'); } else tap('special'); next = t + 1.2; }
        else if (gap < 380) { if (R() < .2) { fl = 3; tap('jump'); } else { steer(dir, R() < .5 ? .7 : -.7); think = t + .5; tap('shoot', .05, rnd(.15, .5)); } next = t + 1; }
        else if (ahead && R() < .35) { fl = 1; tap('jump'); next = t + .2; } else if (near < 100) { tap('pass'); next = t + .9; } return; }
      fl = 0; if (o && o.t == side && o.gk) { steer(dir, rnd(-.6, .6)); if (t > next) { next = t + 1; tap('pass', .1); } return; }
      if (o && o.t == side) { go(me.x + dir * 60, me.y); return; }
      if (o && o.gk) { go(W / 2, me.y); return; }
      const g = o || s.b; go(g.x, g.y); if (t < next) return;
      if (o && D(o) < 62 && tk[side] >= 1) { tap('shoot'); next = t + .7; } else if (D(g) > 260) { steer(0, 0); think = t + .2; tap('pass', .1); next = t + 1; } }; }
  // ---- watching the rules ----
  let W0, bad, last;
  const report = (k, d) => { if (!bad[k]) bad[k] = { n: 0, first: d, at: Math.round(120 - time), score: score.join('-') }; bad[k].n++; };
  window.__watch = () => { bad = {}; W0 = { loose: 0, own: 0, o: null, goal: 0, lie: new Map(), frames: 0, goals: 0, sp: 0, play: 0, still: 0, bx: 0, by: 0 }; last = { score: [...score], state, time }; };
  window.__rules = dt => { const w = W0; w.frames++;
    P.forEach((p, i) => { for (const k of ['x', 'y', 'z', 'vx', 'vy']) if (!isFinite(p[k])) report('a player has no position', i + ' ' + k); if (p.x < -60 || p.x > W + 60 || p.y < -10 || p.y > H0 + 10) report('a player left the pitch', [i, p.x | 0, p.y | 0].join()); if (p.z > 400) report('a player flew away', i); });
    if (!isFinite(B.x + B.y + B.z)) report('the ball has no position'); if (state == 'play' && (B.x < -60 || B.x > W + 60 || B.y < -5 || B.y > H0 + 5)) report('the ball left the pitch', [B.x | 0, B.y | 0].join());
    if (!P.includes(ctrl)) report('nobody is being controlled'); if (ctrl.gk) report('the keeper is being controlled'); if (power.some(v => !(v >= 0 && v <= 100))) report('power bar out of range', power.join()); if (tk.some(v => !(v >= 0 && v <= 3.001))) report('tackles out of range', tk.join());
    if (state == 'play' && !paused && !cut && !(kick > 0)) { w.play += dt; w.loose = B.o || B.sp ? 0 : w.loose + dt; if (w.loose > 8) { report('nobody picks up a loose ball for 8 seconds', [B.x | 0, B.y | 0, B.z | 0].join()); w.loose = -99; }
      if (B.o && B.o == w.o) { w.own += dt; if (w.own > (B.o.gk ? 8 : 25)) { report(B.o.gk ? 'a keeper never lets go of the ball' : 'one player keeps the ball for 25 seconds', P.indexOf(B.o) + ' at ' + (B.x | 0) + ',' + (B.y | 0)); w.own = -99; } } else { w.o = B.o; w.own = 0; }
      w.still = H(B.x - w.bx, B.y - w.by) < 3 ? w.still + dt : 0; w.bx = B.x; w.by = B.y; if (w.still > 9) { report('the ball does not move for 9 seconds', [B.x | 0, B.y | 0, P.indexOf(B.o)].join()); w.still = -99; }
      if (B.sp && !w.was) w.sp++; w.was = !!B.sp;
      for (const p of P) { const s = p.stun > 0 ? (w.lie.get(p) || 0) + dt : 0; w.lie.set(p, s); if (s > 8) { report('a player never gets up', P.indexOf(p)); w.lie.set(p, -99); } } }
    if (state == 'goal' || state == 'replay') { w.goal += dt; if (w.goal > 40) { report('the goal celebration never ends', state); w.goal = -99; } } else w.goal = 0;
    const d = [score[0] - last.score[0], score[1] - last.score[1]]; if (d[0] || d[1]) { if (state != 'play' || last.state == 'goal') { w.goals++; if (d[0] + d[1] != 1 || d[0] < 0 || d[1] < 0) report('the score jumped', last.score + ' to ' + score); } last.score = [...score]; }
    last.state = state; };
  const H0 = 900; let bots = [];
  // who = [[seat, touch]]. Plays until the match ends or time runs out. Returns '' while going on.
  window.__match = who => { bots = who.map(([s, t]) => new Bot(s, t)); __watch(); };
  window.__bots = () => bots;
  window.__play = (dt, n, skip) => { for (let i = 0; i < n; i++) { __tick(dt); if (state == 'end') { bots.forEach(b => b.release()); return 'end'; } if (state == 'title') return 'title'; __rules(dt); if (state == 'play' && !paused && !(kick > 0)) for (const b of bots) b.step(dt); else if (skip && (state == 'goal' || state == 'replay') && R() < .01) { key('keydown', 'Enter'); key('keyup', 'Enter'); } } return ''; };
  window.__result = () => ({ bad, score: [...score], golden, arena, level: lvNow(), home, rival, goals: W0.goals, specials: W0.sp, played: Math.round(W0.play), used: bots.map(b => b.used) });
})();
