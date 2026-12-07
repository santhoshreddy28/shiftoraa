/* ==========================================================================
   Engine: a runnable implementation of the paper's formulation (Sections V-VI).
   Eq. numbers in comments refer to the paper.
   NOTE: the allocation solver is a seeded simulated-annealing + hill-climbing
   heuristic (the paper proposes integer programming). Data are synthetic.
   ========================================================================== */
(function (global) {
  'use strict';

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const SKILLS = ['Service', 'Bar', 'Kitchen', 'Events'];
  const EMPLOYERS = [
    { id: 'hotel', name: 'Grand Hotel', venue: 0 },
    { id: 'cafe', name: 'Café Aroma', venue: 1 },
    { id: 'kitchen', name: 'Harbor Kitchen', venue: 0.5 }
  ];
  const NAMES = ['Aarav', 'Maya', 'Liam', 'Sofia', 'Kenji', 'Amara', 'Noah', 'Priya',
    'Mateo', 'Zara', 'Ethan', 'Leila', 'Omar', 'Chloe', 'Ravi', 'Ines'];

  // jobs: req = {skill: [required proficiency r_jk, importance rho_jk]}
  const JOB_DEFS = [
    { id: 'J1', emp: 'hotel', role: 'Restaurant server', cert: null,
      req: { Service: [0.6, 0.7], Events: [0.3, 0.3] },
      pattern: [{ days: [0, 1, 2, 3], start: 17, end: 23, base: 13 }, { days: [4], start: 17, end: 23, base: 21 },
        { days: [5], start: 17, end: 23, base: 27 }, { days: [6], start: 17, end: 23, base: 19 }] },
    { id: 'J2', emp: 'hotel', role: 'Bartender', cert: 'alcohol',
      req: { Bar: [0.6, 0.7], Service: [0.4, 0.3] },
      pattern: [{ days: [3], start: 18, end: 23, base: 12 }, { days: [4], start: 18, end: 23, base: 18 },
        { days: [5], start: 18, end: 23, base: 24 }, { days: [6], start: 18, end: 23, base: 14 }] },
    { id: 'J3', emp: 'cafe', role: 'Barista & counter', cert: null,
      req: { Service: [0.5, 0.5], Bar: [0.3, 0.5] },
      pattern: [{ days: [0, 1, 2, 3, 4], start: 8, end: 14, base: 12 }, { days: [5], start: 8, end: 14, base: 17 },
        { days: [6], start: 8, end: 14, base: 15 }] },
    { id: 'J4', emp: 'hotel', role: 'Banquet staff', cert: null,
      req: { Events: [0.5, 0.6], Service: [0.4, 0.4] },
      pattern: [{ days: [4], start: 16, end: 22, base: 15 }, { days: [5], start: 12, end: 18, base: 26 },
        { days: [6], start: 12, end: 18, base: 20 }] },
    { id: 'J5', emp: 'kitchen', role: 'Kitchen helper', cert: 'food',
      req: { Kitchen: [0.5, 1.0] },
      pattern: [{ days: [0, 1], start: 11, end: 16, base: 10 }, { days: [2], start: 11, end: 16, base: 13 },
        { days: [3], start: 11, end: 16, base: 11 }, { days: [4], start: 11, end: 16, base: 16 },
        { days: [5], start: 11, end: 16, base: 15 }] }
  ];
  const KAPPA = 14; // labor standard: workload one staff member handles per shift

  const DEFAULT_PARAMS = {
    w: { S: 0.4, A: 0.3, L: 0.15, P: 0.15 },     // Eq. (3)
    reciprocal: false,                            // Eq. (8)
    q: 0.8,                                       // quantile in Eq. (1)
    gamma: 0.5,                                   // Eq. (18)
    cMinus: 3, cPlus: 1, oBar: 1,                 // Eqs. (12), (20)
    hday: 8, minRest: 8,                          // Eqs. (10), (14)
    exam: false, examFactor: 0.55,                // exam-week caps via H_iw^max
    alpha: [0.4, 0.25, 0.15, 0.2],                // Eq. (24)
    eps: 0.15                                     // tolerance for Eq. (19)
  };

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- scenario generation (synthetic data) ---------- */
  function makeScenario(seed, nStudents) {
    const rnd = mulberry32(seed * 7919 + 13);
    const pick = arr => arr[Math.floor(rnd() * arr.length)];
    const nS = nStudents || 16;

    // jobs & shifts
    const jobs = JOB_DEFS.map(j => Object.assign({}, j, { shiftIds: [] }));
    const shifts = [];
    jobs.forEach(j => {
      j.pattern.forEach(p => p.days.forEach(d => {
        const id = shifts.length;
        const hist = [];
        for (let w = 0; w < 8; w++) hist.push(p.base * (0.85 + 0.3 * rnd()) * (rnd() < 0.12 ? 1.5 : 1));
        const actual = p.base * (0.85 + 0.3 * rnd()) * (rnd() < 0.12 ? 1.5 : 1);
        shifts.push({ id, job: j.id, emp: j.emp, role: j.role, day: d, start: p.start, end: p.end,
          h: p.end - p.start, base: p.base, hist, actual, kappa: KAPPA });
        j.shiftIds.push(id);
      }));
      j.slots = new Set();
      j.shiftIds.forEach(id => {
        const s = shifts[id];
        for (let h = s.start; h < s.end; h++) j.slots.add(s.day * 24 + h);
      });
      j.weekendShare = j.shiftIds.filter(id => shifts[id].day >= 5).length / j.shiftIds.length;
      j.meanStart = j.shiftIds.reduce((a, id) => a + shifts[id].start, 0) / j.shiftIds.length;
    });

    // students
    const WINDOWS = [[6, 14], [6, 24], [12, 24], [10, 24], [16, 24], [6, 18], [6, 24]];
    const students = [];
    const names = NAMES.slice().sort(() => rnd() - 0.5);
    for (let i = 0; i < nS; i++) {
      const q = {};
      const strong = [pick(SKILLS)];
      if (rnd() < 0.55) strong.push(pick(SKILLS));
      SKILLS.forEach(k => { q[k] = strong.includes(k) ? 0.7 + 0.3 * rnd() : 0.15 + 0.5 * rnd(); });
      const avail = [];
      let daysFree = 0;
      for (let d = 0; d < 7; d++) {
        const free = rnd() < (d >= 4 ? 0.85 : 0.62);
        avail.push(free ? [pick(WINDOWS)] : []);
        if (free) daysFree++;
      }
      if (daysFree < 3) { avail[5] = [[9, 24]]; avail[6] = [[9, 24]]; }
      const slots = new Set();
      avail.forEach((ws, d) => ws.forEach(([a, b]) => { for (let h = a; h < b; h++) slots.add(d * 24 + h); }));
      const l1 = 0.2 + rnd() * 0.6, l2 = 0.1 + rnd() * 0.5, l3 = 0.1 + rnd() * 0.5;
      const ls = l1 + l2 + l3;
      students.push({
        id: i, name: names[i % names.length], q, avail, slots,
        certs: { food: rnd() < 0.6, alcohol: rnd() < 0.5 },
        travel: { hotel: 8 + Math.round(rnd() * 28), cafe: 8 + Math.round(rnd() * 28), kitchen: 8 + Math.round(rnd() * 28) },
        dmax: 32 + Math.round(rnd() * 14),
        hmax: pick([12, 14, 16, 18, 20]),
        u: { time: pick([0.33, 0.46, 0.72]) * 24, weekend: pick([0, 0.5, 1]), venue: pick([0, 0.5, 1]) },
        lambda: { time: l1 / ls, weekend: l2 / ls, venue: l3 / ls },
        qbar: 0.4 + 0.6 * rnd(),
        group: rnd() < 0.5 ? 'A' : 'B'   // audit group: stored separately, never a model feature
      });
    }
    return { seed, students, jobs, shifts, employers: EMPLOYERS };
  }

  /* ---------- derived quantities for given params ---------- */
  function quantile(arr, q) {
    const a = arr.slice().sort((x, y) => x - y);
    const pos = (a.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
    return a[lo] + (a[hi] - a[lo]) * (pos - lo);
  }

  function scoreParts(sc, st, job, P) {
    const emp = job.emp;
    // Eq. (4) skill compatibility
    let S = 0;
    const skillDetail = [];
    Object.keys(job.req).forEach(k => {
      const [r, rho] = job.req[k];
      const v = Math.min(1, st.q[k] / r);
      S += rho * v;
      skillDetail.push({ skill: k, have: st.q[k], need: r, rho, credit: v });
    });
    // Eq. (5) availability compatibility
    let hit = 0;
    job.slots.forEach(s => { if (st.slots.has(s)) hit++; });
    const A = hit / job.slots.size;
    // Eq. (6) location compatibility
    const d = st.travel[emp];
    const L = Math.max(0, 1 - d / st.dmax);
    // Eq. (7) preference compatibility
    const e = sc.employers.find(x => x.id === emp);
    const fv = { time: Math.abs(st.u.time - job.meanStart) / 24, weekend: Math.abs(st.u.weekend - job.weekendShare), venue: Math.abs(st.u.venue - e.venue) };
    const Pp = 1 - (st.lambda.time * fv.time + st.lambda.weekend * fv.weekend + st.lambda.venue * fv.venue);
    // hard gate E_ij
    const certOk = !job.cert || st.certs[job.cert];
    const travelOk = d <= st.dmax;
    const E = certOk && travelOk ? 1 : 0;
    const w = P.w;
    const M = E * (w.S * S + w.A * A + w.L * L + w.P * Pp);                         // Eq. (2)
    const MS = E * ((w.A * A + w.L * L + w.P * Pp) / (w.A + w.L + w.P || 1));
    const ME = E * ((w.S * S + w.A * A) / (w.S + w.A || 1));
    const MR = MS + ME > 0 ? 2 * MS * ME / (MS + ME) : 0;                           // Eq. (8)
    return { S, A, L, P: Pp, E, certOk, travelOk, d, M, MS, ME, MR, skillDetail, fv };
  }

  function derive(sc, P, opts) {
    opts = opts || {};
    const I = sc.students.length, N = sc.shifts.length;
    const D = { sc, P, I, N };
    // Eq. (1) headcount from quantile forecast
    D.yhat = sc.shifts.map(s => quantile(s.hist, P.q));
    D.R = opts.R ? opts.R.slice() : sc.shifts.map((s, k) => Math.max(1, Math.ceil(D.yhat[k] / s.kappa - 1e-9)));
    D.Rlast = sc.shifts.map(s => Math.max(1, Math.ceil(s.hist[s.hist.length - 1] / s.kappa - 1e-9)));
    D.Ract = sc.shifts.map(s => Math.max(1, Math.ceil(s.actual / s.kappa - 1e-9)));
    // job scores
    D.parts = sc.students.map(st => {
      const o = {};
      sc.jobs.forEach(j => { o[j.id] = scoreParts(sc, st, j, P); });
      return o;
    });
    D.omega = sc.students.map(st => 1 + P.gamma * (1 - st.qbar));                    // Eq. (18)
    D.hmaxWeek = sc.students.map(st => P.exam ? Math.ceil(st.hmax * P.examFactor) : st.hmax);
    // b_is * E_is
    D.allowed = new Uint8Array(I * N);
    D.m = new Float64Array(I * N);
    D.reason = [];
    for (let i = 0; i < I; i++) {
      const st = sc.students[i];
      for (let k = 0; k < N; k++) {
        const s = sc.shifts[k], pt = D.parts[i][s.job];
        const buf = pt.d / 60;
        let inWin = false;
        st.avail[s.day].forEach(([a, b]) => { if (s.start - buf >= a && s.end + buf <= b) inWin = true; });
        D.allowed[i * N + k] = (pt.E && inWin) ? 1 : 0;                              // Eq. (9)
        D.m[i * N + k] = P.reciprocal ? pt.MR : pt.M;
      }
    }
    // conflicts Omega (overlap or rest interval violated)  Eq. (10)
    D.conf = sc.shifts.map(() => []);
    for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
      const A = sc.shifts[a], B = sc.shifts[b];
      const sa = A.day * 24 + A.start, ea = A.day * 24 + A.end, sb = B.day * 24 + B.start, eb = B.day * 24 + B.end;
      const gap = sb >= ea ? sb - ea : (sa >= eb ? sa - eb : -1);
      if (gap < P.minRest) { D.conf[a].push(b); D.conf[b].push(a); }
    }
    // usable availability T_i
    D.T = sc.students.map((st, i) => {
      let hrs = 0;
      for (let k = 0; k < N; k++) if (D.allowed[i * N + k]) hrs += sc.shifts[k].h;
      return Math.min(hrs, D.hmaxWeek[i]);
    });
    // Q set for the equal-opportunity audit
    D.inQ = sc.students.map((st, i) => { for (let k = 0; k < N; k++) if (D.allowed[i * N + k]) return true; return false; });
    // normalisation bounds (analytic ideal / nadir; see UI note)
    let f2ideal = 0;
    for (let k = 0; k < N; k++) {
      const vals = [];
      for (let i = 0; i < I; i++) if (D.allowed[i * N + k]) vals.push(D.omega[i] * D.m[i * N + k]);
      vals.sort((x, y) => y - x);
      for (let t = 0; t < Math.min(D.R[k], vals.length); t++) f2ideal += vals[t];
    }
    const sumR = D.R.reduce((a, b) => a + b, 0);
    D.bounds = [
      [0, Math.max(1, P.cMinus * sumR)],
      [-f2ideal, 0],
      [0, 1],
      [0, Math.max(1, sumR)]
    ];
    return D;
  }

  /* ---------- evaluation ---------- */
  function evaluate(D, x, prev) {
    const { sc, I, N, P } = D;
    const cnt = new Array(N).fill(0), hrs = new Array(I).fill(0);
    let f2 = 0, assigned = 0, mSum = 0;
    for (let i = 0; i < I; i++) for (let k = 0; k < N; k++) if (x[i * N + k]) {
      cnt[k]++; hrs[i] += sc.shifts[k].h; f2 -= D.omega[i] * D.m[i * N + k]; assigned++; mSum += D.m[i * N + k];
    }
    let f1 = 0, gHours = 0, oHours = 0, gHead = 0, oHead = 0, covered = 0;
    for (let k = 0; k < N; k++) {
      const g = Math.max(0, D.R[k] - cnt[k]), o = Math.max(0, cnt[k] - D.R[k]);
      f1 += P.cMinus * g + P.cPlus * o; gHours += g * sc.shifts[k].h; oHours += o * sc.shifts[k].h;
      gHead += g; oHead += o; if (g === 0) covered++;
    }
    const hhat = hrs.map((h, i) => D.T[i] > 0 ? h / D.T[i] : null);
    const act = hhat.filter(v => v !== null);
    const hbar = act.length ? act.reduce((a, b) => a + b, 0) / act.length : 0;
    const delta = act.length ? Math.max(...act.map(v => Math.abs(v - hbar))) : 0;
    let changes = 0;
    if (prev) for (let c = 0; c < x.length; c++) if ((x[c] ? 1 : 0) !== (prev[c] ? 1 : 0)) changes++;
    // equal opportunity audit Eq. (19)
    const grp = {};
    sc.students.forEach((st, i) => {
      if (!D.inQ[i]) return;
      const g = st.group; grp[g] = grp[g] || { n: 0, got: 0 };
      grp[g].n++; if (hrs[i] > 0) grp[g].got++;
    });
    const rates = Object.keys(grp).map(g => grp[g].got / grp[g].n);
    const deo = rates.length > 1 ? Math.max(...rates) - Math.min(...rates) : 0;
    // violations
    const viol = [];
    for (let i = 0; i < I; i++) {
      const st = sc.students[i];
      for (let k = 0; k < N; k++) if (x[i * N + k]) {
        const s = sc.shifts[k];
        if (!D.allowed[i * N + k]) {
          const pt = D.parts[i][s.job];
          viol.push({ i, k, eq: pt.E ? 9 : 9, text: `${st.name} → ${DAYS[s.day]} ${s.role}: ${!pt.certOk ? 'missing mandatory credential' : (!pt.travelOk ? 'travel beyond limit' : 'outside declared availability')} (Eq. 9)` });
        }
        for (const k2 of D.conf[k]) if (k2 > k && x[i * N + k2]) {
          viol.push({ i, k, eq: 10, text: `${st.name}: ${DAYS[s.day]} ${s.role} conflicts with ${DAYS[sc.shifts[k2].day]} ${sc.shifts[k2].role} (overlap / rest, Eq. 10)` });
        }
      }
      if (hrs[i] > D.hmaxWeek[i] + 1e-9) viol.push({ i, eq: 13, text: `${st.name}: ${hrs[i]} h exceeds weekly cap ${D.hmaxWeek[i]} h (Eq. 13)` });
      for (let d = 0; d < 7; d++) {
        let dh = 0; for (let k = 0; k < N; k++) if (x[i * N + k] && sc.shifts[k].day === d) dh += sc.shifts[k].h;
        if (dh > P.hday + 1e-9) viol.push({ i, eq: 14, text: `${st.name}: ${dh} h on ${DAYS[d]} exceeds daily cap ${P.hday} h (Eq. 14)` });
      }
    }
    for (let k = 0; k < N; k++) if (cnt[k] - D.R[k] > P.oBar) viol.push({ k, eq: 12, text: `${DAYS[sc.shifts[k].day]} ${sc.shifts[k].role}: overstaffing beyond tolerance (Eq. 12)` });
    const f = [f1, f2, delta, changes];
    const nf = f.map((v, t) => { const [id, nd] = D.bounds[t]; return nd - id === 0 ? 0 : (v - id) / (nd - id); });
    const F = nf.reduce((a, v, t) => a + P.alpha[t] * v, 0);
    return { f, nf, F, cnt, hrs, hhat, hbar, delta, changes, assigned, avgMatch: assigned ? mSum / assigned : 0,
      gHours, oHours, gHead, oHead, covered, deo, groups: grp, viol, totalHours: hrs.reduce((a, b) => a + b, 0) };
  }

  /* ---------- solver (simulated annealing + hill climbing) ---------- */
  function solve(D, o) {
    o = o || {};
    const { sc, I, N, P } = D;
    const rnd = mulberry32((o.seed || 1) * 104729 + 7);
    const alpha = P.alpha;
    const banned = o.banned || new Set(), locked = o.locked || new Set();
    const prev = o.prev || null;               // Uint8Array published plan (x-bar)
    const x = new Uint8Array(I * N);
    const cnt = new Int16Array(N), hrs = new Float64Array(I), dh = new Float64Array(I * 7);
    let sumOM = 0, z = 0;
    const key = (i, k) => i * N + k;
    const prevAt = c => (prev ? prev[c] : 0);
    const flip = (c, i, k, on) => {
      const s = sc.shifts[k], sgn = on ? 1 : -1;
      x[c] = on ? 1 : 0; cnt[k] += sgn; hrs[i] += sgn * s.h; dh[i * 7 + s.day] += sgn * s.h;
      sumOM += sgn * D.omega[i] * D.m[c];
      if (prev) z += ((on ? 1 : 0) !== prevAt(c)) ? 1 : -1;
    };
    const canAdd = (i, k) => {
      const c = key(i, k), s = sc.shifts[k];
      if (!D.allowed[c] || banned.has(c)) return false;
      if (cnt[k] >= D.R[k] + P.oBar) return false;
      if (hrs[i] + s.h > D.hmaxWeek[i] + 1e-9) return false;
      if (dh[i * 7 + s.day] + s.h > P.hday + 1e-9) return false;
      const cf = D.conf[k];
      for (let t = 0; t < cf.length; t++) if (x[key(i, cf[t])]) return false;
      return true;
    };
    // init: published plan (minus infeasible), then forced assignments
    if (prev) for (let i = 0; i < I; i++) for (let k = 0; k < N; k++) if (prev[key(i, k)] && !banned.has(key(i, k)) && canAdd(i, k)) flip(key(i, k), i, k, true);
    locked.forEach(c => { if (!x[c]) { flip(c, Math.floor(c / N), c % N, true); } });
    if (prev) { z = 0; for (let c = 0; c < x.length; c++) if (x[c] !== prevAt(c)) z++; }
    const stateF = () => {
      let f1 = 0;
      for (let k = 0; k < N; k++) { const g = D.R[k] - cnt[k]; f1 += g > 0 ? P.cMinus * g : -P.cPlus * g; }
      let n = 0, sum = 0;
      for (let i = 0; i < I; i++) if (D.T[i] > 0) { n++; sum += hrs[i] / D.T[i]; }
      const mean = n ? sum / n : 0; let dl = 0;
      for (let i = 0; i < I; i++) if (D.T[i] > 0) dl = Math.max(dl, Math.abs(hrs[i] / D.T[i] - mean));
      const fv = [f1, -sumOM, dl, z], b = D.bounds;
      let F = 0;
      for (let t = 0; t < 4; t++) { const r = b[t][1] - b[t][0]; if (r) F += alpha[t] * (fv[t] - b[t][0]) / r; }
      return F;
    };
    // candidate cells
    const cells = [];
    for (let i = 0; i < I; i++) for (let k = 0; k < N; k++) if (D.allowed[key(i, k)] && !banned.has(key(i, k))) cells.push([i, k]);
    if (!cells.length) return { x, F: stateF() };
    let cur = stateF(), best = cur, bestX = x.slice();
    const iters = o.iters || 40000, T0 = 0.04, T1 = 0.0004;
    for (let it = 0; it < iters; it++) {
      const T = T0 * Math.pow(T1 / T0, it / iters);
      const [i, k] = cells[Math.floor(rnd() * cells.length)], c = key(i, k);
      let undo = null;
      if (x[c]) {
        if (locked.has(c)) continue;
        if (rnd() < 0.5) { flip(c, i, k, false); undo = () => flip(c, i, k, true); }
        else { // replace with another student on same shift
          const i2 = Math.floor(rnd() * I), c2 = key(i2, k);
          if (i2 === i || x[c2]) continue;
          flip(c, i, k, false);
          if (!canAdd(i2, k)) { flip(c, i, k, true); continue; }
          flip(c2, i2, k, true); undo = () => { flip(c2, i2, k, false); flip(c, i, k, true); };
        }
      } else {
        if (!canAdd(i, k)) continue;
        flip(c, i, k, true); undo = () => flip(c, i, k, false);
      }
      const nf = stateF(), d = nf - cur;
      if (d <= 0 || rnd() < Math.exp(-d / T)) { cur = nf; if (cur < best - 1e-12) { best = cur; bestX = x.slice(); } }
      else undo();
    }
    // restore best, then hill-climb polish
    for (let c = 0; c < x.length; c++) if (x[c] !== bestX[c]) flip(c, Math.floor(c / N), c % N, !!bestX[c]);
    cur = stateF();
    for (let pass = 0; pass < 6; pass++) {
      let improved = false;
      for (const [i, k] of cells) {
        const c = key(i, k);
        if (x[c]) {
          if (locked.has(c)) continue;
          flip(c, i, k, false); const nf = stateF();
          if (nf < cur - 1e-12) { cur = nf; improved = true; } else flip(c, i, k, true);
        } else if (canAdd(i, k)) {
          flip(c, i, k, true); const nf = stateF();
          if (nf < cur - 1e-12) { cur = nf; improved = true; } else flip(c, i, k, false);
        }
      }
      if (!improved) break;
    }
    return { x, F: cur };
  }

  /* ---------- explanations ---------- */
  function explain(D, i, k) {
    const { sc, P } = D, st = sc.students[i], s = sc.shifts[k], job = sc.jobs.find(j => j.id === s.job), pt = D.parts[i][s.job];
    const w = P.w, reasons = [];
    pt.skillDetail.forEach(d => reasons.push(`${d.skill}: proficiency ${d.have.toFixed(2)} vs required ${d.need.toFixed(2)} → ${(d.credit * 100).toFixed(0)}% credit (surplus earns nothing, Eq. 4)`));
    reasons.push(`Availability: covers ${(pt.A * 100).toFixed(0)}% of the job's required time slots (Eq. 5)`);
    reasons.push(`Location: ${pt.d} min travel against a ${st.dmax} min limit → ${pt.L.toFixed(2)} (Eq. 6)`);
    reasons.push(`Preferences: closeness to ideal timing, weekend share and venue style → ${pt.P.toFixed(2)} (Eq. 7)`);
    return { st, s, job, pt, w, reasons, contrib: [
      ['Skill', w.S, pt.S], ['Availability', w.A, pt.A], ['Location', w.L, pt.L], ['Preference', w.P, pt.P]
    ] };
  }

  /* ---------- hypothesis lab (H1–H4) ---------- */
  function normAlpha(a) { const s = a.reduce((x, y) => x + y, 0) || 1; return a.map(v => v / s); }
  function runLab(n, baseParams, progress, done) {
    const res = { h1: [], h2: [], h3: [], h4: [] };
    let t = 0;
    const step = () => {
      const seed = 1000 + t * 37;
      const sc = makeScenario(seed);
      const P0 = JSON.parse(JSON.stringify(baseParams)); P0.exam = false;
      const Pn = Object.assign({}, P0, { alpha: normAlpha([0.45, 0.25, 0.1, 0.0]) });
      // H1: quantile headcount vs repeat-last-week
      const Dq = derive(sc, Pn), Dl = derive(sc, Pn, { R: derive(sc, Pn).Rlast });
      const sq = solve(Dq, { seed: 1, iters: 20000 }), sl = solve(Dl, { seed: 1, iters: 20000 });
      const mis = x => { let m = 0; for (let k = 0; k < Dq.N; k++) { let c = 0; for (let i = 0; i < Dq.I; i++) c += x[i * Dq.N + k]; m += sc.shifts[k].h * Math.abs(Dq.Ract[k] - c); } return m; };
      res.h1.push({ q: mis(sq.x), last: mis(sl.x) });
      // H2: raise alpha3
      const Pa = Object.assign({}, P0, { alpha: normAlpha([0.4, 0.25, 0.0, 0.0]) }), Pb = Object.assign({}, P0, { alpha: normAlpha([0.4, 0.25, 0.7, 0.0]) });
      const Da = derive(sc, Pa), Db = derive(sc, Pb);
      const xa = solve(Da, { seed: 2, iters: 20000 }), xb = solve(Db, { seed: 2, iters: 20000 });
      const ea = evaluate(Da, xa.x), eb = evaluate(Db, xb.x);
      res.h2.push({ dLow: ea.delta, dHigh: eb.delta, cLow: ea.f[0], cHigh: eb.f[0] });
      // H3: raise alpha4, after two declines
      const P3 = Object.assign({}, P0, { alpha: normAlpha([0.4, 0.25, 0.1, 0.0]) });
      const D3 = derive(sc, P3), base = solve(D3, { seed: 3, iters: 20000 });
      const assigned = []; for (let c = 0; c < base.x.length; c++) if (base.x[c]) assigned.push(c);
      const rnd = mulberry32(seed + 5), ban = new Set();
      for (let q = 0; q < 2 && assigned.length; q++) ban.add(assigned.splice(Math.floor(rnd() * assigned.length), 1)[0]);
      const runStab = a4 => { const Pp = Object.assign({}, P0, { alpha: normAlpha([0.4, 0.25, 0.1, a4]) }); const Dp = derive(sc, Pp); const r = solve(Dp, { seed: 4, iters: 20000, prev: base.x, banned: ban }); return evaluate(Dp, r.x, base.x).changes; };
      res.h3.push({ low: runStab(0.0), high: runStab(0.5) });
      // H4: exam caps vs uniform caps
      const Pu = Object.assign({}, P0, { exam: false }), Pe = Object.assign({}, P0, { exam: true });
      const Du = derive(sc, Pu), De = derive(sc, Pe);
      const eu = evaluate(Du, solve(Du, { seed: 5, iters: 20000 }).x), ee = evaluate(De, solve(De, { seed: 5, iters: 20000 }).x);
      res.h4.push({ hu: eu.totalHours, he: ee.totalHours, gu: eu.gHours, ge: ee.gHours });
      t++;
      if (progress) progress(t / n);
      if (t < n) setTimeout(step, 0); else done(res);
    };
    setTimeout(step, 0);
  }

  const api = { DAYS, SKILLS, EMPLOYERS, JOB_DEFS, KAPPA, DEFAULT_PARAMS, makeScenario, derive, evaluate, solve, explain, quantile, runLab, normAlpha, mulberry32, clamp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else global.Engine = api;
})(typeof window !== 'undefined' ? window : globalThis);
