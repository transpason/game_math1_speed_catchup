// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 transpason
// このプログラムはフリーソフトウェアです。GNU一般公衆利用許諾書(GPL)バージョン3または
// それ以降のバージョンの条件で再配布・改変できます。無保証です。詳細は LICENSE を参照。
// 実行: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/catchup.js');

const EX = { a: 80, b: 240, d: 10, t: 15, after: 5, D: 1200 }; // 設計書の例

// 式のトークン列に数を入れて、左辺と右辺を x の関数として計算する
function evalSides(tokens, p, x) {
  const src = tokens.map((tk) => (tk.blank ? String(p[tk.blank]) : tk.text)).join('')
    .replace(/−/g, '-').replace(/(\d)\s*x/g, '$1*x').replace(/(\d)\s*\(/g, '$1*(');
  const [l, r] = src.split('=');
  return [Function('x', `return ${l};`)(x), Function('x', `return ${r};`)(x)];
}

test('設計書の例: 弟80m/分・兄240m/分・10分差 → 弟が出て15分後、家から1200m', () => {
  assert.equal(C.catchTime(EX), 15);
  assert.equal(C.distOt(EX, 15), 1200);
  assert.equal(C.distAn(EX, 15), 1200);
  assert.equal(C.distAn(EX, 8), 0); // 出発前は家にいる
});

test('兄のほうが速くなければ追いつかない', () => {
  assert.equal(C.catchTime({ a: 80, b: 70, d: 10 }), null);
  assert.equal(C.catchTime({ a: 80, b: 80, d: 10 }), null);
});

test('問題集: 答えはすべてきりのよい整数で、追いつく地点で2人の道のりが等しい', () => {
  assert.ok(C.POOL.length >= 30);
  for (const p of C.POOL) {
    assert.ok(Number.isInteger(p.t) && Number.isInteger(p.after) && p.D % 100 === 0, JSON.stringify(p));
    assert.equal(C.catchTime(p), p.t);
    assert.equal(C.distOt(p, p.t), C.distAn(p, p.t));
    assert.ok(p.D <= C.roadLength(p.D) * 0.8, '追いつく地点は道の表示の中に収まる');
    assert.ok(p.t <= C.timeLength(p.t) - 2);
  }
});

test('1回分: 3問で、x は 弟→兄→どちらか、□は1つ→3つ→3つ', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const r = C.makeRound(C.makeRng(seed));
    assert.equal(r.length, 3);
    assert.equal(r[0].kind, 'ot');
    assert.equal(r[1].kind, 'an');
    assert.ok(['ot', 'an'].includes(r[2].kind));
    assert.deepEqual(r[0].blanks, ['d']);
    assert.deepEqual(r[1].blanks, ['a', 'b', 'd']);
    const pairs = new Set(r.map((p) => `${p.a}-${p.b}`));
    assert.equal(pairs.size, 3, '同じ速さの組み合わせは出ない');
  }
});

test('式: 弟の時間の型も兄の時間の型も、解を入れると左辺 = 右辺(解以外では等しくない)', () => {
  for (const base of C.POOL) {
    for (const kind of ['ot', 'an']) {
      const p = Object.assign({}, base, { kind, blanks: ['a', 'b', 'd'] });
      const tokens = C.equationTokens(p);
      const x = C.solution(p);
      const [l, r] = evalSides(tokens, p, x);
      assert.equal(l, r, `${kind} ${JSON.stringify(base)}`);
      const [l2, r2] = evalSides(tokens, p, x + 1);
      assert.notEqual(l2, r2);
      // 方程式を解く手順の最後は解
      assert.equal(C.solveSteps(p).at(-1), `x = ${x}`);
    }
  }
});

test('式の型: 弟の時間なら 80x = 240(x − 10)、兄の時間なら 80(x + 10) = 240x', () => {
  const text = (p) => C.equationTokens(p).map((tk) => (tk.blank ? '□' : tk.text)).join('');
  assert.equal(text(Object.assign({}, EX, { kind: 'ot', blanks: ['d'] })), '80x = 240(x − □)');
  assert.equal(text(Object.assign({}, EX, { kind: 'an', blanks: ['d'] })), '80(x + □) = 240x');
  assert.equal(text(Object.assign({}, EX, { kind: 'an', blanks: ['a', 'b', 'd'] })), '□(x + □) = □x');
});

test('□の候補: 4つ・重複なし・正の整数・正解を含む', () => {
  const rng = C.makeRng(7);
  for (const p of C.POOL) for (const k of ['a', 'b', 'd']) {
    const ch = C.blankChoices(p, k, rng);
    assert.equal(ch.length, 4);
    assert.equal(new Set(ch).size, 4);
    assert.ok(ch.includes(p[k]));
    assert.ok(ch.every((v) => Number.isInteger(v) && v > 0));
  }
  for (const p of C.CHALLENGE_POOL) for (const k of p.blanks) {
    const ch = C.blankChoices(p, k, rng);
    assert.equal(new Set(ch).size, 4);
    assert.ok(ch.includes(p[k]));
  }
});

test('□の採点', () => {
  const p = Object.assign({}, EX, { kind: 'ot', blanks: ['a', 'b', 'd'] });
  assert.deepEqual(C.checkBlanks(p, { a: 80, b: 240, d: 10 }), { a: true, b: true, d: true });
  assert.deepEqual(C.checkBlanks(p, { a: 240, b: 80, d: 10 }), { a: false, b: false, d: true });
});

test('旗: 道の長さの10%以内なら正解', () => {
  const road = C.roadLength(EX.D); // 2000
  assert.equal(road, 2000);
  assert.ok(C.judgeFlag(EX, 1200, road));
  assert.ok(C.judgeFlag(EX, 1400, road));
  assert.ok(!C.judgeFlag(EX, 1450, road));
});

test('読み取り: x と同じ時計で答える。もう一方の時計で答えたらそれとわかる', () => {
  const ot = Object.assign({}, EX, { kind: 'ot' });
  const an = Object.assign({}, EX, { kind: 'an' });
  assert.ok(C.judgeAnswer(ot, 15, 1200).ok);
  assert.ok(C.judgeAnswer(an, 5, 1200).ok);
  const wrong = C.judgeAnswer(an, 15, 1200);
  assert.ok(!wrong.ok && wrong.otherClock && wrong.distOk);
  const wrong2 = C.judgeAnswer(ot, 15, 1000);
  assert.ok(!wrong2.ok && wrong2.timeOk && !wrong2.distOk);
});

test('差が縮む考え方: 800m の差が 1分に160m ずつ縮んで 5分', () => {
  assert.deepEqual(C.gapFacts(EX), { lead: 800, close: 160, after: 5 });
});

test('おまけ: 追いつけない問題の方程式の解はマイナス', () => {
  assert.equal(C.catchTime(C.BONUS), null);
  const B = C.BONUS;
  const x = -70;
  assert.equal(B.a * x, B.b * (x - B.d));
  assert.equal(C.BONUS_CHOICES[C.BONUS_ANSWER], '追いつけない');
});

test('出発時刻を決めろ: ちょうどの時刻なら駅で追いつき、早ければ手前、遅ければ追いつけない', () => {
  assert.ok(C.CHALLENGE_POOL.length >= 20);
  for (const p of C.CHALLENGE_POOL) {
    assert.ok(Number.isInteger(p.T) && Number.isInteger(p.d));
    const ex = C.judgeDeparture(p, p.d);
    assert.equal(ex.verdict, 'exact');
    assert.ok(Math.abs(ex.catchD - p.L) < 1e-9);
    assert.equal(C.judgeDeparture(p, p.d - 1).verdict, 'early');
    assert.ok(C.judgeDeparture(p, p.d - 1).catchD < p.L);
    assert.equal(C.judgeDeparture(p, p.d + 1).verdict, 'late');
    // 式 b(T − x) = L の解は d
    assert.equal(p.b * (p.T - p.d), p.L);
    assert.equal(C.challengeSteps(p).at(-1), `x = ${p.d}`);
  }
  const r = C.makeChallengeRound(C.makeRng(3));
  assert.equal(r.length, 3);
  for (const p of r) assert.equal(C.judgeAnswer(p, p.T, p.L).ok, true);
});
