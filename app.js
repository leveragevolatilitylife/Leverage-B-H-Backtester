{
const $ = id => document.getElementById(id);
const E = window.LevEngine;
const DAY = 864e5;
const toDay = s => Math.round(Date.parse(s + 'T00:00:00Z') / DAY);
const ymd = d => E.ymd(d);
const pct = (x, k = 1) => isFinite(x) ? (x * 100).toFixed(k) + '%' : '—';
const num = (x, k = 2) => isFinite(x) ? x.toFixed(k) : '—';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = x => { if (!isFinite(x)) return '—'; const a = Math.abs(x); const s = a >= 1e8 ? (a / 1e8).toFixed(2) + ' 億' : a >= 1e4 ? (a / 1e4).toFixed(1) + ' 萬' : a.toFixed(0); return (x < 0 ? '−' : '') + s; };

const COLORS = { lev: '#c9805f', bh: '#8a97a6', USD: '#5B9BD9', CHF: '#c9805f', JPY: '#D9A54B', MIX: '#9C8AD6', LOW: '#5FB3A8', THR: '#C97B9C', coral: '#E8685E', grid: '#171e26', tick: '#55626f' };
const CCY_NAME = { USD: '美元', CHF: '瑞郎', JPY: '日圓', TWD: '台幣', MIX: '瑞郎日圓各半', LOW: '最低利率幣別', THR: '美元利率分界' };
const LEGS = c => c === 'MIX' || c === 'LOW' ? ['CHF', 'JPY'] : c === 'THR' ? LEGS($('thrAlt').value) : [c];            // 借款組成的幣別
const UP_NAME = c => c === 'MIX' ? '瑞郎與日圓' : c === 'LOW' || c === 'THR' ? '借款幣別' : CCY_NAME[c];      // 「…升值」用
const REB_NAME = { none: '不再平衡', daily: '每日', weekly: '每週', monthly: '每月', quarterly: '每季', yearly: '每年', band: '區間' };

// 各標的預設值
const DEF = {
  TW_ETF: { buyCost: 0.0285, sellCost: 0.1285, lev: 2, reb: 'band', bandA: 185, bandB: 210 },
  TW_STK: { buyCost: 0.0285, sellCost: 0.3285, lev: 1.8, reb: 'band', bandA: 185, bandB: 210 },
  US: { buyCost: 0.01, sellCost: 0.01, lev: 1.5, reb: 'monthly', bandA: 1.4, bandB: 1.6, mm: 25 },
  TAIL: { buyCost: 0.01, sellCost: 0.01, lev: 1.3, reb: 'monthly', bandA: 1.2, bandB: 1.4, mm: 30 },
};
const kindOf = a => a === 'TAIL' ? 'TAIL' : (a === '2330' || a === '2546') ? 'TW_STK' : (a === '0050' || a === '00713') ? 'TW_ETF' : 'US';

let data = null;
const st = { asset: '00713', ccy: 'CHF', report: 'native', scale: 'log', start: null, end: null };
const fields = ['sDrop', 'sFx', 'sRate', 'sMonths', 'intMode', 'intCycle', 'rateMode', 'lev', 'reb', 'bandA', 'bandB', 'fxCost', 'swMin', 'thrRate', 'thrAlt', 'twRateMode', 'twTier', 'twRate', 'callMR', 'spread', 'mm', 'buyCost', 'sellCost', 'divMode', 'divYield', 'whTax', 'capital', 'rf', 'start', 'end'];

const isTW = () => data.assets[st.asset].ccy === 'TWD';

function setSeg(id, attr, val) { $(id).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === val))); }

function applyDefaults(asset, keepDates) {
  const a = data.assets[asset];
  const k = asset === 'CUSTOM' ? (a.ccy === 'TWD' ? 'TW_ETF' : 'US') : kindOf(asset);
  const d = DEF[k];
  $('buyCost').value = d.buyCost; $('sellCost').value = d.sellCost;
  $('lev').value = d.lev; $('reb').value = d.reb; $('bandA').value = d.bandA; $('bandB').value = d.bandB;
  if (d.mm) $('mm').value = d.mm;
  $('divYield').value = a.dyDefault != null ? a.dyDefault : 0;
  if (!keepDates) { $('start').value = ymd(a.d[0]); $('end').value = ymd(a.d[a.d.length - 1]); }
}

function syncUI() {
  const a = data.assets[st.asset], tw = isTW();
  $('twLoan').classList.toggle('hide', !tw);
  $('usLoan').classList.toggle('hide', tw);
  $('repBox').classList.toggle('hide', tw);
  $('usDiv').classList.toggle('hide', tw || !!a.r || st.asset === 'CUSTOM');
  $('customBox').classList.toggle('hide', st.asset !== 'CUSTOM');
  $('bandBox').classList.toggle('hide', $('reb').value !== 'band');
  $('spreadBox').classList.toggle('hide', $('rateMode').value !== 'manual');
  $('lowBox').classList.toggle('hide', isTW() || (st.ccy !== 'LOW' && st.ccy !== 'THR'));
  $('swMinF').classList.toggle('hide', st.ccy !== 'LOW');
  $('thrBox').classList.toggle('hide', isTW() || st.ccy !== 'THR');
  {
    const hist = $('twRateMode').value === 'hist', tier = twTierOf(), tn = tier === 'lim' ? '限定標的' : '精選標的';
    $('twTierBox').classList.toggle('hide', !hist); $('twRateBox').classList.toggle('hide', hist);
    if (hist && data.rates.TWD_PLEDGE) {
      const d0 = toDay($('start').value) || 0;
      $('twRateHint').textContent = `${tn}：回測起點 ${twNow(tier, d0).toFixed(2)}%、現行 ${twNow(tier, 1e9).toFixed(2)}%，整筆借款隨公告利率浮動。2021 年以前依央行重貼現率推估。`;
    } else $('twRateHint').textContent = '';
    const tb = $('twRateTable');
    if (tb && !tb.dataset.done && data.rates.TWD_PLEDGE) {
      tb.dataset.done = 1;
      tb.innerHTML = data.rates.TWD_PLEDGE.map(x => `${ymd(x[0])} ${x[1].toFixed(2)}${x[2] !== x[1] ? '／' + x[2].toFixed(2) : ''}%${x[3] === 'est' ? '（推估）' : ''}`).join('、') + '（精選／限定）。';
    }
  }
  const im = $('intMode').value, cyc = tw ? `每 ${+$('intCycle').value || 18} 個月` : '每月';
  $('intHint').textContent = im === 'cap' ? `${cyc}把利息加進借款本金，不拿錢出來；槓桿會隨利息慢慢升高，要靠再平衡或漲幅拉回。`
    : im === 'sell' ? `${cyc}賣出標的支付利息，借款本金不變，持股慢慢變少。`
    : `${cyc}從帳戶外拿錢付息（例如薪水），借款本金不變；這些錢算追加投入。`;
  if (!tw && LEGS(st.ccy).every(c => data.rates[c])) {
    const m = $('rateMode').value;
    const one = c => { const cps = data.rates[c], b = cps[cps.length - 1][1], b0 = Math.max(0, b); return { b, r: m === 'manual' ? b + +$('spread').value : m === 'lite' ? b0 + 2.5 : b0 + 1.5 }; };
    const BN = { USD: '聯準會目標中點', CHF: 'SNB 政策利率', JPY: 'BOJ 政策利率' };
    const tail = `${m === 'pro' ? '借款超過第一級後自動分段加權。' : ''}負利率期間基準以 0 計${m === 'manual' ? '（自訂利差模式不設下限）' : ''}。`;
    if (st.ccy === 'THR') {
      const u = data.rates.USD, b = u[u.length - 1][1], alt = $('thrAlt').value, thr = +$('thrRate').value;
      $('rateHint').textContent = `美元基準利率（聯準會目標中點）低於 ${thr}% 時借美元，${thr}% 以上借${CCY_NAME[alt]}；收盤後依當天基準判斷，換幣時借款整筆換匯，成本為借款市值的 ${+$('fxCost').value}%。目前美元基準 ${b.toFixed(2)}%，應借${b < thr ? '美元' : CCY_NAME[alt]}。${tail}`;
    } else if (st.ccy === 'LOW') {
      const u = one('USD'), a = one('CHF'), j = one('JPY'), lo = [['美元', u.r], ['瑞郎', a.r], ['日圓', j.r]].sort((x, y) => x[1] - y[1])[0][0];
      $('rateHint').textContent = `每天比較美元、瑞郎、日圓的借款利率（依目前借款餘額的分級），新幣別至少便宜 ${+$('swMin').value} 個百分點才把借款整筆換過去，換匯成本為借款市值的 ${+$('fxCost').value}%；同利率時選基準利率較低的幣別。目前${m === 'pro' ? '第一級' : ''}借款利率：美元 ${u.r.toFixed(2)}%、瑞郎 ${a.r.toFixed(2)}%、日圓 ${j.r.toFixed(2)}%（最低：${lo}）。${tail}`;
    } else if (st.ccy === 'MIX') {
      const a = one('CHF'), j = one('JPY');
      $('rateHint').textContent = `借款市值一半瑞郎、一半日圓，各自計息；每次借款或還款時調回各半，之間隨匯率漂移。瑞郎基準（SNB）目前 ${a.b.toFixed(2)}%、日圓基準（BOJ）${j.b.toFixed(2)}%，${m === 'pro' ? '第一級' : ''}借款利率 ${a.r.toFixed(2)}% / ${j.r.toFixed(2)}%。各幣別分級依各自的借款餘額。${tail}`;
    } else {
      const { b, r } = one(st.ccy);
      $('rateHint').textContent = `${CCY_NAME[st.ccy]}基準（${BN[st.ccy]}）目前 ${b.toFixed(2)}%，${m === 'pro' ? '第一級' : ''}借款利率 ${r.toFixed(2)}%。${tail}`;
    }
  }
  $('bandALbl').textContent = tw ? '維持率下限 %' : '槓桿下限 x';
  $('bandBLbl').textContent = tw ? '維持率上限 %' : '槓桿上限 x';
  $('bandA').step = tw ? 1 : 0.05; $('bandB').step = tw ? 1 : 0.05;
  setSeg('ccySeg', 'c', st.ccy); setSeg('repSeg', 'r', st.report); setSeg('scaleSeg', 's', st.scale);
  const L = +$('lev').value;
  $('levOut').textContent = L.toFixed(2) + 'x';
  const mr = L > 1 ? L / (L - 1) : Infinity, eqr = 1 / L;
  $('levHint').textContent = tw
    ? (L > 1 ? `對應維持率 ${(mr * 100).toFixed(0)}%，借款 ＝ 自有資金 × ${(L - 1).toFixed(2)}` : '不借款')
    : (L > 1 ? `權益比 ${(eqr * 100).toFixed(1)}%，借款 ＝ 自有資金 × ${(L - 1).toFixed(2)}` : '不借款');
  const mm = +$('mm').value;
  $('mmHint').textContent = `可承受的最高槓桿 ${(100 / mm).toFixed(2)}x；從目標槓桿開始，標的約跌 ${L > 1 ? Math.max(0, (1 - (L - 1) / L / (1 - mm / 100)) * 100).toFixed(0) : '—'}% 會被要求減碼。`;
  if (tw && L > 1) {
    const call = +$('callMR').value / 100;
    $('levHint').textContent += `；標的約跌 ${Math.max(0, (1 - call / mr) * 100).toFixed(0)}% 觸及追繳。`;
  }
  $('divHint').textContent = a.r ? '策略報酬已含持股配息，不另計股利。' : tw ? '台股用實際除息金額（未扣二代健保與所得稅）。' : st.asset === 'CUSTOM' ? '自訂資料不另計股利。' : '美股價格不含息，以估計殖利率扣預扣稅後逐日計入。';
  $('assetNote').textContent = a.note || '';
}

const twTierOf = () => $('twTier').value === 'auto' ? (st.asset === '2546' ? 'lim' : 'sel') : $('twTier').value;
const twNow = (tier, d) => { const t = data.rates.TWD_PLEDGE; let v = t[0]; for (const x of t) if (x[0] <= d) v = x; return tier === 'lim' ? v[2] : v[1]; };
function params(over) {
  const tw = isTW();
  const p = {
    asset: st.asset, start: toDay($('start').value), end: toDay($('end').value), lev: +$('lev').value,
    loanCcy: tw ? 'TWD' : st.ccy, rateMode: $('rateMode').value, intMode: $('intMode').value, intCycle: +$('intCycle').value || 18, fxCost: +$('fxCost').value, swMin: +$('swMin').value, thrRate: +$('thrRate').value, thrAlt: $('thrAlt').value, twRate: +$('twRate').value, twRateMode: $('twRateMode').value, twTier: twTierOf(), twShift: 0, spread: { USD: +$('spread').value, CHF: +$('spread').value, JPY: +$('spread').value },
    reb: $('reb').value, buyCost: +$('buyCost').value, sellCost: +$('sellCost').value,
    callType: tw ? 'mr' : 'margin', callMR: +$('callMR').value, mm: +$('mm').value, divMode: $('divMode').value,
    divYield: st.asset === 'CUSTOM' ? 0 : +$('divYield').value, whTax: +$('whTax').value, capital: +$('capital').value || 1e6,
    report: tw ? 'native' : st.report,
  };
  const A = +$('bandA').value, B = +$('bandB').value;
  if (tw) { const lo = Math.max(A, B) / 100, hi = Math.min(A, B) / 100; p.bandLo = lo / (lo - 1); p.bandHi = hi > 1 ? hi / (hi - 1) : 99; }
  else { p.bandLo = Math.min(A, B); p.bandHi = Math.max(A, B); }
  return Object.assign(p, over || {});
}

/* ---------- 圖表 ---------- */
Chart.defaults.color = COLORS.tick; Chart.defaults.font.family = "'JetBrains Mono', monospace"; Chart.defaults.font.size = 11;
Chart.defaults.borderColor = COLORS.grid; Chart.defaults.animation = false;
const charts = {};
function sample(n, max = 1400, keep = []) { // keep：一定要保留的索引（追繳點）
  const step = Math.max(1, Math.ceil(n / max)); const set = new Set(keep);
  for (let k = 0; k < n; k += step) set.add(k); set.add(n - 1);
  return [...set].filter(k => k >= 0 && k < n).sort((a, b) => a - b);
}
// 追繳／強制減碼點：只在事件那天有值的散點資料集
function eventSet(idx, evMap, val, label) {
  return { label, data: idx.map(k => evMap.has(k) ? val(k, evMap.get(k)) : null), showLine: false, pointRadius: idx.map(k => evMap.has(k) ? 4.5 : 0),
    pointHoverRadius: 6, pointBackgroundColor: COLORS.coral, pointBorderColor: '#0a0e14', pointBorderWidth: 1.2, borderColor: COLORS.coral, spanGaps: false, order: -1, clip: false };
}
function lineChart(id, labels, sets, opt = {}) {
  const cfg = {
    type: 'line', data: { labels, datasets: sets.map(s => Object.assign({ pointRadius: 0, borderWidth: 1.6, tension: 0, spanGaps: true }, s)) },
    options: {
      responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { backgroundColor: '#10161d', borderColor: '#202932', borderWidth: 1, titleColor: '#e7edf3', bodyColor: '#8a97a6', callbacks: opt.tip ? { label: opt.tip } : {} } },
      scales: Object.assign({ x: { ticks: { maxTicksLimit: Math.max(3, Math.min(8, Math.floor($(id).parentNode.clientWidth / 120))), maxRotation: 0, callback: function (v) { const l = this.getLabelForValue(v); return l.slice(0, 7); } }, grid: { display: false } } }, opt.scales || {}),
    },
  };
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), cfg);
}

/* ---------- 計算與繪製 ---------- */
let timer = null;
function schedule() { syncUI(); clearTimeout(timer); timer = setTimeout(compute, 120); save(); }

function compute() {
  let p, o, m, mb;
  try {
    p = params(); o = E.run(data, p);
  } catch (e) { $('status').innerHTML = `<span class="neg">${esc(e.message)}</span><span></span>`; return; }
  m = E.metrics(o.days, o.twr, +$('rf').value); mb = E.metrics(o.days, o.bh, +$('rf').value);
  const tw = isTW(), a = data.assets[st.asset], ccy = o.ccy === 'TWD' ? '台幣' : '美元';
  const n = o.n;
  $('status').innerHTML = `<span><b>${esc(a.name)}</b> · ${ymd(o.days[0])} → ${ymd(o.days[n - 1])} · ${m.yrs.toFixed(1)} 年 · ${tw ? '質押' : CCY_NAME[st.ccy] + '融資'} ${p.lev.toFixed(2)}x · ${REB_NAME[p.reb]}再平衡</span><span>資料更新至 ${esc(data.updated)}</span>`;

  // KPI
  let worst = Infinity, maxLev = 0, levSum = 0;
  for (let k = 0; k < n; k++) { if (o.mr[k] < worst) worst = o.mr[k]; if (isFinite(o.lev[k]) && o.lev[k] > maxLev) maxLev = o.lev[k]; levSum += isFinite(o.lev[k]) ? o.lev[k] : 0; }
  let rateSum = 0; for (let k = 0; k < n; k++) rateSum += o.rate[k];
  const fin = o.eq[n - 1], bhFin = o.bh[n - 1];
  const intShare = o.cumInt[n - 1] / Math.max(1, fin - o.eq[0] + o.cumInt[n - 1]);
  const kp = [
    { k: '年化報酬', v: pct(m.cagr), c: `1x：${pct(mb.cagr)}`, hl: 1, neg: m.cagr < 0 },
    { k: '最大回撤', v: pct(m.mdd), c: `1x：${pct(mb.mdd)}`, neg: 1 },
    { k: 'Sharpe', v: num(m.sharpe), c: `1x：${num(mb.sharpe)}` },
    { k: `期末淨值（${ccy}）`, v: money(fin), c: o.cumExt[n - 1] > 0 ? `含外部付息 ${money(o.cumExt[n - 1])}；1x：${money(bhFin)}` : `1x：${money(bhFin)}`, neg: fin < o.eq[0] },
    tw ? { k: '最低維持率', v: isFinite(worst) ? (worst * 100).toFixed(0) + '%' : '—', c: `追繳線 ${$('callMR').value}%`, neg: worst * 100 < +$('callMR').value + 20 }
       : { k: '最高實際槓桿', v: maxLev.toFixed(2) + 'x', c: `上限 ${(100 / p.mm).toFixed(2)}x`, neg: maxLev > 0.8 * 100 / p.mm },
    { k: '追繳／強制減碼', v: o.calls + ' 次', c: o.dead ? '淨值曾歸零' : `再平衡 ${o.rebs} 次`, neg: o.calls > 0 },
    { k: `累計利息（${ccy}）`, v: money(o.cumInt[n - 1]), c: `平均借款利率 ${(rateSum / n).toFixed(2)}%` },
    tw ? { k: '累計交易成本', v: money(o.cumCost[n - 1]), c: `平均槓桿 ${(levSum / n).toFixed(2)}x` }
       : { k: `借款匯率損益（${ccy}）`, v: money(o.cumFx[n - 1]), c: st.ccy === 'USD' ? '美元借款無匯率風險' : `${UP_NAME(st.ccy)}升值＝虧損`, neg: o.cumFx[n - 1] < 0 },
  ];
  $('kpis').innerHTML = kp.map(x => `<div class="kpi${x.hl ? ' hl' : ''}"><div class="k">${x.k}</div><div class="v${x.neg && !x.hl ? ' neg' : ''}">${x.v}</div><div class="c">${x.c}</div></div>`).join('');

  // 幣別比較（美股）或利率敏感度（台股）
  const rows = [];
  const rowOf = (name, oo, me) => { const mm = E.metrics(oo.days, oo.twr, +$('rf').value); return { name, me, m: mm, o: oo }; };
  rows.push({ name: '1x 不借款', me: false, m: mb, o: { cumInt: [0], cumFx: [0], calls: 0, n: 1, twr: o.bh } });
  const extraSets = [];
  if (tw) {
    const hist = p.twRateMode === 'hist';
    for (const dr of [-2, -1, 0, 1, 2]) {
      const r = Math.max(0, p.twRate + dr);
      const oo = dr === 0 ? o : E.run(data, params(hist ? { twShift: dr } : { twRate: r }));
      const sg = dr ? `（${dr > 0 ? '+' : '−'}${Math.abs(dr)}%）` : '（目前）';
      rows.push(rowOf(hist ? (dr ? `歷年利率 ${dr > 0 ? '+' : '−'}${Math.abs(dr)}%` : '歷年利率（目前）') : `質押 ${r.toFixed(2)}%${sg}`, oo, dr === 0));
    }
    if (hist) { // 對照：全期固定在現行利率
      const cur = twNow(p.twTier, 1e9);
      rows.push(rowOf(`全期固定 ${cur.toFixed(2)}%（現行利率）`, E.run(data, params({ twRateMode: 'fixed', twRate: cur })), false));
    }
    $('cmpTitle').textContent = '質押利率敏感度';
    $('cmpSub').textContent = hist ? '同樣的槓桿與再平衡，歷年利率整條上下平移 1、2 個百分點（最低 0%），最後一列是全期都用現行利率的對照。' : '同樣的槓桿與再平衡，借款利率上下各 1、2 個百分點（最低 0%）。台股質押全期用固定利率，實際利率會隨央行與券商方案變動。';
  } else {
    for (const c of ['USD', 'CHF', 'JPY', 'MIX', 'LOW']) {
      const oo = c === st.ccy ? o : E.run(data, params({ loanCcy: c }));
      rows.push(rowOf(c === 'MIX' ? '瑞郎日圓各半' : c === 'LOW' ? `最低利率幣別（換 ${oo.nSwitch} 次）` : `${CCY_NAME[c]}借款`, oo, c === st.ccy));
      extraSets.push({ c, o: oo });
    }
    { // 美元利率分界：三種替代幣別都列出，圖上只畫目前選的那一種
      const thr = +$('thrRate').value, alt0 = $('thrAlt').value;
      for (const alt of ['CHF', 'JPY', 'MIX']) {
        const me = st.ccy === 'THR' && alt === alt0;
        const oo = me ? o : E.run(data, params({ loanCcy: 'THR', thrAlt: alt }));
        rows.push(rowOf(`美元 < ${thr}% 借美元，否則${CCY_NAME[alt]}（換 ${oo.nSwitch} 次）`, oo, me));
        if (alt === alt0) extraSets.push({ c: 'THR', o: oo });
      }
    }
    $('cmpTitle').textContent = '借款幣別比較';
    $('cmpSub').textContent = `同樣 ${p.lev.toFixed(2)}x、${REB_NAME[p.reb]}再平衡，只換借款幣別。瑞郎、日圓利率低，但借款幣別升值時債務會變重。`;
  }
  const rN = rows.map(r => r.o.twr);
  $('tCmp').innerHTML = `<thead><tr><th>方案</th><th>期末倍數</th><th>年化</th><th>波動</th><th>最大回撤</th><th>Sharpe</th><th>Calmar</th><th>累計利息</th><th>匯率損益</th><th>追繳</th></tr></thead><tbody>` +
    rows.map(r => { const last = r.o.twr.length - 1; return `<tr class="${r.me ? 'me' : ''}"><td>${esc(r.name)}</td><td>${num(r.o.twr[last] / r.o.twr[0])}x</td><td>${pct(r.m.cagr)}</td><td>${pct(r.m.vol)}</td><td class="neg">${pct(r.m.mdd)}</td><td>${num(r.m.sharpe)}</td><td>${num(r.m.calmar)}</td><td>${money(r.o.cumInt[r.o.cumInt.length - 1])}</td><td class="${r.o.cumFx[r.o.cumFx.length - 1] < 0 ? 'neg' : ''}">${money(r.o.cumFx[r.o.cumFx.length - 1])}</td><td>${r.o.calls}</td></tr>`; }).join('') + '</tbody>';

  // 付息方式比較
  {
    const rebSet = p.reb === 'none' ? ['none', tw ? 'band' : 'monthly'] : ['none', p.reb];
    const modes = [['cap', '不還（併入借款）'], ['sell', '賣股付息'], ['cash', '外部現金付息']];
    const rws = [];
    for (const rb of rebSet) for (const [im, nm] of modes) {
      const oo = rb === p.reb && im === p.intMode ? o : E.run(data, params({ reb: rb, intMode: im }));
      const mm = E.metrics(oo.days, oo.twr, +$('rf').value), last = oo.n - 1;
      rws.push({ me: rb === p.reb && im === p.intMode, nm, rb, mm, irr: E.irr(oo.flows), fin: oo.eq[last], ext: oo.cumExt[last], int: oo.cumInt[last], lev: oo.lev[last], calls: oo.calls, cap: oo.eq[0] });
    }
    const cycTxt = tw ? `每 ${p.intCycle} 個月結算一次利息` : 'IB 每月入帳一次利息';
    $('intSub').textContent = `${cycTxt}。同樣 ${p.lev.toFixed(2)}x 起始槓桿，比較利息到期時的三種處理方式，以及「不再平衡（純買借死）」和「${REB_NAME[rebSet[1]]}再平衡」兩種情境。`;
    const rbName = rb => rb === 'none' ? '不再平衡' : REB_NAME[rb] + (rb === 'band' ? ' ' + (tw ? `${Math.min(+$('bandA').value, +$('bandB').value)}–${Math.max(+$('bandA').value, +$('bandB').value)}%` : `${Math.min(+$('bandA').value, +$('bandB').value)}–${Math.max(+$('bandA').value, +$('bandB').value)}x`) : '');
    $('tInt').innerHTML = `<thead><tr><th>付息方式</th><th>再平衡</th><th>時間加權年化</th><th>IRR</th><th>最大回撤</th><th>Sharpe</th><th>期末淨值</th><th>外部付息</th><th>淨增值</th><th>累計利息</th><th>期末槓桿</th><th>追繳</th></tr></thead><tbody>` +
      rws.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${r.nm}</td><td>${esc(rbName(r.rb))}</td><td>${pct(r.mm.cagr)}</td><td>${pct(r.irr)}</td><td class="neg">${pct(r.mm.mdd)}</td><td>${num(r.mm.sharpe)}</td><td>${money(r.fin)}</td><td>${r.ext > 0 ? money(r.ext) : '—'}</td><td>${money(r.fin - r.cap - r.ext)}</td><td>${money(r.int)}</td><td>${isFinite(r.lev) ? r.lev.toFixed(2) + 'x' : '—'}</td><td>${r.calls}</td></tr>`).join('') + '</tbody>';
  }

  // 壓力測試
  stress(p, o, tw);
  last = { p, o, m, tw };
  renderExport();

  // 淨值圖
  const evMap = new Map(o.events.filter(e => e.k != null).map(e => [e.k, e]));
  const evLabel = tw ? '追繳' : '強制減碼';
  const idx = sample(n, 1400, [...evMap.keys()]), labels = idx.map(k => ymd(o.days[k]));
  const sets = [{ label: '1x 不借款', data: idx.map(k => o.bh[k]), borderColor: COLORS.bh, borderWidth: 1.3 }];
  const leg = [`<span><i style="background:${COLORS.bh}"></i>1x 不借款</span>`];
  if (tw) { sets.push({ label: `質押 ${p.lev.toFixed(2)}x`, data: idx.map(k => o.twr[k]), borderColor: COLORS.lev, borderWidth: 2 }); leg.push(`<span><i style="background:${COLORS.lev}"></i>質押 ${p.lev.toFixed(2)}x</span>`); }
  else for (const s of extraSets) {
    const me = s.c === st.ccy;
    sets.push({ label: s.c === 'MIX' ? '瑞郎日圓各半' : s.c === 'LOW' ? '最低利率幣別' : s.c === 'THR' ? `美元利率分界（${CCY_NAME[$('thrAlt').value]}）` : `${CCY_NAME[s.c]}借款`, data: idx.map(k => s.o.twr[k]), borderColor: COLORS[s.c], borderWidth: me ? 2.2 : 1.2, borderDash: me ? [] : [4, 3] });
    leg.push(`<span><i style="background:${COLORS[s.c]}"></i>${s.c === 'THR' ? `美元利率分界（${CCY_NAME[$('thrAlt').value]}）` : s.c === 'MIX' || s.c === 'LOW' ? CCY_NAME[s.c] : CCY_NAME[s.c] + '借款'} ${p.lev.toFixed(2)}x${me ? '（選取）' : ''}</span>`);
  }
  if (evMap.size) { sets.push(eventSet(idx, evMap, k => o.twr[k], evLabel)); leg.push(`<span><i style="background:${COLORS.coral};width:9px;height:9px;border-radius:50%"></i>${evLabel} ${evMap.size} 次</span>`); }
  $('eqLegend').innerHTML = leg.join('');
  $('eqSub').textContent = `${ccy}計價，初始自有資金 ${money(p.capital)}。${p.intMode === 'cash' ? '外部付息不計入報酬（時間加權）。' : ''}${tw ? '' : '虛線為未選取的借款幣別。'}`;
  lineChart('cEq', labels, sets, { scales: { y: { type: st.scale === 'log' ? 'logarithmic' : 'linear', ticks: { callback: v => money(v) }, grid: { color: COLORS.grid } } }, tip: c => ` ${c.dataset.label}：${money(c.parsed.y)}` });

  // 回撤
  const dd = E.drawdown(o.twr), ddb = E.drawdown(o.bh);
  lineChart('cDd', labels, [
    { label: '1x', data: idx.map(k => ddb[k] * 100), borderColor: COLORS.bh, borderWidth: 1.2 },
    { label: '槓桿', data: idx.map(k => dd[k] * 100), borderColor: COLORS.coral, backgroundColor: 'rgba(232,104,94,.12)', fill: 'origin' },
    ...(evMap.size ? [Object.assign(eventSet(idx, evMap, k => dd[k] * 100, evLabel), { pointBackgroundColor: '#e7edf3', borderColor: '#e7edf3' })] : []),
  ], { scales: { y: { max: 0, ticks: { callback: v => v + '%' }, grid: { color: COLORS.grid } } }, tip: c => ` ${c.dataset.label}：${c.parsed.y.toFixed(1)}%` });

  // 槓桿／維持率
  if (tw) {
    $('lvTitle').textContent = '維持率'; $('lvSub').textContent = `目標 ${(p.lev / (p.lev - 1) * 100).toFixed(0)}%，虛線為追繳線 ${p.callMR}%${p.reb === 'band' ? '與再平衡區間' : ''}。${o.calls ? '紅點為追繳當天、減碼前的收盤維持率。' : ''}`;
    const lines = [{ label: '維持率', data: idx.map(k => isFinite(o.mr[k]) ? o.mr[k] * 100 : null), borderColor: COLORS.lev },
      ...(evMap.size ? [eventSet(idx, evMap, (k, e) => e.mrPre != null && isFinite(e.mrPre) ? e.mrPre : null, `${evLabel}（減碼前維持率）`)] : []),
      { label: '追繳線', data: idx.map(() => p.callMR), borderColor: COLORS.coral, borderDash: [5, 4], borderWidth: 1 }];
    if (p.reb === 'band') { const A = +$('bandA').value, B = +$('bandB').value; lines.push({ label: '下限', data: idx.map(() => Math.min(A, B)), borderColor: COLORS.tick, borderDash: [2, 3], borderWidth: 1 }, { label: '上限', data: idx.map(() => Math.max(A, B)), borderColor: COLORS.tick, borderDash: [2, 3], borderWidth: 1 }); }
    lineChart('cLv', labels, lines, { scales: { y: { ticks: { callback: v => v + '%' }, grid: { color: COLORS.grid } } }, tip: c => ` ${c.dataset.label}：${c.parsed.y.toFixed(0)}%` });
  } else {
    $('lvTitle').textContent = '實際槓桿'; $('lvSub').textContent = `目標 ${p.lev.toFixed(2)}x，虛線為維持保證金 ${p.mm}% 對應的上限 ${(100 / p.mm).toFixed(2)}x。${o.calls ? '紅點為強制減碼當天、減碼前的實際槓桿。' : ''}`;
    lineChart('cLv', labels, [{ label: '實際槓桿', data: idx.map(k => isFinite(o.lev[k]) ? o.lev[k] : null), borderColor: COLORS.lev },
      ...(evMap.size ? [eventSet(idx, evMap, (k, e) => e.levPre != null && isFinite(e.levPre) ? e.levPre : null, `${evLabel}（減碼前槓桿）`)] : []),
      { label: '上限', data: idx.map(() => 100 / p.mm), borderColor: COLORS.coral, borderDash: [5, 4], borderWidth: 1 }],
      { scales: { y: { min: 1, ticks: { callback: v => v.toFixed(1) + 'x' }, grid: { color: COLORS.grid } } }, tip: c => ` ${c.dataset.label}：${c.parsed.y.toFixed(2)}x` });
  }

  // 匯率走勢（外幣融資才顯示）
  $('fxCard').classList.toggle('hide', tw);
  if (!tw) {
    const fd = data.fx.d; let j = 0;
    const at = (arr, d) => { while (j + 1 < fd.length && fd[j + 1] <= d) j++; while (j > 0 && fd[j] > d) j--; return arr[j]; };
    const pick = (arr, inv) => { j = 0; return idx.map(k => { const v = at(arr, o.days[k]); return v == null ? null : inv ? 1 / v : v; }); };
    const pairs = [
      { c: 'TWD', name: 'USD/TWD', vals: pick(data.fx.TWD, false), col: COLORS.bh },
      { c: 'CHF', name: 'USD/CHF', vals: pick(data.fx.CHF, true), col: COLORS.CHF },
      { c: 'JPY', name: 'USD/JPY', vals: pick(data.fx.JPY, true), col: COLORS.JPY },
    ];
    const mode = st.fxMode === 'raw' ? 'raw' : 'idx';
    setSeg('fxSeg', 'm', mode);
    const sets = [], leg = [];
    for (const q of pairs) {
      const base = q.vals.find(v => v != null), me = LEGS(st.ccy).includes(q.c), last = [...q.vals].reverse().find(v => v != null);
      if (base == null) continue;
      if (mode === 'raw' && q.c !== 'TWD' && !me) continue;  // 實際匯率：USD/TWD（左軸）＋借款幣別（右軸）
      if (mode === 'raw' && (st.ccy === 'MIX' || st.ccy === 'LOW' || st.ccy === 'THR') && q.c === 'TWD') continue; // 各半：USD/CHF（左軸）＋USD/JPY（右軸）
      const chg = last / base - 1;
      sets.push({ label: q.name, data: mode === 'idx' ? q.vals.map(v => v == null ? null : v / base * 100) : q.vals, raw: q.vals, base,
        borderColor: q.col, borderWidth: me ? 2.2 : 1.3, borderDash: q.c === 'TWD' || me ? [] : [4, 3], yAxisID: mode === 'raw' && (st.ccy === 'MIX' || st.ccy === 'LOW' || st.ccy === 'THR' ? q.c === 'JPY' : q.c !== 'TWD') ? 'y2' : 'y' });
      leg.push(`<span><i style="background:${q.col}"></i>${q.name} ${chg >= 0 ? '+' : ''}${(chg * 100).toFixed(1)}%${me ? '（借款幣別）' : ''}</span>`);
    }
    $('fxLegend').innerHTML = leg.join('');
    const loan = st.ccy === 'USD' ? '借美元沒有匯率風險；' : st.ccy === 'THR' ? '美元利率分界：借瑞郎／日圓的期間，USD/CHF、USD/JPY 下跌＝借款變重（見下方換幣紀錄）；' : st.ccy === 'LOW' ? '最低利率幣別：借瑞郎或日圓的期間，USD/CHF、USD/JPY 下跌＝借款變重（見下方換幣紀錄）；' : st.ccy === 'MIX' ? '借瑞郎＋日圓時，USD/CHF、USD/JPY 下跌＝該幣別升值＝換成美元的借款變多，兩者常同向但幅度不同；' : `借${CCY_NAME[st.ccy]}時，USD/${st.ccy} 下跌＝${CCY_NAME[st.ccy]}升值＝換成美元的借款變多；`;
    $('fxSub').textContent = `${loan}USD/TWD 影響台幣計價的淨值。${mode === 'idx' ? '起點＝100。' : st.ccy === 'USD' ? '' : st.ccy === 'MIX' || st.ccy === 'LOW' || st.ccy === 'THR' ? 'USD/CHF 用左軸、USD/JPY 用右軸（實際匯率模式不畫 USD/TWD）。' : `USD/TWD 用左軸、USD/${st.ccy} 用右軸。`}${pairs[0].vals[0] == null ? '台幣匯率資料自 2014 年起。' : ''}`;
    lineChart('cFx', labels, sets, {
      scales: mode === 'idx' ? { y: { ticks: { callback: v => v.toFixed(0) }, grid: { color: COLORS.grid } } }
        : { y: { ticks: { callback: v => v.toFixed(2) }, grid: { color: COLORS.grid } }, y2: { position: 'right', display: st.ccy !== 'USD', ticks: { callback: v => st.ccy === 'CHF' ? v.toFixed(2) : v.toFixed(0) }, grid: { display: false } } },
      tip: c => { const r = c.dataset.raw[c.dataIndex]; return r == null ? '' : ` ${c.dataset.label}：${r.toFixed(c.dataset.label === 'USD/CHF' ? 4 : 2)}（${r / c.dataset.base >= 1 ? '+' : ''}${((r / c.dataset.base - 1) * 100).toFixed(1)}%）`; },
    });
  }

  // 槓桿敏感度
  const maxL = tw ? 3 : Math.min(3, 100 / p.mm - 0.05);
  const Ls = []; for (let L = 1; L <= maxL + 1e-9; L += 0.1) Ls.push(+L.toFixed(2));
  const sw = Ls.map(L => { const oo = E.run(data, params({ lev: L })); const mm = E.metrics(oo.days, oo.twr, +$('rf').value); return { L, m: mm, calls: oo.calls }; });
  if (charts.cSw) charts.cSw.destroy();
  charts.cSw = new Chart($('cSw'), {
    type: 'line', data: { labels: Ls.map(L => L.toFixed(1) + 'x'), datasets: [
      { label: '年化報酬', data: sw.map(s => s.m.cagr * 100), borderColor: COLORS.lev, pointRadius: Ls.map(L => Math.abs(L - p.lev) < 0.051 ? 4 : 0), pointBackgroundColor: COLORS.lev, borderWidth: 2, yAxisID: 'y' },
      { label: '最大回撤', data: sw.map(s => s.m.mdd * 100), borderColor: COLORS.coral, pointRadius: 0, borderWidth: 1.6, yAxisID: 'y' },
      { label: 'Sharpe', data: sw.map(s => s.m.sharpe), borderColor: COLORS.USD, pointRadius: 0, borderWidth: 1.4, borderDash: [4, 3], yAxisID: 'y2' }] },
    options: { responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { backgroundColor: '#10161d', borderColor: '#202932', borderWidth: 1, callbacks: { label: c => c.dataset.yAxisID === 'y2' ? ` Sharpe：${c.parsed.y.toFixed(2)}` : ` ${c.dataset.label}：${c.parsed.y.toFixed(1)}%`, afterBody: it => { const s = sw[it[0].dataIndex]; return s.calls ? `追繳 ${s.calls} 次` : ''; } } } },
      scales: { x: { grid: { display: false } }, y: { ticks: { callback: v => v + '%' }, grid: { color: COLORS.grid } }, y2: { position: 'right', grid: { display: false } } } },
  });

  // 再平衡比較
  const rebs = ['none', 'daily', 'weekly', 'monthly', 'quarterly', 'yearly', 'band'];
  const rr = rebs.map(r => { const oo = r === p.reb ? o : E.run(data, params({ reb: r })); return { r, o: oo, m: E.metrics(oo.days, oo.twr, +$('rf').value) }; });
  const bandTxt = tw ? `${Math.min(+$('bandA').value, +$('bandB').value)}–${Math.max(+$('bandA').value, +$('bandB').value)}%` : `${Math.min(+$('bandA').value, +$('bandB').value)}–${Math.max(+$('bandA').value, +$('bandB').value)}x`;
  $('tReb').innerHTML = `<thead><tr><th>方式</th><th>年化</th><th>最大回撤</th><th>Sharpe</th><th>調整</th><th>追繳</th><th>交易成本</th></tr></thead><tbody>` +
    rr.map(x => `<tr class="${x.r === p.reb ? 'me' : ''}"><td>${REB_NAME[x.r]}${x.r === 'band' ? ' ' + bandTxt : ''}</td><td>${pct(x.m.cagr)}</td><td class="neg">${pct(x.m.mdd)}</td><td>${num(x.m.sharpe)}</td><td>${x.o.rebs}</td><td>${x.o.calls}</td><td>${money(x.o.cumCost[x.o.n - 1])}</td></tr>`).join('') + '</tbody>';

  // 逐年報酬
  const ya = E.annual(o.days, o.twr), yb = E.annual(o.days, o.bh);
  const maxAbs = Math.max(...ya.map(y => Math.abs(y.ret)), ...yb.map(y => Math.abs(y.ret)), 0.01);
  const bar = (v, col) => `<span class="bar" style="width:${Math.round(Math.abs(v) / maxAbs * 60)}px;background:${v < 0 ? COLORS.coral : col}"></span>`;
  $('tYr').innerHTML = `<thead><tr><th>年度</th><th>1x</th><th>槓桿</th><th>差</th></tr></thead><tbody>` +
    ya.map((y, i) => { const part = y.n < 200; const d = y.ret - yb[i].ret; return `<tr><td>${y.year}${part ? '*' : ''}</td><td class="${yb[i].ret < 0 ? 'neg' : ''}">${pct(yb[i].ret)}</td><td class="${y.ret < 0 ? 'neg' : ''}">${pct(y.ret)}${bar(y.ret, COLORS.lev)}</td><td class="${d < 0 ? 'neg' : ''}">${d >= 0 ? '+' : ''}${(d * 100).toFixed(1)}</td></tr>`; }).reverse().join('') + '</tbody>';

  // 成本圖與事件
  $('costSub').textContent = tw ? '累計利息與交易成本（左軸，台幣）與借款利率（右軸）。' : `累計利息與借款匯率損益（左軸，${ccy}）與${st.ccy === 'MIX' ? '瑞郎日圓加權平均' : st.ccy === 'LOW' || st.ccy === 'THR' ? '當時持有幣別的' : CCY_NAME[st.ccy]}借款利率（右軸）。${o.cc ? `借款幣別切換 ${o.nSwitch} 次，每次換匯成本計入交易成本。` : ''}`;
  const cs = [{ label: '累計利息', data: idx.map(k => -o.cumInt[k]), borderColor: COLORS.coral, yAxisID: 'y' }];
  if (tw) cs.push({ label: '累計交易成本', data: idx.map(k => -o.cumCost[k]), borderColor: COLORS.bh, yAxisID: 'y' });
  else cs.push({ label: '匯率損益', data: idx.map(k => o.cumFx[k]), borderColor: COLORS[st.ccy] === COLORS.lev ? COLORS.JPY : COLORS[st.ccy], yAxisID: 'y' });
  cs.push({ label: '借款利率', data: idx.map(k => o.rate[k]), borderColor: COLORS.USD, borderDash: [4, 3], borderWidth: 1.2, yAxisID: 'y2' });
  lineChart('cCost', labels, cs, { scales: { y: { ticks: { callback: v => money(v) }, grid: { color: COLORS.grid } }, y2: { position: 'right', ticks: { callback: v => v.toFixed(1) + '%' }, grid: { display: false } } },
    tip: c => c.dataset.yAxisID === 'y2' ? ` 借款利率：${c.parsed.y.toFixed(2)}%` : ` ${c.dataset.label}：${money(c.parsed.y)}` });
  const evs = [...o.events, ...(o.switches || []).map(w => ({ day: w.day, note: `借款幣別 ${CCY_NAME[w.from]} → ${CCY_NAME[w.to]}（${w.rFrom.toFixed(2)}% → ${w.rTo.toFixed(2)}%）` }))].sort((x, y) => x.day - y.day);
  $('events').innerHTML = evs.length ? evs.map(e => `<div><b>${ymd(e.day)}</b>${esc(e.note)}</div>`).join('') : '<div>這段期間沒有觸發追繳或強制減碼。</div>';
}


/* ---------- 壓力測試 ---------- */
// 歷史事件：[名稱, 起, 迄, 類別, 相關借款幣別]。股市事件以指數高低點界定；匯率事件以瑞郎／日圓兌美元的低點到高點界定（每日收盤）
const EVENTS = [
  ['網路泡沫', '2000-03-24', '2002-10-09', 'eq'], ['金融海嘯', '2007-10-09', '2009-03-09', 'eq'],
  ['2015 全球股災', '2015-04-27', '2015-08-24', 'eq'], ['2018 Q4 修正', '2018-09-20', '2018-12-24', 'eq'], ['COVID 崩跌', '2020-02-19', '2020-03-23', 'eq'],
  ['2022 升息熊市', '2022-01-03', '2022-10-14', 'eq'], ['2025 關稅衝擊', '2025-02-19', '2025-04-08', 'eq'],
  ['1995 日圓瑞郎飆升', '1995-02-03', '1995-04-18', 'fx', ['JPY', 'CHF']],
  ['1997 日圓急升', '1997-04-30', '1997-05-20', 'fx', ['JPY']],
  ['1998 LTCM 日圓套利平倉', '1998-08-11', '1998-10-19', 'fx', ['JPY', 'CHF']],
  ['2001 九一一', '2001-09-10', '2001-09-21', 'fx', ['CHF', 'JPY']],
  ['2008 貝爾斯登', '2007-12-20', '2008-03-17', 'fx', ['JPY', 'CHF']],
  ['2008 雷曼後日圓急升', '2008-09-30', '2008-10-27', 'fx', ['JPY']],
  ['2008 年底瑞郎日圓急升', '2008-11-21', '2008-12-30', 'fx', ['CHF', 'JPY']],
  ['2010 歐債危機', '2010-06-07', '2010-09-02', 'fx', ['CHF']],
  ['2011 瑞郎避險高峰', '2011-05-13', '2011-08-09', 'fx', ['CHF']],
  ['2015 瑞郎脫鉤', '2015-01-13', '2015-02-13', 'fx', ['CHF']],
  ['2016 日圓升值（含英國脫歐）', '2015-12-07', '2016-08-18', 'fx', ['JPY']],
  ['2022 日圓見頂反轉', '2022-10-20', '2023-01-13', 'fx', ['JPY']],
  ['2024 日圓套利平倉', '2024-07-10', '2024-08-05', 'fx', ['JPY']],
  ['2025 關稅 瑞郎日圓升值', '2025-01-10', '2025-04-21', 'fx', ['CHF', 'JPY']],
];
function shock(st0, s, f, dr, months, p, tw) {
  const A1 = st0.A * (1 - s / 100);
  const D1 = st0.D * (1 + f / 100) * (1 + Math.max(0, st0.r + dr) / 100 * months / 12);
  const E1 = A1 - D1, L = p.lev, sc = p.sellCost / 100;
  const mrPct = D1 > 0 ? A1 / D1 * 100 : Infinity, eqPct = A1 > 0 ? E1 / A1 * 100 : -Infinity;
  const call = tw ? mrPct < p.callMR : eqPct < p.mm;
  const lev = E1 > 0 ? A1 / E1 : Infinity;
  const warnLev = p.reb === 'band' ? p.bandHi : L * 1.1;
  const status = E1 <= 0 ? 'wipe' : call ? 'call' : lev > warnLev + 1e-9 ? 'warn' : 'ok';
  // 在同樣的匯率／利率衝擊下，標的累計跌到多少會追繳
  const Dfx = st0.D * (1 + f / 100) * (1 + Math.max(0, st0.r + dr) / 100 * months / 12);
  const sCall = tw ? 1 - p.callMR / 100 * Dfx / st0.A : 1 - Dfx / ((1 - p.mm / 100) * st0.A);
  const cash = E1 > 0 ? Math.max(0, A1 / L - E1) : D1 - A1 + A1 / L;
  const sell = E1 > 0 && lev > L ? (A1 - L * E1) / (1 - L * sc) : 0;
  return { A1, D1, E1, mrPct, eqPct, lev, status, sCall, cash, sell, chg: E1 / st0.E - 1 };
}
function stress(p0, o, tw) {
  // 最低利率幣別：衝擊套在回測最後一天持有的借款幣別
  const lowC = o.cc ? o.ccNames[o.cc[o.n - 1]] : null, p = lowC ? { ...p0, loanCcy: lowC } : p0;
  const n = o.n, fxLoan = !tw && p.loanCcy !== 'USD';
  $('sFxBox').classList.toggle('hide', !fxLoan);
  $('sFxLbl').textContent = p.loanCcy === 'MIX' ? '瑞郎、日圓同步升值 %' : lowC && lowC !== 'MIX' ? `目前借款幣別（${CCY_NAME[lowC]}）升值 %` : '融資貨幣升值 %';
  setSeg('sFromSeg', 'f', st.sFrom || 'target');
  const rNow = o.rate[n - 1];
  let st0;
  if ((st.sFrom || 'target') === 'last' && o.eq[n - 1] > 0) st0 = { A: o.A[n - 1], D: o.D[n - 1], E: o.eq[n - 1], r: rNow };
  else { const E0 = p.capital; st0 = { A: E0 * p.lev, D: E0 * (p.lev - 1), E: E0, r: rNow }; }
  const s = +$('sDrop').value || 0, f = fxLoan ? (+$('sFx').value || 0) : 0, dr = +$('sRate').value || 0, mo = +$('sMonths').value || 0;
  const R = shock(st0, s, f, dr, mo, p, tw);
  const ccy = o.ccy === 'TWD' ? '台幣' : '美元', loanName = tw ? '質押' : p.loanCcy === 'MIX' ? '瑞郎日圓各半融資' : CCY_NAME[p.loanCcy] + '融資';
  const startLev = st0.A / st0.E;
  const word = { ok: '仍在安全範圍', warn: '槓桿已超出再平衡區間，需要調整', call: tw ? '跌破追繳線，會被追繳' : '低於維持保證金，會被強制減碼', wipe: '淨值歸零' }[R.status];
  const parts = [`標的跌 ${s}%`]; if (fxLoan) parts.push(`${UP_NAME(p.loanCcy)}${p.loanCcy === 'MIX' ? '同步' : ''}升值 ${f}%`); if (dr || mo) parts.push(`利率 ${rNow.toFixed(2)}% ${dr >= 0 ? '+' : '−'}${Math.abs(dr)} 個百分點持續 ${mo} 個月`);
  $('sVerdict').innerHTML = `從 <b>${startLev.toFixed(2)}x</b> 的${loanName}持倉出發，${esc(parts.join('、'))}：淨值 <b class="${R.chg < 0 ? 'neg' : ''}">${pct(R.chg)}</b>，<b>${word}</b>。${R.status !== 'wipe' ? `同樣的匯率與利率條件下，標的累計跌 <b>${pct(R.sCall, 0)}</b> 就會${tw ? '追繳' : '被強制減碼'}。` : ''}`;
  const kp = [
    { k: `衝擊後淨值（${ccy}）`, v: money(R.E1), c: `原本 ${money(st0.E)}`, neg: R.E1 < st0.E },
    tw ? { k: '衝擊後維持率', v: isFinite(R.mrPct) ? R.mrPct.toFixed(0) + '%' : '—', c: `追繳線 ${p.callMR}%`, neg: R.mrPct < p.callMR + 20 }
       : { k: '衝擊後權益比', v: isFinite(R.eqPct) ? R.eqPct.toFixed(1) + '%' : '—', c: `維持保證金 ${p.mm}%`, neg: R.eqPct < p.mm + 5 },
    { k: '衝擊後槓桿', v: isFinite(R.lev) ? R.lev.toFixed(2) + 'x' : '—', c: `目標 ${p.lev.toFixed(2)}x`, neg: R.status !== 'ok' },
    { k: '回到目標槓桿需要', v: money(R.cash), c: R.sell > 0 ? `或賣股 ${money(R.sell)}` : '不需調整', neg: R.cash > 0 },
  ];
  $('sKpis').innerHTML = kp.map(x => `<div class="kpi"><div class="k">${x.k}</div><div class="v${x.neg ? ' neg' : ''}">${x.v}</div><div class="c">${x.c}</div></div>`).join('');

  // 熱圖：標的跌幅 × 匯率（外幣借款）或 利率（台幣／美元借款）
  const drops = [0, 10, 20, 30, 40, 50, 60];
  const cols = fxLoan ? [-10, 0, 5, 10, 15, 20, 30] : [0, 1, 2, 3, 4, 6];
  $('hTitle').textContent = fxLoan ? `標的跌幅 × ${UP_NAME(p.loanCcy)}升值` : '標的跌幅 × 利率上升';
  $('hSub').textContent = fxLoan ? `格內為淨值變化；利率條件同上（+${dr} 個百分點、${mo} 個月）。負的升值＝${UP_NAME(p.loanCcy)}貶值。${p.loanCcy === 'MIX' ? '假設瑞郎與日圓同幅度升值。' : ''}` : `格內為淨值變化；利率上升持續 ${mo} 個月。`;
  const head = `<thead><tr><th>跌幅＼${fxLoan ? '升值' : '利率'}</th>${cols.map(c => `<th>${fxLoan ? (c > 0 ? '+' : '') + c + '%' : '+' + c}</th>`).join('')}</tr></thead>`;
  $('tHeat').innerHTML = head + '<tbody>' + drops.map(d => `<tr><td>−${d}%</td>${cols.map(c => {
    const x = fxLoan ? shock(st0, d, c, dr, mo, p, tw) : shock(st0, d, 0, c, mo, p, tw);
    const me = d === s && (fxLoan ? c === f : c === dr);
    return `<td class="h-${x.status}${me ? ' h-me' : ''}" title="槓桿 ${isFinite(x.lev) ? x.lev.toFixed(2) + 'x' : '—'}">${x.E1 <= 0 ? '歸零' : pct(x.chg, 0)}</td>`;
  }).join('')}</tr>`).join('') + '</tbody>';

  // 歷史事件重演（含資料期間最大回撤）
  const a = data.assets[st.asset], first = a.d[0], last = a.d[a.d.length - 1];
  const fxLoanH = !tw && p0.loanCcy !== 'USD', LOWH = p0.loanCcy === 'LOW' || p0.loanCcy === 'THR';
  const legs = fxLoanH ? LEGS(p0.loanCcy) : [];
  const ev = EVENTS.filter(e => e[3] === 'eq' || (fxLoanH && e[4].some(c => legs.includes(c))))
    .map(([nm, s0, e0, g]) => [nm, toDay(s0), toDay(e0), g]).filter(([, s0, e0]) => s0 >= first && e0 <= last);
  { // 1x 序列的最大回撤期間
    const full = E.run(data, params({ start: first, end: last, lev: 1 }));
    let pk = 0, best = 0, bs = 0, be = 0;
    for (let k = 1; k < full.n; k++) { if (full.bh[k] > full.bh[pk]) pk = k; const dd = full.bh[k] / full.bh[pk] - 1; if (dd < best) { best = dd; bs = pk; be = k; } }
    if (be > bs + 1) ev.push(['資料期間最大回撤', full.days[bs], full.days[be], 'eq']);
  }
  const fd = data.fx.d;
  const fxIdx = d => { let lo = 0, hi = fd.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (fd[m] <= d) lo = m; else hi = m - 1; } return lo; };
  const rows = ev.map(([nm, s0, e0, g]) => {
    let oo; try { oo = E.run(data, params({ start: s0, end: e0 })); } catch (e) { return null; }
    const k = oo.n - 1, mm = E.metrics(oo.days, oo.twr);
    let worst = Infinity, maxLev = 0; for (let j = 0; j < oo.n; j++) { if (oo.mr[j] < worst) worst = oo.mr[j]; if (isFinite(oo.lev[j]) && oo.lev[j] > maxLev) maxLev = oo.lev[j]; }
    let fxc = null, fxMax = null;
    if (fxLoanH && LOWH) { // 最低利率幣別：依每天實際持有的幣別累積匯率變化（持有美元的日子不變）
      let x = 1; fxc = 0; fxMax = 0;
      for (let j = 1; j < oo.n; j++) {
        const c = oo.ccNames[oo.cc[j - 1]], i1 = fxIdx(oo.days[j]), i0 = fxIdx(oo.days[j - 1]);
        if (c !== 'USD') x *= LEGS(c).reduce((t, q) => t + data.fx[q][i1] / data.fx[q][i0] / LEGS(c).length, 0);
        fxMax = Math.max(fxMax, x - 1);
      }
      fxc = x - 1;
    } else if (fxLoanH) { // 借款幣別兌美元：期末變化、期間內（相對起點）最大升幅；各半＝兩幣別平均
      const i0 = fxIdx(s0), i1 = fxIdx(e0), chg = i => legs.reduce((t, c) => t + (data.fx[c][i] / data.fx[c][i0] - 1) / legs.length, 0);
      fxc = chg(i1); fxMax = 0; for (let i = i0; i <= i1; i++) fxMax = Math.max(fxMax, chg(i));
    }
    return { nm, g, s0, e0, lr: oo.twr[k] / oo.twr[0] - 1, br: oo.bh[k] / oo.bh[0] - 1, mdd: mm.mdd, worst, maxLev, calls: oo.calls, dead: oo.dead, fxc, fxMax };
  }).filter(Boolean);
  const cn = p0.loanCcy === 'MIX' ? '瑞郎日圓平均' : LOWH ? '持有的借款幣別' : CCY_NAME[p0.loanCcy];
  const nc = 6 + (fxLoanH ? 2 : 0);
  const hHead = `<thead><tr><th rowspan="2">事件<br><span class="hint">期間</span></th><th rowspan="2" title="標的本身（不借款）在事件期間的報酬">標的報酬<br><span class="hint">不借款</span></th><th colspan="4">目前的槓桿設定</th>${fxLoanH ? `<th colspan="2">${cn}兌美元<br><span class="hint">＋＝升值，借款變重</span></th>` : ''}</tr>`
    + `<tr><th title="依目前設定，事件開始日以目標槓桿進場，到結束日的報酬">報酬</th><th title="事件期間淨值從高點的最大跌幅">最大回撤</th>`
    + `<th title="${tw ? '事件期間維持率（擔保品市值 ÷ 借款）的最低點；低於追繳線會強制減碼' : '事件期間實際槓桿（持股 ÷ 淨值，含匯率影響）的最高點'}">${tw ? '最低維持率' : '最高實際槓桿'}</th><th title="事件期間觸發追繳／強制減碼的次數">追繳次數</th>`
    + (fxLoanH ? `<th title="事件結束日相對開始日">期末</th><th title="事件期間內相對開始日的最大升幅">期間最大</th>` : '') + `</tr></thead>`;
  const row = r => `<tr><td title="${ymd(r.s0)} → ${ymd(r.e0)}">${esc(r.nm)}<br><span class="hint">${ymd(r.s0)} → ${ymd(r.e0)}</span></td><td class="${r.br < 0 ? 'neg' : ''}">${pct(r.br)}</td><td class="${r.lr < 0 ? 'neg' : ''}">${r.dead ? '歸零' : pct(r.lr)}</td><td class="neg">${pct(r.mdd)}</td><td>${tw ? (isFinite(r.worst) ? (r.worst * 100).toFixed(0) + '%' : '—') : r.maxLev.toFixed(2) + 'x'}</td><td class="${r.calls ? 'neg' : ''}">${r.calls}</td>`
    + (fxLoanH ? `<td class="${r.fxc > 0 ? 'neg' : ''}">${r.fxc > 0 ? '+' : ''}${(r.fxc * 100).toFixed(1)}%</td><td class="${r.fxMax > 0.005 ? 'neg' : ''}">+${(r.fxMax * 100).toFixed(1)}%</td>` : '') + `</tr>`;
  const grp = (g, title) => { const rr = rows.filter(r => r.g === g); return rr.length ? `<tr class="grp"><td colspan="${nc}">${title}</td></tr>` + rr.map(row).join('') : ''; };
  const fxNote = !fxLoanH ? `<tr class="grp"><td colspan="${nc}">匯率事件：${tw ? '台股質押借台幣' : '借美元'}，沒有借款匯率風險，不列出</td></tr>` : '';
  const body = grp('eq', '股市事件（以指數高低點界定）') + grp('fx', `匯率事件（以${LOWH ? LEGS(p0.loanCcy).map(c => CCY_NAME[c]).join('或') : cn}兌美元低點到高點界定）`) + fxNote;
  $('tHist').innerHTML = hHead + '<tbody>' + (rows.length ? body : `<tr><td colspan="${nc}">這個標的的資料期間內沒有收錄的事件。</td></tr>`) + '</tbody>';
}
$('sFromSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.sFrom = b.dataset.f; schedule(); });


/* ---------- 輸出 CSV 與回測設定 ---------- */
let last = null;
const EX_CHECKS = ['exBh', 'exNav', 'exLev', 'exMr', 'exRate'];
const RATE_MODE = { pro: 'IBKR Pro 分級（基準＋分級利差，基準負值以 0 計）', lite: 'IBKR Lite（基準＋2.5%）', manual: '自訂利差' };
const INT_MODE = { cap: '不還，到期併入借款（買借死）', sell: '到期賣股付息', cash: '到期用外部現金付息' };
const BENCH = { USD: '聯準會目標利率中點', CHF: 'SNB 政策利率', JPY: 'BOJ 政策利率', MIX: 'SNB 與 BOJ 政策利率（各自計息）', LOW: '聯準會目標利率中點、SNB、BOJ 政策利率（取最低）', THR: '聯準會目標利率中點（分界）與 SNB／BOJ 政策利率' };
function localStamp() { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`; }
function bandText(tw) { const A = +$('bandA').value, B = +$('bandB').value; return tw ? `維持率 ${Math.min(A, B)}–${Math.max(A, B)}%` : `槓桿 ${Math.min(A, B)}–${Math.max(A, B)}x`; }
function autoName(p, tw) {
  const code = st.asset === 'CUSTOM' ? 'Custom' : st.asset === 'TAIL' ? 'Strategic Tail Risk' : st.asset;
  const loan = tw ? (p.twRateMode === 'hist' ? `質押元大歷年${p.twTier === 'lim' ? '限定' : '精選'}` : `質押${p.twRate}%`) : `${p.loanCcy === 'MIX' ? 'CHF+JPY各半' : p.loanCcy === 'LOW' ? '最低利率幣別' : p.loanCcy === 'THR' ? `USD<${p.thrRate}%否則${p.thrAlt === 'MIX' ? 'CHF+JPY' : p.thrAlt}` : p.loanCcy}融資${p.rateMode === 'pro' ? 'Pro' : p.rateMode === 'lite' ? 'Lite' : '+' + p.spread.CHF + '%'}`;
  const reb = p.reb === 'band' ? (tw ? `區間${Math.min(+$('bandA').value, +$('bandB').value)}-${Math.max(+$('bandA').value, +$('bandB').value)}%` : `區間${Math.min(+$('bandA').value, +$('bandB').value)}-${Math.max(+$('bandA').value, +$('bandB').value)}x`) : REB_NAME[p.reb];
  const im = p.intMode === 'cap' ? '' : p.intMode === 'sell' ? ' 賣股付息' : ' 外部付息';
  return `${code} ${p.lev.toFixed(2)}x ${loan} ${reb}${im}${p.report === 'TWD' && !tw ? ' TWD' : ''}`;
}
function settingsRows() {
  const { p, o, m, tw } = last, a = data.assets[st.asset], n = o.n;
  let rs = 0; for (let k = 0; k < n; k++) rs += o.rate[k];
  const rows = [
    ['平台', "Leverage B&H Backtester（leveragevolatilitylife.github.io/Leverage-B-H-Backtester）"],
    ['匯出時間', localStamp()], ['資料更新至', data.updated],
    ['標的', `${a.name}（${st.asset}）`], ['標的資料', a.note || ''],
    ['計價幣別', o.ccy === 'TWD' ? '台幣' : '美元'],
    ['回測期間', `${ymd(o.days[0])} → ${ymd(o.days[n - 1])}（${n} 個交易日）`],
    ...(() => { const ex = exportSeries(), k = ex.days.length; return k && (ex.days[0] !== o.days[0] || k !== n) ? [['輸出期間', `${ymd(ex.days[0])} → ${ymd(ex.days[k - 1])}（${k} 個台股交易日；進場時的持倉狀態延續自回測起點）`]] : []; })(),
    ['目標槓桿', `${p.lev.toFixed(2)}x` + (tw && p.lev > 1 ? `（維持率 ${(p.lev / (p.lev - 1) * 100).toFixed(0)}%）` : !tw && p.lev > 1 ? `（權益比 ${(100 / p.lev).toFixed(1)}%）` : '')],
    ['借款方式', tw ? '元大證金質押' : p.loanCcy === 'MIX' ? 'IB 外幣融資，瑞郎（CHF）與日圓（JPY）各借一半（每次借還款調回各半）' : p.loanCcy === 'THR' ? `IB 外幣融資，美元基準利率低於 ${p.thrRate}% 時借美元，否則借${CCY_NAME[p.thrAlt]}（換匯成本 ${p.fxCost}%；期間切換 ${o.nSwitch} 次）` : p.loanCcy === 'LOW' ? `IB 外幣融資，借美元、瑞郎、日圓中利率最低的幣別（新幣別至少便宜 ${p.swMin} 個百分點才整筆換過去，換匯成本 ${p.fxCost}%；期間切換 ${o.nSwitch} 次）` : `IB 外幣融資，借 ${CCY_NAME[p.loanCcy]}（${p.loanCcy}）`],
    ['借款利率', tw ? (p.twRateMode === 'hist' ? `元大證金歷年專案利率（${p.twTier === 'lim' ? '限定' : '精選'}標的；2021 年以前依央行重貼現率推估；現行 ${twNow(p.twTier, 1e9).toFixed(2)}%）` : `固定年利率 ${p.twRate}%`) : `${RATE_MODE[p.rateMode]}；基準＝${BENCH[p.loanCcy]}${p.rateMode === 'manual' ? `；利差 +${p.spread.CHF}%` : ''}`],
    ['平均借款利率', `${(rs / n).toFixed(3)}%`],
    ['付息方式', `${INT_MODE[p.intMode]}；${tw ? `每 ${p.intCycle} 個月結算` : 'IB 每月入帳'}`],
    ['再平衡', p.reb === 'band' ? `區間：${bandText(tw)} 超出才調回目標` : p.reb === 'none' ? '不再平衡（只在追繳時減碼）' : `${REB_NAME[p.reb]}（新週期第一個交易日收盤調回目標）`],
    [tw ? '追繳維持率' : '維持保證金', tw ? `${p.callMR}%（收盤跌破即賣股還款回目標槓桿）` : `${p.mm}%（權益比低於此值即賣股還款回目標槓桿）`],
    ['交易成本', `買進 ${p.buyCost}%／賣出 ${p.sellCost}%`],
    ['股利', (p.divMode === 'repay' ? '先還借款' : '再投入') + (a.r ? '（策略報酬已含配息）' : tw ? '（實際除息金額）' : st.asset === 'CUSTOM' ? '（自訂資料不另計）' : `；估計殖利率 ${p.divYield}%、預扣稅 ${p.whTax}%`)],
    ['初始自有資金', `${p.capital}`],
    ['報酬口徑', '時間加權日報酬（外部付息不算報酬）；日期由新到舊排列，最後一列為進場日，報酬為 0'],
    ['日期對齊', $('exAlign').selectedOptions[0].textContent],
    ['數值格式', $('exFmt').value === 'pct' ? '百分比' : '小數'],
    ['結果：年化報酬', pct(m.cagr, 2)], ['結果：年化波動', pct(m.vol, 2)], ['結果：最大回撤', pct(m.mdd, 2)],
    ['結果：Sharpe', `${num(m.sharpe)}（無風險利率 ${$('rf').value}%）`],
    ['結果：追繳／再平衡次數', `${o.calls}／${o.rebs}`],
  ];
  return rows;
}
function exportSeries() {
  const { p, o, tw } = last, n = o.n, align = $('exAlign').value;
  const cols = { r: [], bh: [], nav: [], lev: [], mr: [], rate: [] };
  let days = Array.from(o.days);
  let idx = days.map((_, k) => k);
  if (align !== 'native' && !tw) {
    const cal = data.assets['0050'].d.filter(d => d >= o.days[0] && d <= o.days[n - 1] + (align === 'tw1' ? 4 : 0));
    const out = []; let j = 0;
    for (const t of cal) { // 同日：取 ≤ t 的最後一筆；下一日：取 < t 的最後一筆
      while (j + 1 < n && (align === 'tw' ? o.days[j + 1] <= t : o.days[j + 1] < t)) j++;
      if (align === 'tw' ? o.days[j] <= t : o.days[j] < t) out.push([t, j]);
    }
    days = out.map(x => x[0]); idx = out.map(x => x[1]);
  }
  for (let i = 0; i < days.length; i++) {
    const k = idx[i], k0 = i ? idx[i - 1] : k;
    cols.r.push(i ? o.twr[k] / o.twr[k0] - 1 : 0);
    cols.bh.push(i ? o.bh[k] / o.bh[k0] - 1 : 0);
    cols.nav.push(o.twr[k] / o.twr[idx[0]]);
    cols.lev.push(o.lev[k]); cols.mr.push(tw ? o.mr[k] * 100 : (o.A[k] > 0 ? (o.A[k] - o.D[k]) / o.A[k] * 100 : 0)); cols.rate.push(o.rate[k]);
  }
  return { days, cols };
}
const csvCell = v => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function buildCSV(withSettings) {
  const { tw } = last, name = ($('exName').value || '').trim() || autoName(last.p, tw);
  const { days, cols } = exportSeries(), pctFmt = $('exFmt').value === 'pct';
  const fr = x => isFinite(x) ? (pctFmt ? (x * 100).toFixed(6) : x.toFixed(8)) : '';
  const hdr = ['Date', name], use = [['r', fr]];
  if ($('exBh').checked) { hdr.push(`${data.assets[st.asset].name} 1x`); use.push(['bh', fr]); }
  if ($('exNav').checked) { hdr.push(`${name} 淨值`); use.push(['nav', x => x.toFixed(6)]); }
  if ($('exLev').checked) { hdr.push(`${name} 實際槓桿`); use.push(['lev', x => isFinite(x) ? x.toFixed(4) : '']); }
  if ($('exMr').checked) { hdr.push(`${name} ${tw ? '維持率%' : '權益比%'}`); use.push(['mr', x => isFinite(x) ? x.toFixed(2) : '']); }
  if ($('exRate').checked) { hdr.push(`${name} 借款利率%`); use.push(['rate', x => x.toFixed(4)]); }
  // 日期由新到舊；回測設定放在資料欄右側（隔一個空欄），不佔 A、B 欄
  const set = withSettings ? [['回測設定', '內容'], ...settingsRows()] : [];
  const side = i => set.length ? ',,' + (set[i] ? set[i].map(csvCell).join(',') : ',') : '';
  const lines = [hdr.map(csvCell).join(',') + side(0)];
  for (let i = days.length - 1, r = 1; i >= 0; i--, r++) lines.push([ymd(days[i]), ...use.map(([c, f]) => f(cols[c][i]))].join(',') + side(r));
  for (let r = days.length + 1; r < set.length; r++) lines.push(','.repeat(hdr.length) + side(r).slice(1));
  return { text: lines.join('\n'), rows: days.length, name };
}
function configJSON() {
  const { p, tw } = last;
  const readable = {}; for (const [k, v] of settingsRows()) readable[k] = v;
  const params = { ...p, startDate: ymd(p.start), endDate: ymd(p.end) };
  return JSON.stringify({ platform: 'Leverage B&H Backtester', version: 1, exported: localStamp(), dataUpdated: data.updated, seriesName: ($('exName').value || '').trim() || autoName(p, tw), settings: readable, params, ui: snapshot() }, null, 2);
}
function renderExport() {
  if (!last) return;
  const { tw } = last;
  $('exName').placeholder = autoName(last.p, tw);
  $('exAlign').disabled = tw;
  $('exAlignHint').textContent = tw ? '台股標的本來就是台股交易日。'
    : $('exAlign').value === 'native' ? '美股交易日；放進以台股交易日為主的回測平台前，建議選台股交易日對齊。'
    : $('exAlign').value === 'tw' ? '美股假日或台股假日之間的報酬會複利合併到下一個台股交易日。同一個日期的美股收盤其實晚於台股收盤。'
    : '每個台股交易日只放進「前一個美股交易日以前」的報酬，對應台股收盤時實際已知的資訊，避免日期造成的前視。';
  if (!tw && $('exAlign').value !== 'native' && last.o.days[0] < data.assets['0050'].d[0])
    $('exAlignHint').textContent += ` 台股交易日曆從 ${ymd(data.assets['0050'].d[0])} 開始，若要從那天以目標槓桿進場，請把回測開始日改成同一天。`;
  const rows = settingsRows();
  $('exSettings').textContent = rows.map(([k, v]) => `${k}：${v}`).join('\n');
  const c = buildCSV(false), ls = c.text.split('\n');
  $('exPreview').textContent = (ls.length > 9 ? [...ls.slice(0, 5), '…', ...ls.slice(-3)] : ls).join('\n') + `\n\n共 ${c.rows} 列`;
}
function fileBase() { const { p } = last, d = new Date(), z = x => String(x).padStart(2, '0'); return `lev_bh_${st.asset}_${p.lev.toFixed(2)}x_${p.loanCcy}_${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}`; }
function download(name, text, type) {
  try {
    const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type }));
    const el = document.createElement('a'); el.href = url; el.download = name; document.body.appendChild(el); el.click(); el.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    $('exMsg').textContent = `已下載 ${name}。如果沒有開始下載（例如在 Claude 預覽中），請改用「複製」。`;
  } catch (e) { $('exMsg').textContent = '這個環境不允許下載，請改用「複製」。'; }
}
async function copy(text, what) {
  try { await navigator.clipboard.writeText(text); $('exMsg').textContent = `已複製${what}。`; }
  catch (e) { $('exMsg').textContent = '瀏覽器不允許寫入剪貼簿，請改用下載。'; }
}
$('exDl').addEventListener('click', () => { if (last) download(fileBase() + '.csv', buildCSV(true).text, 'text/csv;charset=utf-8'); });
$('exCopy').addEventListener('click', () => { if (last) copy(buildCSV(true).text, ' CSV（含回測設定）'); });
$('exDlCfg').addEventListener('click', () => { if (last) download(fileBase() + '_settings.json', configJSON(), 'application/json'); });
$('exCopyCfg').addEventListener('click', () => { if (last) copy(configJSON(), '設定（JSON）'); });
$('exApply').addEventListener('click', () => {
  try {
    const j = JSON.parse($('exImport').value), ui = j.ui || j;
    if (!restore(ui)) throw new Error(ui && ui.st && ui.st.asset === 'CUSTOM' ? '自訂資料需要重新上傳 CSV' : '找不到對應的標的');
    syncUI(); compute(); save(); $('exMsg').textContent = `已套用設定${j.exported ? `（匯出於 ${j.exported}）` : ''}。`;
  } catch (e) { $('exMsg').textContent = '無法套用：' + e.message; }
});
for (const id of ['exName', 'exAlign', 'exFmt', ...EX_CHECKS]) $(id).addEventListener('input', () => { renderExport(); save(); });

/* ---------- 自訂 CSV ---------- */
function parseCSV(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const parts = line.split(/[,\t;]/).map(s => s.trim().replace(/^"|"$/g, ''));
    if (parts.length < 2) continue;
    const t = Date.parse(parts[0].replace(/\//g, '-') + (parts[0].length <= 10 ? 'T00:00:00Z' : ''));
    const v = parseFloat(parts[1].replace('%', ''));
    if (!isFinite(t) || !isFinite(v)) continue;
    rows.push([Math.round(t / DAY), parts[1].includes('%') ? v / 100 : v]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  const ded = rows.filter((r, i) => i === 0 || r[0] !== rows[i - 1][0]);
  if (ded.length < 30) throw new Error('有效資料少於 30 列');
  let kind = $('customKind').value;
  if (kind === 'auto') kind = ded.every(r => Math.abs(r[1]) < 0.5) ? 'ret' : 'px';
  const asset = { name: '自訂資料', ccy: $('customCcy').value, market: $('customCcy').value === 'TWD' ? 'TW' : 'US', d: ded.map(r => r[0]), note: `自訂上傳，${ded.length} 列，判斷為${kind === 'ret' ? '日報酬' : '價格'}。` };
  if (kind === 'ret') { asset.r = ded.map(r => r[1]); asset.r[0] = 0; } else asset.c = ded.map(r => r[1]);
  return asset;
}
$('csvFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try { data.assets.CUSTOM = parseCSV(await f.text()); $('customMsg').textContent = data.assets.CUSTOM.note; applyDefaults('CUSTOM'); schedule(); }
  catch (err) { $('customMsg').textContent = '讀取失敗：' + err.message; }
});
$('customCcy').addEventListener('change', () => { if (data.assets.CUSTOM) { data.assets.CUSTOM.ccy = $('customCcy').value; schedule(); } });

/* ---------- 事件 ---------- */
$('asset').addEventListener('change', () => {
  const v = $('asset').value;
  if (v === 'CUSTOM' && !data.assets.CUSTOM) { st.asset = v; data.assets.CUSTOM = null; syncCustomEmpty(); return; }
  st.asset = v; applyDefaults(v); schedule();
});
function syncCustomEmpty() {
  $('customBox').classList.remove('hide');
  $('status').innerHTML = '<span>請上傳 CSV（日期, 價格或日報酬）。</span><span></span>';
}
for (const id of fields) $(id).addEventListener('input', () => { if (st.asset === 'CUSTOM' && !data.assets.CUSTOM) return; schedule(); });
$('ccySeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.ccy = b.dataset.c; schedule(); });
$('repSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.report = b.dataset.r; schedule(); });
$('fxSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.fxMode = b.dataset.m; schedule(); });
$('scaleSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.scale = b.dataset.s; schedule(); });
document.querySelector('.presets').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const a = data.assets[st.asset]; if (!a) return;
  const last = a.d[a.d.length - 1];
  $('end').value = ymd(last);
  $('start').value = b.dataset.y === 'all' ? ymd(a.d[0]) : ymd(Math.max(a.d[0], last - Math.round(+b.dataset.y * 365.25)));
  schedule();
});

/* ---------- 記住設定 ---------- */
const KEY = 'lev-bh-backtester-v1';
function snapshot() { const s = { st: { ...st } }; for (const id of fields) s[id] = $(id).value; s.customCcy = $('customCcy').value; s.ex = { name: $('exName').value, align: $('exAlign').value, fmt: $('exFmt').value }; for (const id of EX_CHECKS) s.ex[id] = $(id).checked; return s; }
function save() { try { localStorage.setItem(KEY, JSON.stringify(snapshot())); } catch (e) { } }
function restore(s) {
  if (!s || !s.st || !data.assets[s.st.asset]) return false;
  Object.assign(st, s.st); $('asset').value = st.asset;
  for (const id of fields) if (s[id] != null) $(id).value = s[id];
  if (s.ex) { $('exName').value = s.ex.name || ''; if (s.ex.align) $('exAlign').value = s.ex.align; if (s.ex.fmt) $('exFmt').value = s.ex.fmt; for (const id of EX_CHECKS) if (s.ex[id] != null) $(id).checked = !!s.ex[id]; }
  return true;
}
window.claude?.hot?.snapshot?.(() => snapshot());

/* ---------- 載入資料 ---------- */
async function load() {
  const res = await fetch('data.json');
  if (!res.ok) throw new Error('data.json 讀取失敗 ' + res.status);
  const reader = res.body.getReader(); let got = 0; const chunks = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; $('status').firstElementChild.textContent = `資料載入中… ${(got / 1024).toFixed(0)} KB`; }
  const buf = new Uint8Array(got); let off = 0; for (const c of chunks) { buf.set(c, off); off += c.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}
function boot(hotData) {
  load().then(d => {
    data = d;
    $('dataStamp').textContent = `資料更新至 ${d.updated}`;
    let ok = false;
    if (hotData && hotData.st) ok = restore(hotData);
    if (!ok) { try { ok = restore(JSON.parse(localStorage.getItem(KEY))); } catch (e) { } }
    if (!ok) { $('asset').value = st.asset; applyDefaults(st.asset); }
    syncUI(); compute();
  }).catch(e => { $('status').innerHTML = `<span class="neg">${esc(e.message)}</span><span></span>`; });
}
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? null);
}
