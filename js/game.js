// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 transpason
// このプログラムはフリーソフトウェアです。GNU一般公衆利用許諾書(GPL)バージョン3または
// それ以降のバージョンの条件で再配布・改変できます。無保証です。詳細は LICENSE を参照。
// おいつけ！: ゲーム本体(進行・入力・Canvas 描画)。道・グラフ・式は1本の時刻 S.t でつながっている。
(function () {
  'use strict';

  const C = window.Catchup;
  const M = C.MINUS;
  const $ = (id) => document.getElementById(id);
  const el = {
    hudTitle: $('hud-title'), hudStars: $('hud-stars'), hudClock: $('hud-clock'),
    prompt: $('prompt'), road: $('road-canvas'), graph: $('graph'),
    slider: $('time-slider'), timeVal: $('time-val'),
    side: $('side'), live: $('live'), panel: $('panel'),
    title: $('overlay-title'), summary: $('overlay-summary'),
    summaryBody: $('summary-body'), summaryButtons: $('summary-buttons'), best: $('best'),
  };
  const COL = { ot: '#2563eb', an: '#dc2626', gap: '#d97706', flag: '#16a34a', ink: '#334155', grid: '#eef0f3', grid2: '#d9dee6', sub: '#64748b' };
  const STEP_NAME = {
    intro: 'もんだい', predict: '予想', run: '再生', eq: '式', answer: '読み取り', result: '結果',
    choose: '出発時刻', choose4: '予想', explain: 'かいせつ',
  };

  // ---------- 保存(最高の☆だけ) ----------
  const STORE_KEY = 'oitsuke_v1';
  const store = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}'); } catch (e) { return {}; } })();
  store.best = store.best || {};
  function persist() { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* 保存できなくても遊べる */ } }

  // ---------- 小さな道具 ----------
  const fs = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fs')) || 1.25;
  const r1 = (v) => Math.round(v * 10) / 10;
  const fmtT = (v) => String(r1(v));
  const fmtM = (v) => String(Math.round(v));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function fit(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  const starHtml = (res) => res.map((v) => (v ? '★' : '<span class="off">★</span>')).join('');

  // ---------- 1回分(ラウンド)と1問の状態 ----------
  let G = null; // { mode, list, idx, stars: [[bool×3]...], bonus, start }
  let S = null; // 今の問題
  let dirty = true;
  const invalidate = () => { dirty = true; };

  function startRound(mode) {
    const list = mode === 'challenge' ? C.makeChallengeRound() : C.makeRound();
    G = { mode, list, idx: 0, stars: [], bonus: null, start: Date.now() };
    el.title.hidden = true; el.summary.hidden = true;
    startProblem(0);
  }

  function startProblem(idx) {
    G.idx = idx;
    const p = G.list[idx];
    const mode = G.mode;
    S = newState(p, mode);
    if (mode === 'challenge') S.dep = null; // 兄の出発時刻はまだ決めていない
    goStep('intro');
  }

  function startBonus() {
    el.summary.hidden = true;
    S = newState(C.BONUS, 'bonus');
    goStep('intro');
  }

  function newState(p, mode) {
    const D = mode === 'bonus' ? p.a * 30 : p.D;
    return {
      p, mode, step: 'intro',
      t: 0, reveal: 0, anim: null,
      road: C.roadLength(D),
      tMax: mode === 'bonus' ? 30 : C.timeLength(p.t),
      tAllowed: 0, sliderOn: false,
      dep: p.d,
      flag: null, flagOk: null,
      eq: { answers: {}, active: null, tries: 0, marks: null, done: false, msg: '' },
      ans: { tapped: false, time: 0, dist: 0, tries: 0, done: false, msg: '' },
      depTries: 0, depResult: null,
      pick: -1,
      results: [false, false, false],
      hover: null, lock: null,
      liveKey: '',
    };
  }

  // 今の兄の出発時刻を入れた問題(「出発時刻を決めろ」では選んだ時刻)
  const cur = () => ({ a: S.p.a, b: S.p.b, d: S.dep });
  const hasAn = () => S.dep !== null && S.dep !== undefined;
  const catchT = () => (hasAn() ? C.catchTime(cur()) : null);

  // ---------- 進行 ----------
  function goStep(step) {
    S.step = step;
    S.anim = null;
    const p = S.p;
    if (S.mode === 'basic') {
      if (step === 'intro') { S.t = 0; S.reveal = 0; setSlider(false); animate(0, p.d, 2.2, () => { S.introDone = true; renderPanel(); }); }
      if (step === 'predict') { setSlider(true, p.d); }
      if (step === 'run') { setSlider(false); animate(p.d, p.t, clamp((p.t - p.d) * 0.35, 2.5, 5), afterRun); }
      if (step === 'eq' || step === 'answer' || step === 'result') { S.reveal = S.tMax; setSlider(true, S.tMax); }
    } else if (S.mode === 'challenge') {
      if (step === 'intro') { S.t = 0; S.reveal = 0; setSlider(false); animate(0, p.T, 2.5, () => { S.introDone = true; renderPanel(); }); }
      if (step === 'choose') { if (S.dep === null) S.dep = 0; S.reveal = S.tMax; S.t = S.dep; setSlider(false); }
      if (step === 'run') {
        setSlider(false);
        const res = C.judgeDeparture(p, S.dep);
        const end = res.catchT !== null && res.catchT <= p.T ? res.catchT : p.T;
        animate(S.dep, end, 2.8, () => afterDeparture(res));
      }
      if (step === 'eq' || step === 'answer' || step === 'result') { S.reveal = S.tMax; setSlider(true, S.tMax); }
    } else { // bonus
      if (step === 'intro') { S.t = 0; S.reveal = 0; setSlider(false); animate(0, p.d, 2.2, () => { S.introDone = true; renderPanel(); }); }
      if (step === 'choose4') setSlider(true, p.d);
      if (step === 'run') { setSlider(false); animate(p.d, 30, 3.5, () => goStep('explain')); }
      if (step === 'explain') { S.reveal = S.tMax; setSlider(true, S.tMax); }
    }
    renderPrompt();
    renderPanel();
    renderHud();
    invalidate();
  }

  function afterRun() {
    S.flagOk = C.judgeFlag(S.p, S.flag, S.road);
    S.results[0] = S.flagOk;
    S.reveal = S.tMax;
    S.ranOnce = true;
    setSlider(true, S.tMax);
    renderPanel(); renderHud();
  }

  function afterDeparture(res) {
    S.depTries++;
    S.depResult = res;
    if (res.verdict === 'exact') S.results[0] = S.depTries === 1;
    renderPanel(); renderHud();
  }

  function animate(from, to, seconds, onEnd) {
    S.anim = { from, to, dur: seconds * 1000, start: performance.now(), onEnd };
    S.t = from;
  }

  // もう一度再生(兄が出発してから追いつくまで)
  function replay() {
    if (!S || !S.sliderOn || S.anim) return;
    const tc = catchT();
    const end = S.mode === 'bonus' ? 30 : (tc !== null ? Math.min(tc, S.tMax) : S.tMax);
    const keepAllowed = S.tAllowed;
    setSlider(false);
    animate(S.dep, end, 2.5, () => { setSlider(true, keepAllowed); });
  }

  function setSlider(on, allowed) {
    S.sliderOn = on;
    if (allowed !== undefined) S.tAllowed = allowed;
    el.slider.disabled = !on;
    el.slider.max = String(S.tMax);
  }

  function setTime(t) {
    if (!S || !S.sliderOn) return;
    S.t = clamp(r1(t), 0, S.tAllowed);
    invalidate();
  }

  // ---------- 上部・問題文 ----------
  function renderHud() {
    if (!S) return;
    if (S.mode === 'bonus') el.hudTitle.textContent = 'おいつけ！ おまけ';
    else el.hudTitle.textContent = (G.mode === 'challenge' ? '出発時刻を決めろ ' : 'おいつけ！ ') + `問題 ${G.idx + 1}/${G.list.length}`;
    const done = G.stars.reduce((s, r) => s + r.filter(Boolean).length, 0);
    const now = S.mode === 'bonus' ? 0 : S.results.filter(Boolean).length;
    el.hudStars.textContent = `☆ ${done + now}`;
  }
  function renderClock() {
    if (!G || !el.title.hidden) { el.hudClock.textContent = ''; return; }
    const s = Math.floor((Date.now() - G.start) / 1000);
    el.hudClock.textContent = `経過 ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}(目安 5分)`;
  }
  setInterval(renderClock, 1000);

  function problemText(p) {
    if (S.mode === 'challenge') {
      return `弟が家から <b>${p.L} m</b> 先の駅へ、<span class="ot">分速 ${p.a} m</span> で歩いて向かった。忘れ物に気づいた兄が、<span class="an">分速 ${p.b} m</span> の自転車で追いかける。` +
        `駅より手前で追いつくには、兄は弟が家を出てから<b>おそくとも何分後</b>までに出発すればいい?`;
    }
    if (S.mode === 'bonus') {
      return `弟が家を出て、<span class="ot">分速 ${p.a} m</span> で歩いて学校へ向かった。${p.d}分後、兄が追いかけようとしたら自転車がパンク! 兄は<span class="an">分速 ${p.b} m</span> で歩いて追いかけた。`;
    }
    return `弟が家を出て、<span class="ot">分速 ${p.a} m</span> で歩いて学校へ向かった。<b>${p.d}分後</b>、弟がお弁当を忘れたことに気づいた兄が、<span class="an">分速 ${p.b} m</span> の自転車で同じ道を追いかけた。兄はどこで弟に追いつく?`;
  }

  function renderPrompt() {
    const p = S.p;
    let task = problemText(p);
    if (S.step === 'predict') task = '追いつくと思う場所に<b>旗</b>を立てよう(道かグラフをタップ・ドラッグ)。';
    if (S.step === 'eq') task = S.mode === 'challenge'
      ? '兄が弟より <b>x 分</b>おそく出発するとして、方程式をつくろう。'
      : `<b>${xDef(p)}</b>として、方程式をつくろう。`;
    if (S.step === 'answer') task = `グラフの<b>交点</b>をタップしよう。そして、追いつくのは<b>${clockName(p)}何分後</b>か、<b>家から何m</b>かを目盛りから読み取ろう。`;
    if (S.step === 'choose') task = '兄が出発する時刻をスライダーで決めよう。グラフの赤い線が動くよ。';
    // 問題文を指示に置きかえた段階では、数値の要約を添える
    if (task !== problemText(p)) task += `<br><small class="hint">${summaryText(p)}</small>`;
    el.prompt.innerHTML = `<span class="badge">${STEP_NAME[S.step]}</span><p class="task">${task}</p>`;
  }
  function summaryText(p) {
    const base = `<span class="ot">弟 分速${p.a}m</span>・<span class="an">兄 分速${p.b}m</span>`;
    return S.mode === 'challenge' ? `${base}・駅まで${p.L}m` : `${base}・兄は${p.d}分おそく出発`;
  }
  const xDef = (p) => (p.kind === 'an' ? '兄が出発してから x 分後に追いつく' : '弟が家を出てから x 分後に追いつく');
  const clockName = (p) => (p.kind === 'an' ? '兄が出発してから' : '弟が家を出てから');

  // ---------- 右のパネル(今の値) ----------
  function renderLive() {
    if (!S) { el.live.innerHTML = ''; return; }
    const p = S.p, t = r1(S.t); // 表示と同じ 0.1分単位で計算する
    const key = [S.step, t, S.dep, S.hover, S.lock].join('|');
    if (key === S.liveKey) return;
    S.liveKey = key;
    const ot = C.distOt(p, t);
    let html;
    if (p.kind === 'an' && hasAn() && t >= S.dep) {
      const s = r1(t - S.dep);
      html = `<div class="cap">兄が出発してから ${fmtT(s)} 分のとき</div>` +
        `<div class="ot" data-who="ot">弟  ${p.a} × (${fmtT(s)} + ${S.dep}) = ${fmtM(ot)} m</div>` +
        `<div class="an" data-who="an">兄  ${p.b} × ${fmtT(s)} = ${fmtM(C.distAn(cur(), t))} m</div>`;
    } else {
      html = `<div class="cap">弟が家を出てから ${fmtT(t)} 分のとき</div>` +
        `<div class="ot" data-who="ot">弟  ${p.a} × ${fmtT(t)} = ${fmtM(ot)} m</div>`;
      if (hasAn()) {
        html += t >= S.dep
          ? `<div class="an" data-who="an">兄  ${p.b} × (${fmtT(t)} ${M} ${S.dep}) = ${fmtM(C.distAn(cur(), t))} m</div>`
          : `<div class="an" data-who="an">兄  まだ家にいる(あと ${fmtT(S.dep - t)} 分で出発)</div>`;
      }
    }
    if (hasAn()) {
      const an = C.distAn(cur(), t);
      const g = ot - an;
      html += Math.abs(g) < 0.5
        ? `<div class="gap" data-who="gap"><b>差  0 m … 追いついた!</b></div>`
        : `<div class="gap" data-who="gap">差  ${fmtM(ot)} ${M} ${fmtM(an)} = ${fmtM(g)} m</div>`;
    }
    el.live.innerHTML = html;
    markHighlight();
  }

  // 式・値の項にさわると、道とグラフの対応する部分が光る
  const hl = () => (S ? S.hover || S.lock : null);
  function markHighlight() {
    const w = hl();
    el.side.querySelectorAll('[data-who]').forEach((n) => n.classList.toggle('hl', !!w && n.dataset.who === w));
  }
  el.side.addEventListener('pointerover', (e) => {
    const n = e.target.closest('[data-who]');
    if (!S || !n || e.pointerType === 'touch') return;
    S.hover = n.dataset.who; markHighlight(); invalidate();
  });
  el.side.addEventListener('pointerout', (e) => {
    if (!S || e.pointerType === 'touch') return;
    if (e.target.closest('[data-who]')) { S.hover = null; markHighlight(); invalidate(); }
  });
  el.side.addEventListener('click', (e) => {
    const n = e.target.closest('[data-who]');
    if (!S || !n || n.closest('[data-act]')) return;
    S.lock = S.lock === n.dataset.who ? null : n.dataset.who; markHighlight(); invalidate();
  });

  // ---------- 下(右)のパネル: 段階ごとの操作 ----------
  function renderPanel() {
    const p = S.p;
    let h = '';
    const st = S.step;
    if (st === 'intro') {
      if (S.mode === 'challenge') {
        h = S.introDone
          ? `<p>弟は <span class="ot">${p.L} ÷ ${p.a} = ${p.T} 分</span>で駅に着く。グラフの青い線が駅の高さに届くところだね。</p>
             <div class="row"><button class="btn" data-act="toChoose">出発時刻を決める</button></div>`
          : '<p>弟が駅に着くまでを早送りで見よう…</p>';
      } else {
        h = S.introDone
          ? `<p>兄が出発するとき、弟はもう <b class="gap" data-who="gap">${p.a} × ${p.d} = ${p.a * p.d} m</b> 先にいる。</p>
             <p class="hint">グラフでは、赤い線の出発点が右に ${p.d} 分ずれている。</p>
             <div class="row"><button class="btn" data-act="${S.mode === 'bonus' ? 'toChoose4' : 'toPredict'}">${S.mode === 'bonus' ? 'つぎへ' : '予想へ'}</button></div>`
          : `<p>兄が出発するまでの ${p.d} 分間を早送りで見よう…</p>`;
      }
    } else if (st === 'predict') {
      h = `<p>旗: ${S.flag === null ? '<span class="hint">まだ立てていない</span>' : `<b class="ot" style="color:${COL.flag}">家から ${S.flag} m</b>`}</p>
        <div class="row"><button class="btn" data-act="go" ${S.flag === null ? 'disabled' : ''}>この場所で再生!</button></div>
        <p class="hint">スライダーで、兄が出発するまでのようすは見直せるよ。</p>`;
    } else if (st === 'run') {
      if (!S.ranOnce || S.anim) h = '<p>再生中…</p>';
      else {
        const diff = S.flag - p.D;
        h = `<p>追いついたのは<b>家から ${p.D} m</b>(弟が家を出てから ${p.t} 分後)。</p>
          <p>あなたの旗は ${S.flag} m(${diff === 0 ? 'ぴったり!' : `${Math.abs(diff)} m ${diff > 0 ? '先' : '手前'}`})
          → ${S.flagOk ? '<span class="ok">☆ゲット!</span>' : '<span class="ng">おしい(道の長さの1割以内なら☆)</span>'}</p>
          <div class="row"><button class="btn" data-act="toEq">式をつくる</button><button class="btn secondary" data-act="replay">もう一度再生</button></div>`;
      }
    } else if (st === 'choose') {
      h = `<div class="dep"><span class="an">兄の出発</span>
          <input id="dep-slider" type="range" min="0" max="${p.T}" step="1" value="${S.dep}" aria-label="兄が出発する時刻">
          <b class="an">${S.dep}分後</b></div>
        <p class="hint">弟が家を出てから何分後に兄が出発するか。赤い線が横にずれるのを見てみよう。</p>
        <div class="row"><button class="btn" data-act="depGo">この時刻で出発!</button></div>`;
    } else if (st === 'eq') {
      h = renderEq();
    } else if (st === 'answer') {
      h = renderAnswer();
    } else if (st === 'result') {
      h = renderResult();
    } else if (st === 'choose4') {
      h = '<p>兄は弟に何分後に追いつく?(兄が出発してから)</p>' + C.BONUS_CHOICES.map((c, i) => {
        let cls = 'btn secondary choice';
        if (S.pick >= 0) cls += i === C.BONUS_ANSWER ? ' correct' : (i === S.pick ? ' wrong' : '');
        return `<button class="${cls}" data-act="pick" data-i="${i}" ${S.pick >= 0 ? 'disabled' : ''}>${c}</button>`;
      }).join('') + (S.pick >= 0
        ? `<p>${S.pick === C.BONUS_ANSWER ? '<span class="ok">正解!</span>' : '<span class="ng">ざんねん</span>'} 再生して確かめよう。</p>
           <div class="row"><button class="btn" data-act="bonusRun">再生</button></div>` : '');
    } else if (st === 'explain') {
      h = `<p>兄のほうが<b>おそい</b>ので、差は1分ごとに <span class="gap" data-who="gap">${p.a} ${M} ${p.b} = ${p.a - p.b} m</span> ずつ<b>広がる</b>。グラフの2本の線は離れていき、交わらない。</p>
        <p>方程式をつくって解くと…</p>
        <div class="steps">${C.bonusSteps().map((s) => `<div>${s}</div>`).join('')}</div>
        <p class="learn">x がマイナスの数(弟が家を出る<b>前</b>の時刻)になった。これから先に追いつく時刻はない → <b>追いつけない</b>。</p>
        <div class="row"><button class="btn" data-act="bonusEnd">おわる</button><button class="btn secondary" data-act="replay">もう一度再生</button></div>`;
    }
    if (S.mode === 'challenge' && st === 'run') h = renderDepResult();
    el.panel.innerHTML = h;
    renderLive();
    markHighlight();
  }

  function renderDepResult() {
    const r = S.depResult;
    if (!r || S.anim) return '<p>再生中…</p>';
    const p = S.p;
    if (r.verdict === 'exact') {
      return `<p class="ok">ちょうど駅(${p.L} m)で追いついた!</p>
        <p>兄は <b class="an">${p.d} 分後</b>までに出発すればいい。${S.results[0] ? '<span class="ok">1回目で見つけた → ☆ゲット!</span>' : ''}</p>
        <div class="row"><button class="btn" data-act="toEq">式で確かめる</button></div>`;
    }
    const msg = r.verdict === 'early'
      ? `駅の手前 <b>${fmtM(r.catchD)} m</b> で追いついた。でも、<b>もっとおそく</b>出ても間に合うよ。`
      : '駅に着くまでに追いつけなかった…。もっと<b>早く</b>出発しよう。';
    return `<p>${msg}</p><div class="row"><button class="btn" data-act="depRetry">もう一度決める</button></div>`;
  }

  function renderEq() {
    const p = S.p, E = S.eq;
    const tokens = S.mode === 'challenge' ? C.challengeTokens(p) : C.equationTokens(p);
    const xdef = S.mode === 'challenge' ? 'x = 兄が出発する時刻(弟が家を出てから x 分後)' : `x = ${xDef(p).replace(' x 分後に追いつく', 'の時間(分)')}`;
    const body = tokens.map((tk) => {
      if (tk.blank) {
        const v = E.answers[tk.blank];
        let cls = 'blank';
        if (v !== undefined) cls += ' filled';
        if (E.active === tk.blank) cls += ' active';
        if (E.marks) cls += E.marks[tk.blank] ? ' right' : ' wrong';
        return `<button class="${cls} ${tk.who || ''}" data-act="blank" data-key="${tk.blank}" ${E.done ? 'disabled' : ''}>${v === undefined ? '□' : v}</button>`;
      }
      return tk.who ? `<span class="${tk.who}" data-who="${tk.who}">${tk.text}</span>` : tk.text;
    }).join('');
    let guide;
    if (S.mode === 'challenge') guide = '<p class="hint">兄が走る時間は(弟が駅に着く時刻 − x)分。その間に駅までの道のりを進む。</p>';
    else if (G.idx === 0) {
      guide = p.kind === 'ot'
        ? '<p class="hint">追いつくとき、2人が進んだ道のりは等しい。<span class="ot">弟が歩いた時間は x 分</span>、<span class="an">兄が走った時間は (x − □) 分</span>。</p>'
        : '<p class="hint">追いつくとき、2人が進んだ道のりは等しい。<span class="an">兄が走った時間は x 分</span>、<span class="ot">弟が歩いた時間は (x + □) 分</span>。</p>';
    } else guide = '<p class="hint">左辺 = <span class="ot">弟の道のり</span>、右辺 = <span class="an">兄の道のり</span>。</p>';
    let h = `<div class="eq"><span class="xdef">${xdef}</span>${body}</div>${guide}`;
    if (!E.done && E.active) {
      const ch = S.choiceCache[E.active];
      h += `<div class="cands">${ch.map((v) => `<button class="btn secondary small" data-act="cand" data-v="${v}">${v}</button>`).join('')}</div>`;
    }
    if (E.msg) h += `<p>${E.msg}</p>`;
    if (!E.done) {
      const all = p.blanks.every((k) => E.answers[k] !== undefined);
      h += `<div class="row"><button class="btn" data-act="check" ${all ? '' : 'disabled'}>答え合わせ</button></div>`;
    } else {
      h += '<div class="row"><button class="btn" data-act="toAnswer">交点を読み取る</button></div>';
    }
    return h;
  }

  const BLANK_HINT = {
    a: '弟の速さ(分速)は?', b: '兄の速さ(分速)は?',
    T: '弟が駅に着く時刻は、駅までの道のり ÷ 弟の速さ。', L: '兄が進む道のりは、駅までの道のり。',
  };
  function blankHint(k) {
    if (k === 'd') return S.p.kind === 'ot' ? '兄は弟より何分おそく出た? (x − □) は兄が走った時間。' : '兄は弟より何分おそく出た? (x + □) は弟が歩いた時間。';
    if (S.mode === 'challenge' && k === 'b') return '( ) の前は兄の速さ。';
    return BLANK_HINT[k];
  }

  function renderAnswer() {
    const p = S.p, A = S.ans;
    if (!A.tapped) return `<p>グラフの<b>2本の線が交わる点</b>をタップしよう。</p>${A.msg ? `<p class="ng">${A.msg}</p>` : ''}`;
    let h = `<div class="reader">
        <span>${clockName(p)}</span>
        <div class="row"><button class="btn secondary small" data-act="tm" data-v="-5">${M}5</button><button class="btn secondary small" data-act="tm" data-v="-1">${M}1</button>
          <span class="val">${A.time}分後</span>
          <button class="btn secondary small" data-act="tm" data-v="1">+1</button><button class="btn secondary small" data-act="tm" data-v="5">+5</button></div>
        <span>家から</span>
        <div class="row"><button class="btn secondary small" data-act="dm" data-v="-500">${M}500</button><button class="btn secondary small" data-act="dm" data-v="-100">${M}100</button>
          <span class="val">${A.dist} m</span>
          <button class="btn secondary small" data-act="dm" data-v="100">+100</button><button class="btn secondary small" data-act="dm" data-v="500">+500</button></div>
      </div>`;
    if (A.msg) h += `<p>${A.msg}</p>`;
    if (!A.done) h += '<div class="row"><button class="btn" data-act="answer">答える</button></div>';
    else {
      const steps = S.mode === 'challenge' ? C.challengeSteps(p) : C.solveSteps(p);
      h += `<p>方程式を解くと:</p><div class="steps">${steps.map((s) => `<div>${s}</div>`).join('')}</div>`;
      if (S.mode === 'challenge') h += `<p class="learn">x = ${p.d}。兄は弟が家を出てから <b>${p.d} 分後</b>までに出発すればいい。グラフの交点(${p.T} 分, ${p.L} m)が駅の高さにぴったり乗る。</p>`;
      else {
        const other = p.kind === 'ot' ? `兄が出発してからだと ${p.t} ${M} ${p.d} = <b>${p.after} 分後</b>` : `弟が家を出てからだと ${p.after} + ${p.d} = <b>${p.t} 分後</b>`;
        h += `<p class="learn">方程式の解 x = ${C.solution(p)} は、グラフの交点の時間と同じ。${other}。</p>`;
      }
      h += '<div class="row"><button class="btn" data-act="toResult">結果へ</button></div>';
    }
    return h;
  }

  function renderResult() {
    const p = S.p;
    const labels = S.mode === 'challenge' ? ['出発時刻', '式', '読み取り'] : ['旗', '式', '読み取り'];
    let h = `<div class="stars">${starHtml(S.results)}</div>
      <p class="hint">${labels.map((l, i) => `${l} ${S.results[i] ? '○' : '−'}`).join(' ・ ')}</p>`;
    if (S.mode === 'challenge') {
      h += `<p>弟が駅に着くのは ${p.L} ÷ ${p.a} = ${p.T} 分後。兄は駅まで ${p.L} ÷ ${p.b} = ${p.ride} 分かかる。だから ${p.T} ${M} ${p.ride} = <b>${p.d} 分後</b>までに出ればいい。</p>`;
    } else {
      const g = C.gapFacts(p);
      h += `<p>べつの考え方: 兄が出発したとき、差は <span class="gap" data-who="gap">${p.a} × ${p.d} = ${g.lead} m</span>。
        1分ごとに <span class="gap" data-who="gap">${p.b} ${M} ${p.a} = ${g.close} m</span> ずつ縮むので、${g.lead} ÷ ${g.close} = <b>${g.after} 分</b>で追いつく。</p>
        <p class="learn">追いつく = 2人の道のりが等しい = グラフの交点</p>`;
    }
    const last = G.idx === G.list.length - 1;
    h += `<div class="row"><button class="btn" data-act="next">${last ? 'まとめへ' : '次の問題へ'}</button><button class="btn secondary" data-act="replay">もう一度再生</button></div>`;
    return h;
  }

  // ---------- パネルのボタン ----------
  const actions = {
    toPredict() { goStep('predict'); },
    toChoose() { goStep('choose'); },
    toChoose4() { goStep('choose4'); },
    go() { if (S.flag !== null) goStep('run'); },
    replay() { replay(); },
    toEq() {
      S.choiceCache = {};
      for (const k of S.p.blanks) S.choiceCache[k] = C.blankChoices(S.p, k);
      S.eq.active = S.p.blanks[0];
      goStep('eq');
    },
    blank(n) { if (!S.eq.done) { S.eq.active = n.dataset.key; S.eq.marks = null; renderPanel(); } },
    cand(n) {
      const E = S.eq;
      E.answers[E.active] = Number(n.dataset.v);
      E.marks = null; E.msg = '';
      const next = S.p.blanks.find((k) => E.answers[k] === undefined);
      E.active = next || null;
      renderPanel();
    },
    check() {
      const E = S.eq;
      E.tries++;
      E.marks = C.checkBlanks(S.p, E.answers);
      const wrong = S.p.blanks.filter((k) => !E.marks[k]);
      if (wrong.length === 0) {
        E.done = true; E.active = null;
        S.results[1] = E.tries === 1;
        E.msg = `<span class="ok">正解!</span>${S.results[1] ? ' ☆ゲット!' : ''} ` + (S.mode === 'challenge'
          ? '左辺は兄が駅までに進む道のり、右辺は駅までの道のり。'
          : '左辺と右辺は、追いついたときの2人の道のり。');
      } else {
        E.active = wrong[0];
        E.msg = `<span class="ng">赤い□がちがうよ。</span> ${blankHint(wrong[0])}`;
      }
      renderPanel(); renderHud();
    },
    toAnswer() { goStep('answer'); },
    tm(n) { S.ans.time = Math.max(0, S.ans.time + Number(n.dataset.v)); S.ans.msg = ''; renderPanel(); },
    dm(n) { S.ans.dist = Math.max(0, S.ans.dist + Number(n.dataset.v)); S.ans.msg = ''; renderPanel(); },
    answer() {
      const A = S.ans, p = S.p;
      A.tries++;
      const r = C.judgeAnswer(p, A.time, A.dist);
      if (r.ok) {
        A.done = true;
        S.results[2] = A.tries === 1;
        A.msg = `<span class="ok">正解!</span>${S.results[2] ? ' ☆ゲット!' : ''}`;
        S.t = p.t; invalidate();
      } else {
        const parts = [];
        if (r.otherClock) parts.push(`時間は <b>${S.mode === 'challenge' ? '兄が出発する時刻' : (p.kind === 'ot' ? '兄の時計' : '弟の時計')}</b> の目盛りを読んでいない? ${clockName(p)}の時間で答えよう。`);
        else if (!r.timeOk) parts.push(`時間がちがう。交点からまっすぐ下の、<b>${clockName(p)}</b>の目盛りを読もう。`);
        if (!r.distOk) parts.push('道のりがちがう。交点から左の目盛りを読もう(細い線は100mごと)。');
        A.msg = '<span class="ng">ちがうよ。</span> ' + parts.join(' ');
      }
      renderPanel(); renderHud();
    },
    toResult() { goStep('result'); },
    next() {
      G.stars[G.idx] = S.results.slice();
      if (G.idx < G.list.length - 1) startProblem(G.idx + 1);
      else showSummary();
    },
    depGo() { goStep('run'); },
    depRetry() { S.depResult = null; goStep('choose'); },
    pick(n) { S.pick = Number(n.dataset.i); S.results[0] = S.pick === C.BONUS_ANSWER; renderPanel(); },
    bonusRun() { goStep('run'); },
    bonusEnd() { G.bonus = S.results[0]; showSummary(); },
  };
  el.panel.addEventListener('click', (e) => {
    const n = e.target.closest('[data-act]');
    if (!n || n.disabled || !S) return;
    actions[n.dataset.act](n);
  });
  el.panel.addEventListener('input', (e) => {
    if (e.target.id !== 'dep-slider') return;
    S.dep = Number(e.target.value); S.t = S.dep;
    e.target.nextElementSibling.textContent = `${S.dep}分後`;
    invalidate();
  });

  // ---------- まとめ ----------
  function showSummary() {
    const total = G.stars.reduce((s, r) => s + r.filter(Boolean).length, 0);
    const max = G.list.length * 3;
    const key = G.mode;
    store.best[key] = Math.max(store.best[key] || 0, total);
    persist();
    const rows = G.stars.map((r, i) => `<div>問題${i + 1} <span class="stars">${starHtml(r)}</span></div>`).join('');
    el.summaryBody.innerHTML = `<p class="stars" style="text-align:center">☆ ${total} / ${max}</p>${rows}
      ${G.bonus !== null ? `<p>おまけ(追いつけない問題): ${G.bonus ? '<span class="ok">正解</span>' : 'ざんねん'}</p>` : ''}
      <ul class="sum-list">
        <li>兄が出発するとき、弟は <b>速さ × 時間差</b> だけ先にいる</li>
        <li>追いつく = 2人の<b>道のりが等しい</b> → 方程式「弟の道のり = 兄の道のり」</li>
        <li>差は1分ごとに<b>速さの差</b>だけ縮む</li>
        <li>グラフでは、追いつく点は<b>2本の線の交点</b>。時間差は線の横のずれ、速さは線の傾き</li>
      </ul>`;
    const b = [`<button class="big" id="sum-again">もう一度(別の問題)</button>`];
    if (G.mode === 'basic' && G.bonus === null) b.push('<button class="big secondary" id="sum-bonus">おまけに挑戦</button>');
    b.push('<button class="big secondary" id="sum-title">タイトルへ</button>');
    el.summaryButtons.innerHTML = b.join('');
    el.summary.hidden = false;
    $('sum-again').onclick = () => startRound(G.mode);
    if ($('sum-bonus')) $('sum-bonus').onclick = startBonus;
    $('sum-title').onclick = showTitle;
  }

  function showTitle() {
    el.summary.hidden = true; el.title.hidden = false;
    const b = store.best;
    el.best.textContent = (b.basic || b.challenge) ? `これまでの最高: 3問 ☆${b.basic || 0}/9 ・ 出発時刻を決めろ ☆${b.challenge || 0}/9` : '';
    renderClock();
  }

  // ---------- 描画: 道 ----------
  function drawRoad() {
    const { ctx, w, h } = fit(el.road);
    if (!S) return;
    const f = fs(), p = S.p;
    const padL = 46 * f, padR = 30 * f;
    const X = (m) => padL + (m / S.road) * (w - padL - padR);
    S.rmap = { X, padL, padR, w };
    const roadY = h * 0.66, rh = 16 * f;
    ctx.font = `${12 * f}px sans-serif`;
    ctx.textBaseline = 'middle';

    // 道と目盛り
    ctx.fillStyle = '#e7e5e4';
    ctx.fillRect(X(0), roadY - rh / 2, X(S.road) - X(0), rh);
    const major = S.road <= 1000 ? 200 : 500;
    for (let m = 0; m <= S.road; m += 100) {
      const big = m % major === 0;
      ctx.strokeStyle = big ? '#a8a29e' : '#d6d3d1';
      ctx.beginPath(); ctx.moveTo(X(m), roadY + rh / 2); ctx.lineTo(X(m), roadY + rh / 2 + (big ? 8 : 4) * f); ctx.stroke();
      if (big) { ctx.fillStyle = COL.sub; ctx.textAlign = 'center'; ctx.fillText(`${m}m`, X(m), roadY + rh / 2 + 18 * f); }
    }
    // 家
    const hx = X(0), hy = roadY - rh / 2;
    ctx.fillStyle = '#fde68a'; ctx.strokeStyle = '#92400e'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(hx - 14 * f, hy); ctx.lineTo(hx - 14 * f, hy - 18 * f); ctx.lineTo(hx, hy - 30 * f); ctx.lineTo(hx + 14 * f, hy - 18 * f); ctx.lineTo(hx + 14 * f, hy); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#92400e'; ctx.textAlign = 'center'; ctx.fillText('家', hx, hy - 12 * f);
    // 駅(出発時刻を決めろ)
    if (S.mode === 'challenge') {
      const sx = X(p.L);
      ctx.fillStyle = '#e0e7ff'; ctx.strokeStyle = '#4338ca';
      ctx.fillRect(sx - 16 * f, hy - 30 * f, 32 * f, 30 * f); ctx.strokeRect(sx - 16 * f, hy - 30 * f, 32 * f, 30 * f);
      ctx.fillStyle = '#4338ca'; ctx.fillText('駅', sx, hy - 15 * f);
    }

    const t = S.t;
    const otM = C.distOt(p, t);
    const anM = hasAn() ? C.distAn(cur(), t) : null;
    const w0 = hl();
    // 差の帯
    if (anM !== null && otM - anM > 0.5) {
      ctx.fillStyle = COL.gap; ctx.globalAlpha = w0 === 'gap' ? 0.65 : 0.35;
      ctx.fillRect(X(anM), roadY - rh / 2 + 2, X(otM) - X(anM), rh - 4);
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#92400e'; ctx.textAlign = 'center'; ctx.font = `bold ${12 * f}px sans-serif`;
      ctx.fillText(`差 ${fmtM(otM - anM)}m`, (X(anM) + X(otM)) / 2, roadY - rh / 2 - 46 * f);
      ctx.font = `${12 * f}px sans-serif`;
    }
    // 旗
    if (S.flag !== null) {
      const fx = X(S.flag);
      ctx.strokeStyle = COL.flag; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(fx, roadY); ctx.lineTo(fx, roadY - 40 * f); ctx.stroke();
      ctx.fillStyle = COL.flag;
      ctx.beginPath(); ctx.moveTo(fx, roadY - 40 * f); ctx.lineTo(fx + 18 * f, roadY - 33 * f); ctx.lineTo(fx, roadY - 26 * f); ctx.closePath(); ctx.fill();
      if (S.step === 'predict') { ctx.textAlign = 'left'; ctx.fillText('予想', fx + 20 * f, roadY - 33 * f); }
    }
    // 人物
    const caught = anM !== null && Math.abs(otM - anM) < 0.5 && t > S.dep;
    if (anM !== null) drawBrother(ctx, X(anM) - (caught ? 10 * f : 0), roadY - rh / 2, f, t >= S.dep && S.mode !== 'bonus', w0 === 'an');
    drawWalker(ctx, X(otM), roadY - rh / 2, f, COL.ot, t, w0 === 'ot');
    ctx.textAlign = 'center'; ctx.font = `bold ${13 * f}px sans-serif`;
    ctx.fillStyle = COL.ot; ctx.fillText('弟', X(otM) + (caught ? 10 * f : 0), roadY - rh / 2 - 34 * f);
    if (anM !== null) {
      ctx.fillStyle = COL.an;
      if (t < S.dep) { ctx.textAlign = 'left'; ctx.fillText(`兄(あと${fmtT(S.dep - t)}分で出発)`, X(0) + 18 * f, roadY - rh / 2 - 22 * f); }
      else ctx.fillText('兄', X(anM) - (caught ? 14 * f : 0), roadY - rh / 2 - 34 * f);
    }
    if (caught) {
      ctx.fillStyle = '#065f46'; ctx.font = `bold ${15 * f}px sans-serif`;
      const right = X(otM) > w * 0.7;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText('追いついた!', X(otM) + (right ? -30 : 30) * f, roadY - rh / 2 - 34 * f);
    }
  }

  function glow(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(251,191,36,0.45)';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  function drawWalker(ctx, x, ground, f, color, t, lit) {
    if (lit) glow(ctx, x, ground - 14 * f, 22 * f);
    const sw = Math.sin(t * 6) * 5 * f;
    ctx.strokeStyle = color; ctx.lineWidth = 3 * f; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, ground - 10 * f); ctx.lineTo(x - sw, ground);
    ctx.moveTo(x, ground - 10 * f); ctx.lineTo(x + sw, ground);
    ctx.moveTo(x, ground - 10 * f); ctx.lineTo(x, ground - 20 * f);
    ctx.moveTo(x, ground - 18 * f); ctx.lineTo(x + sw * 0.8, ground - 12 * f);
    ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, ground - 24 * f, 5 * f, 0, Math.PI * 2); ctx.fill();
  }
  function drawBrother(ctx, x, ground, f, riding, lit) {
    if (lit) glow(ctx, x, ground - 14 * f, 24 * f);
    if (!riding) { drawWalker(ctx, x, ground, f, COL.an, S.mode === 'bonus' ? S.t : 0, false); return; }
    ctx.strokeStyle = COL.an; ctx.lineWidth = 2 * f; ctx.lineCap = 'round';
    const r = 6 * f;
    ctx.beginPath(); ctx.arc(x - 9 * f, ground - r, r, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 9 * f, ground - r, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 3 * f;
    ctx.beginPath();
    ctx.moveTo(x - 9 * f, ground - r); ctx.lineTo(x, ground - r); ctx.lineTo(x + 9 * f, ground - r);
    ctx.moveTo(x, ground - r); ctx.lineTo(x - 2 * f, ground - 20 * f); // 体
    ctx.moveTo(x - 2 * f, ground - 18 * f); ctx.lineTo(x + 8 * f, ground - 14 * f); // 腕
    ctx.stroke();
    ctx.fillStyle = COL.an; ctx.beginPath(); ctx.arc(x - 2 * f, ground - 25 * f, 5 * f, 0, Math.PI * 2); ctx.fill();
  }

  // ---------- 描画: グラフ ----------
  function drawGraph() {
    const { ctx, w, h } = fit(el.graph);
    if (!S) return;
    const f = fs(), p = S.p;
    const padL = 54 * f, padR = 16 * f, padT = 22 * f, padB = 58 * f;
    const W = w - padL - padR, H = h - padT - padB;
    const X = (t) => padL + (t / S.tMax) * W;
    const Y = (m) => padT + H - (m / S.road) * H;
    S.gmap = { X, Y, padL, padT, W, H };
    ctx.font = `${11 * f}px sans-serif`;
    ctx.textBaseline = 'middle';

    // 方眼: 1分ごと・100mごと(太い線は 5分・500m(短い道は200m)ごと)
    const major = S.road <= 1000 ? 200 : 500;
    for (let t = 0; t <= S.tMax; t++) {
      ctx.strokeStyle = t % 5 === 0 ? COL.grid2 : COL.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(t), Y(0)); ctx.lineTo(X(t), Y(S.road)); ctx.stroke();
    }
    for (let m = 0; m <= S.road; m += 100) {
      ctx.strokeStyle = m % major === 0 ? COL.grid2 : COL.grid;
      ctx.beginPath(); ctx.moveTo(X(0), Y(m)); ctx.lineTo(X(S.tMax), Y(m)); ctx.stroke();
      if (m % major === 0) { ctx.fillStyle = COL.sub; ctx.textAlign = 'right'; ctx.fillText(String(m), padL - 5 * f, Y(m)); }
    }
    ctx.strokeStyle = COL.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X(0), Y(S.road)); ctx.lineTo(X(0), Y(0)); ctx.lineTo(X(S.tMax), Y(0)); ctx.stroke();
    ctx.fillStyle = COL.sub; ctx.textAlign = 'left'; ctx.fillText('道のり[m]', 4 * f, padT - 12 * f);

    // 時間の目盛り: 弟の時計と兄の時計の2段。問題の x の時計を濃くする
    const pxMin = W / S.tMax;
    const step = [1, 2, 5, 10].find((s) => s * pxMin >= 24 * f) || 10;
    const otStrong = p.kind !== 'an';
    const row1 = Y(0) + 14 * f, row2 = Y(0) + 34 * f;
    ctx.textAlign = 'center';
    ctx.fillStyle = otStrong ? COL.ot : '#a5b4c8';
    ctx.font = `${otStrong ? 'bold ' : ''}${11 * f}px sans-serif`;
    for (let t = 0; t <= S.tMax; t += step) ctx.fillText(String(t), X(t), row1);
    ctx.textAlign = 'right'; ctx.fillText('弟の時計', padL - 8 * f, row1);
    if (hasAn() && S.mode !== 'challenge') {
      ctx.fillStyle = !otStrong ? COL.an : '#d4a5a5';
      ctx.font = `${!otStrong ? 'bold ' : ''}${11 * f}px sans-serif`;
      ctx.textAlign = 'center';
      for (let k = 0; S.dep + k <= S.tMax; k += step) ctx.fillText(String(k), X(S.dep + k), row2);
      ctx.textAlign = 'right'; ctx.fillText('兄の時計', X(S.dep) - 8 * f, row2);
    }
    ctx.font = `${11 * f}px sans-serif`; ctx.fillStyle = COL.sub; ctx.textAlign = 'right';
    ctx.fillText('時間[分]', w - 4 * f, Y(0) + 50 * f);

    // 駅の高さ
    if (S.mode === 'challenge') {
      ctx.strokeStyle = '#4338ca'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(X(0), Y(p.L)); ctx.lineTo(X(S.tMax), Y(p.L)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#4338ca'; ctx.textAlign = 'left'; ctx.fillText('駅', X(0) + 4 * f, Y(p.L) - 9 * f);
    }
    // 予想の旗(横の点線)
    if (S.flag !== null && S.mode === 'basic') {
      ctx.strokeStyle = COL.flag; ctx.setLineDash([5, 4]); ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(X(0), Y(S.flag)); ctx.lineTo(X(S.tMax), Y(S.flag)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = COL.flag; ctx.textAlign = 'right'; ctx.fillText('予想', X(S.tMax) - 2 * f, Y(S.flag) - 9 * f);
    }

    const w0 = hl();
    const reveal = Math.max(S.reveal, S.t);
    ctx.save();
    ctx.beginPath(); ctx.rect(X(0) - 2, Y(S.road) - 2, W + 4, H + 4); ctx.clip();
    // 弟の線
    const e1 = Math.min(reveal, S.tMax);
    ctx.strokeStyle = COL.ot; ctx.lineWidth = (w0 === 'ot' ? 6 : 3.5) * (f > 1.3 ? 1.1 : 1);
    ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(X(e1), Y(p.a * e1)); ctx.stroke();
    // 兄の線(出発までは家=0m のまま)
    if (hasAn()) {
      const lw = (w0 === 'an' ? 6 : 3.5) * (f > 1.3 ? 1.1 : 1);
      ctx.strokeStyle = COL.an; ctx.lineWidth = lw * 0.6; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(X(0), Y(0) - 2); ctx.lineTo(X(Math.min(S.dep, reveal)), Y(0) - 2); ctx.stroke(); ctx.setLineDash([]);
      if (reveal > S.dep) {
        const e2 = Math.min(reveal, S.tMax);
        ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(X(S.dep), Y(0)); ctx.lineTo(X(e2), Y(p.b * (e2 - S.dep))); ctx.stroke();
      }
    }
    ctx.restore();

    // 交点(再生が終わってから)
    const tc = catchT();
    const showX = tc !== null && reveal >= tc - 1e-6 && tc <= S.tMax;
    if (showX && S.step === 'answer' && S.ans.tapped) {
      ctx.strokeStyle = '#059669'; ctx.setLineDash([4, 3]); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(X(0), Y(p.a * tc)); ctx.lineTo(X(tc), Y(p.a * tc)); ctx.lineTo(X(tc), p.kind === 'an' ? row2 - 8 * f : row1 - 8 * f); ctx.stroke(); ctx.setLineDash([]);
    }
    if (showX && S.step !== 'predict') {
      ctx.strokeStyle = '#059669'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(tc), Y(p.a * tc), 8 * f, 0, Math.PI * 2); ctx.stroke();
    }

    // 時刻カーソルと差
    const t = S.t;
    if (t > 0) {
      ctx.strokeStyle = COL.ink; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(t), Y(0)); ctx.lineTo(X(t), Y(S.road)); ctx.stroke(); ctx.setLineDash([]);
    }
    const yo = Y(C.distOt(p, t));
    if (hasAn()) {
      const ya = Y(C.distAn(cur(), t));
      if (ya - yo > 1) {
        ctx.strokeStyle = COL.gap; ctx.globalAlpha = w0 === 'gap' ? 0.9 : 0.55; ctx.lineWidth = (w0 === 'gap' ? 9 : 6) * f / 1.25;
        ctx.beginPath(); ctx.moveTo(X(t), yo); ctx.lineTo(X(t), ya); ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.fillStyle = COL.an; ctx.beginPath(); ctx.arc(X(t), ya, 5 * f, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = COL.ot; ctx.beginPath(); ctx.arc(X(t), yo, 5 * f, 0, Math.PI * 2); ctx.fill();
  }

  // ---------- 入力 ----------
  function localXY(canvas, e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  const snap50 = (m) => Math.round(m / 50) * 50;

  let roadDrag = false;
  el.road.addEventListener('pointerdown', (e) => {
    if (!S || S.step !== 'predict' || !S.rmap) return;
    roadDrag = true; el.road.setPointerCapture(e.pointerId); roadFlag(e);
  });
  el.road.addEventListener('pointermove', (e) => { if (roadDrag) roadFlag(e); });
  el.road.addEventListener('pointerup', () => { roadDrag = false; });
  el.road.addEventListener('pointercancel', () => { roadDrag = false; });
  function roadFlag(e) {
    const { x } = localXY(el.road, e);
    const R = S.rmap;
    const m = ((x - R.padL) / (R.w - R.padL - R.padR)) * S.road;
    setFlag(m);
  }
  function setFlag(m) {
    S.flag = clamp(snap50(m), 0, S.road);
    renderPanel(); invalidate();
  }

  let graphDrag = null;
  el.graph.addEventListener('pointerdown', (e) => {
    if (!S || !S.gmap || S.anim) return;
    const { x, y } = localXY(el.graph, e);
    const g = S.gmap;
    if (S.step === 'predict') {
      graphDrag = 'flag'; el.graph.setPointerCapture(e.pointerId);
      setFlag(((g.padT + g.H - y) / g.H) * S.road);
      return;
    }
    if (S.step === 'answer' && !S.ans.tapped) {
      const tc = catchT();
      const dx = x - g.X(tc), dy = y - g.Y(S.p.a * tc);
      if (Math.hypot(dx, dy) <= 30 * fs()) { S.ans.tapped = true; S.ans.msg = ''; }
      else S.ans.msg = 'そこは交点ではないよ。青い線と赤い線が交わる点をさがそう。';
      renderPanel(); invalidate();
      return;
    }
    if (S.sliderOn) {
      graphDrag = 'time'; el.graph.setPointerCapture(e.pointerId);
      setTime(((x - g.padL) / g.W) * S.tMax);
    }
  });
  el.graph.addEventListener('pointermove', (e) => {
    if (!graphDrag || !S) return;
    const { x, y } = localXY(el.graph, e);
    const g = S.gmap;
    if (graphDrag === 'flag') setFlag(((g.padT + g.H - y) / g.H) * S.road);
    else setTime(((x - g.padL) / g.W) * S.tMax);
  });
  el.graph.addEventListener('pointerup', () => { graphDrag = null; });
  el.graph.addEventListener('pointercancel', () => { graphDrag = null; });

  el.slider.addEventListener('input', () => setTime(Number(el.slider.value)));

  // キーボード(PC): ← → で1分ずつ、スペースでもう一度再生
  window.addEventListener('keydown', (e) => {
    if (!S || !el.title.hidden || !el.summary.hidden) return;
    if (e.target && e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      setTime(Math.round(S.t) + (e.key === 'ArrowLeft' ? -1 : 1));
      e.preventDefault();
    } else if (e.key === ' ') {
      if (S.sliderOn && (S.ranOnce || ['eq', 'answer', 'result', 'explain'].includes(S.step))) replay();
      e.preventDefault();
    }
  });

  $('btn-start').onclick = () => startRound('basic');
  $('btn-challenge').onclick = () => startRound('challenge');
  $('btn-quit').onclick = () => { if (S) S.anim = null; showTitle(); };
  window.addEventListener('resize', invalidate);
  // 縦向きではパネルの中身でグラフ欄の高さが変わるので、欄の大きさが変わったら描き直す
  if (window.ResizeObserver) { const ro = new ResizeObserver(invalidate); ro.observe(el.road); ro.observe(el.graph); }

  // ---------- ループ ----------
  function frame(now) {
    if (S && S.anim) {
      const A = S.anim;
      const k = Math.min(1, (now - A.start) / A.dur);
      S.t = A.from + (A.to - A.from) * k;
      S.reveal = Math.max(S.reveal, S.t);
      dirty = true;
      if (k >= 1) { S.anim = null; S.t = A.to; if (A.onEnd) A.onEnd(); }
    }
    if (dirty && S) {
      dirty = false;
      drawRoad(); drawGraph(); renderLive();
      el.slider.value = String(S.t);
      el.timeVal.textContent = `${fmtT(S.t)}分`;
    }
    requestAnimationFrame(frame);
  }
  // 動作確認用(URL に ?debug を付けたときだけ状態を見られるようにする)
  if (/[?&]debug\b/.test(location.search)) window.__oitsuke = () => S;
  showTitle();
  requestAnimationFrame(frame);
})();
