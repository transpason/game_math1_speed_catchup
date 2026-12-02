// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 transpason
// このプログラムはフリーソフトウェアです。GNU一般公衆利用許諾書(GPL)バージョン3または
// それ以降のバージョンの条件で再配布・改変できます。無保証です。詳細は LICENSE を参照。
// おいつけ！: 追いつき算の計算・問題集・式の穴埋め・採点(DOMに依存しない純粋な関数だけを置く)
// 単位: 速さ m/分、時間 分、道のり m。時刻 t は「弟が家を出てからの分」で表す。
(function (root) {
  'use strict';

  const MINUS = '−'; // 表示用のマイナス記号

  // ---------- 乱数 ----------
  // seed を渡すと同じ並びになる乱数(テスト用)。渡さなければ Math.random。
  function makeRng(seed) {
    if (seed === undefined) return Math.random;
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let r = Math.imul(s ^ (s >>> 15), 1 | s);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    rng = rng || Math.random;
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- 基本の計算 ----------
  // p = { a: 弟の速さ, b: 兄の速さ, d: 兄が出発するまでの分 }
  function distOt(p, t) { return p.a * Math.max(0, t); }
  function distAn(p, t) { return p.b * Math.max(0, t - p.d); }
  // 追いつく時刻(弟の時計)。兄のほうが速くなければ null(追いつけない)
  function catchTime(p) { return p.b > p.a ? (p.b * p.d) / (p.b - p.a) : null; }

  // 道の表示の長さ(追いつく地点の約1.3倍を500m単位で切り上げ)
  function roadLength(D) { return Math.ceil((D * 1.3) / 500) * 500; }
  // グラフの時間軸の長さ(追いつく時刻の少しあとまで、5分単位)
  function timeLength(t) { return Math.ceil((t + 2) / 5) * 5; }

  // ---------- 基本モードの問題集 ----------
  const WALK = [50, 60, 70, 80, 90, 100];
  const BIKE = [150, 160, 180, 200, 210, 240, 250, 300];
  const LAG = [3, 4, 5, 6, 8, 9, 10, 12, 15];

  // 答え(追いつく時刻・兄が走る時間・家からの道のり)がきりのよい整数になる組み合わせだけを集める
  function buildPool() {
    const pool = [];
    for (const a of WALK) for (const b of BIKE) for (const d of LAG) {
      if ((b * d) % (b - a) !== 0) continue;
      const t = (b * d) / (b - a);
      const D = a * t;
      if (t > 30 || t - d < 2 || D % 100 !== 0 || D > 3000) continue;
      pool.push({ a, b, d, t, after: t - d, D });
    }
    return pool;
  }
  const POOL = buildPool();

  // 1回分(3問)。x は問題ごとに決める: 1問目は弟の時間、2問目は兄の時間、3問目はランダム。
  // 式の□は 1問目だけ1つ(時間差)、2・3問目は3つ。
  function makeRound(rng) {
    rng = rng || Math.random;
    const picked = [];
    for (const p of shuffle(POOL, rng)) {
      // 同じ速さの組み合わせは1回に1つまで(数字が変わったと感じられるように)
      if (picked.some((q) => q.a === p.a && q.b === p.b)) continue;
      picked.push(p);
      if (picked.length === 3) break;
    }
    const kinds = ['ot', 'an', rng() < 0.5 ? 'ot' : 'an'];
    return picked.map((p, i) => Object.assign({}, p, {
      kind: kinds[i],
      blanks: i === 0 ? ['d'] : ['a', 'b', 'd'],
    }));
  }

  // ---------- 式(穴埋め) ----------
  // 式をトークンの列で返す。{ blank: 'a' } は□、{ who } は色分け用(ot=弟, an=兄)。
  // kind 'ot'(x = 弟が家を出てからの時間):  a x = b (x − d)
  // kind 'an'(x = 兄が出発してからの時間):  a (x + d) = b x
  function equationTokens(p) {
    const B = (k) => (p.blanks.includes(k) ? { blank: k } : { text: String(p[k]) });
    if (p.kind === 'ot') {
      return [
        Object.assign(B('a'), { who: 'ot' }), { text: 'x', who: 'ot' },
        { text: ' = ' },
        Object.assign(B('b'), { who: 'an' }), { text: '(x ' + MINUS + ' ', who: 'an' }, Object.assign(B('d'), { who: 'an' }), { text: ')', who: 'an' },
      ];
    }
    return [
      Object.assign(B('a'), { who: 'ot' }), { text: '(x + ', who: 'ot' }, Object.assign(B('d'), { who: 'ot' }), { text: ')', who: 'ot' },
      { text: ' = ' },
      Object.assign(B('b'), { who: 'an' }), { text: 'x', who: 'an' },
    ];
  }

  // 正解を含む4つの候補(よくある間違いをもとに作る)
  function uniqueFill(correct, wrongs, rng) {
    const out = [correct];
    for (const w of wrongs) if (w > 0 && Number.isInteger(w) && !out.includes(w)) out.push(w);
    let k = 1;
    while (out.length < 4) {
      for (const c of [correct + k, correct - k]) if (c > 0 && !out.includes(c) && out.length < 4) out.push(c);
      k++;
    }
    return shuffle(out.slice(0, 4), rng);
  }
  function blankChoices(p, key, rng) {
    if (key === 'a') return uniqueFill(p.a, [p.b, p.d, p.b - p.a], rng);
    if (key === 'b') return uniqueFill(p.b, [p.a, p.b - p.a, p.d], rng);
    if (key === 'd') return uniqueFill(p.d, [p.a * p.d, p.t, p.after], rng);
    // 「出発時刻を決めろ」モードの式
    if (key === 'T') return uniqueFill(p.T, [p.L / p.b, p.d, p.T + p.d], rng);
    if (key === 'L') return uniqueFill(p.L, [p.b * p.T, p.a * p.d, p.L / 2], rng);
    throw new Error('unknown blank ' + key);
  }
  // answers: { key: 数 } → { key: true/false }
  function checkBlanks(p, answers) {
    const r = {};
    for (const k of p.blanks) r[k] = answers[k] === p[k];
    return r;
  }

  // 解(x の値)と、方程式を解く手順
  function solution(p) { return p.kind === 'ot' ? p.t : p.after; }
  function solveSteps(p) {
    const { a, b, d } = p;
    if (p.kind === 'ot') {
      return [
        `${a}x = ${b}(x ${MINUS} ${d})`,
        `${a}x = ${b}x ${MINUS} ${b * d}`,
        `${a}x ${MINUS} ${b}x = ${MINUS}${b * d}`,
        `${MINUS}${b - a}x = ${MINUS}${b * d}`,
        `x = ${p.t}`,
      ];
    }
    return [
      `${a}(x + ${d}) = ${b}x`,
      `${a}x + ${a * d} = ${b}x`,
      `${a}x ${MINUS} ${b}x = ${MINUS}${a * d}`,
      `${MINUS}${b - a}x = ${MINUS}${a * d}`,
      `x = ${p.after}`,
    ];
  }

  // ---------- 採点 ----------
  // 旗(予想した道のり m)が追いつく地点から道の長さの10%以内なら正解
  function judgeFlag(p, flagM, road) { return Math.abs(flagM - p.D) <= 0.1 * road; }

  // グラフの交点の読み取り。time は問題の x と同じ時計で答える。
  function judgeAnswer(p, time, dist) {
    const want = solution(p);
    const other = p.kind === 'ot' ? p.after : p.t;
    const timeOk = time === want;
    const distOk = dist === p.D;
    return { ok: timeOk && distOk, timeOk, distOk, otherClock: !timeOk && time === other };
  }

  // 差が縮む考え方での説明に使う数
  function gapFacts(p) {
    return { lead: p.a * p.d, close: p.b - p.a, after: (p.a * p.d) / (p.b - p.a) };
  }

  // ---------- おまけ: 追いつけない問題 ----------
  const BONUS = { a: 80, b: 70, d: 10, kind: 'ot', blanks: [] };
  const BONUS_CHOICES = ['10分後', '20分後', '70分後', '追いつけない'];
  const BONUS_ANSWER = 3;
  function bonusSteps() {
    return ['80x = 70(x ' + MINUS + ' 10)', '80x = 70x ' + MINUS + ' 700', '10x = ' + MINUS + '700', 'x = ' + MINUS + '70'];
  }

  // ---------- 「出発時刻を決めろ」モード ----------
  // 弟は家から L m 先の駅まで分速 a m で歩く(T = L ÷ a 分で着く)。兄は分速 b m の自転車。
  // 駅より手前で追いつくには、兄はおそくとも d = T − L ÷ b 分後に出ればよい。
  function buildChallengePool() {
    const pool = [];
    for (const a of WALK) for (const b of BIKE) {
      for (let L = 600; L <= 3000; L += 100) {
        if (L % a !== 0 || L % b !== 0) continue;
        const T = L / a, d = T - L / b;
        if (d < 3 || d > 20 || T > 40) continue;
        pool.push({ a, b, L, T, d, ride: L / b, blanks: ['b', 'T', 'L'] });
      }
    }
    return pool;
  }
  const CHALLENGE_POOL = buildChallengePool();
  function makeChallengeRound(rng) {
    rng = rng || Math.random;
    const picked = [];
    for (const p of shuffle(CHALLENGE_POOL, rng)) {
      if (picked.some((q) => q.a === p.a && q.b === p.b)) continue;
      picked.push(Object.assign({}, p, { t: p.T, D: p.L, after: p.d, kind: 'ot' }));
      if (picked.length === 3) break;
    }
    return picked;
  }
  // 兄の出発時刻 dChosen を試したときの結果
  function judgeDeparture(p, dChosen) {
    const q = { a: p.a, b: p.b, d: dChosen };
    const tc = catchTime(q);
    const caughtBefore = tc !== null && tc <= p.T + 1e-9;
    let verdict;
    if (dChosen === p.d) verdict = 'exact';
    else if (caughtBefore) verdict = 'early'; // 追いついたが、もっと遅く出ても間に合う
    else verdict = 'late';                    // 駅までに追いつけない
    return { verdict, catchT: tc, catchD: tc === null ? null : p.a * tc };
  }
  // 式: b (T − x) = L  (x = 兄が出発する時刻。兄が走る時間 T − x 分で駅まで L m 進む)
  function challengeTokens(p) {
    return [
      { blank: 'b', who: 'an' }, { text: '(', who: 'an' }, { blank: 'T', who: 'ot' }, { text: ' ' + MINUS + ' x)', who: 'an' },
      { text: ' = ' }, { blank: 'L', who: 'gap' },
    ];
  }
  function challengeSteps(p) {
    return [`${p.b}(${p.T} ${MINUS} x) = ${p.L}`, `${p.T} ${MINUS} x = ${p.ride}`, `x = ${p.T} ${MINUS} ${p.ride}`, `x = ${p.d}`];
  }

  const API = {
    MINUS, makeRng, shuffle,
    distOt, distAn, catchTime, roadLength, timeLength,
    POOL, buildPool, makeRound,
    equationTokens, blankChoices, checkBlanks, solution, solveSteps,
    judgeFlag, judgeAnswer, gapFacts,
    BONUS, BONUS_CHOICES, BONUS_ANSWER, bonusSteps,
    CHALLENGE_POOL, makeChallengeRound, judgeDeparture, challengeTokens, challengeSteps,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.Catchup = API;
})(typeof window !== 'undefined' ? window : this);
