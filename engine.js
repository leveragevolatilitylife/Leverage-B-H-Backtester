/* 槓桿存股回測引擎（質押 / 外幣融資）
 * 瀏覽器與 Node 共用：瀏覽器掛在 window.LevEngine，Node 用 module.exports。
 * 所有金額以「標的計價幣別」計算（台股＝TWD、美股＝USD），需要時再換算台幣。
 */
(function (root) {
  'use strict';
  const DAY = 86400000;

  // 依日期（epoch days）查詢最後一筆已知值；arr 需遞增
  function makeAsof(days, vals) {
    let i = 0;
    return function (d) {
      if (d < days[0]) return vals[0];
      while (i + 1 < days.length && days[i + 1] <= d) i++;
      while (i > 0 && days[i] > d) i--;
      return vals[i];
    };
  }
  // 利率變動點 [[day, pct], ...] → 查詢函式（回傳年化 %）
  function makeRate(cps) {
    const d = cps.map(x => x[0]), v = cps.map(x => x[1]);
    return makeAsof(d, v);
  }
  function ymd(day) { return new Date(day * DAY).toISOString().slice(0, 10); }
  function periodKey(day, freq) {
    const dt = new Date(day * DAY), y = dt.getUTCFullYear(), m = dt.getUTCMonth();
    if (freq === 'monthly') return y * 12 + m;
    if (freq === 'quarterly') return y * 4 + Math.floor(m / 3);
    if (freq === 'yearly') return y;
    if (freq === 'weekly') return Math.floor((day + 3) / 7); // 週一起算
    return day;
  }

  /* 把資產資料整理成逐日的「價格報酬」與「股利報酬」 */
  function assetSeries(data, key, p) {
    const a = data.assets[key];
    const n = a.d.length, days = a.d, pr = new Float64Array(n), dr = new Float64Array(n);
    if (a.r) { for (let i = 1; i < n; i++) pr[i] = a.r[i]; }
    else {
      for (let i = 1; i < n; i++) {
        pr[i] = a.c[i] / a.c[i - 1] - 1;
        if (a.dv) dr[i] = a.dv[i] / a.c[i - 1];
      }
      if (!a.dv && p.divYield) { // 美股：年化殖利率扣預扣稅後，依日曆天數均攤
        const y = p.divYield / 100 * (1 - (p.whTax || 0) / 100);
        for (let i = 1; i < n; i++) dr[i] = y * (days[i] - days[i - 1]) / 365;
      } else if (a.dv && p.divTax) {
        for (let i = 1; i < n; i++) dr[i] *= (1 - p.divTax / 100);
      }
    }
    return { days, pr, dr, ccy: a.ccy, market: a.market };
  }

  /* 主回測
   * p: {asset, start, end (epoch days), lev, loanCcy:'TWD'|'USD'|'CHF'|'JPY',
   *     twRate, twRateMode:'fixed'|'hist', twTier:'sel'|'lim', twShift, spread:{USD,CHF,JPY}, reb:'none'|'daily'|'weekly'|'monthly'|'quarterly'|'yearly'|'band',
   *     bandLo, bandHi (以槓桿倍數表示), buyCost, sellCost (%), callType:'mr'|'margin',
   *     callMR (%), mm (%), divMode:'reinvest'|'repay', divYield, whTax, divTax, capital, report:'native'|'TWD'}
   */
  function run(data, p) {
    const s = assetSeries(data, p.asset, p);
    if (p.report === 'TWD' && s.ccy === 'USD') { // 台幣換算需有匯率資料
      const k = data.fx.TWD.findIndex(v => v != null);
      if (k >= 0 && p.start < data.fx.d[k]) p = Object.assign({}, p, { start: data.fx.d[k] });
      const rate0 = makeAsof(data.fx.d, data.fx.TWD.map(v => v == null ? NaN : v))(Math.max(p.start, data.fx.d[k]));
      p = Object.assign({}, p, { capital: (p.capital || 1) / rate0, _capTWD: p.capital || 1 });
    }
    let i0 = 0; while (i0 < s.days.length && s.days[i0] < p.start) i0++;
    let i1 = s.days.length - 1; while (i1 > 0 && s.days[i1] > p.end) i1--;
    if (i1 - i0 < 2) throw new Error('所選區間資料不足');

    const fxd = data.fx.d;
    const twdOf = makeAsof(fxd, data.fx.TWD.map((v, i, arr) => v == null ? null : v));
    // 借款可以分成多個幣別（'MIX'＝瑞郎、日圓各半）：每個幣別各自記帳、計息、換匯；每次借還款都把各幣別調回目標比例
    // 'LOW'＝美元、瑞郎、日圓三者中借款利率最低的幣別（依當天利率與目前借款餘額的分級；同利率時不換，換幣時借款整筆換匯）
    const LOW = p.loanCcy === 'LOW';
    // 'THR'＝美元基準利率（聯準會目標中點）低於 p.thrRate 時借美元，否則借 p.thrAlt（'CHF'|'JPY'|'MIX'）
    const THR = p.loanCcy === 'THR', thrAlt = p.thrAlt || 'CHF', thrRate = p.thrRate ?? 2.5;
    const DYN = LOW || THR;
    const legs = (p.loanCcy === 'MIX' ? [['CHF', 0.5], ['JPY', 0.5]] : DYN ? [['USD', 0], ['CHF', 0], ['JPY', 0]] : [[p.loanCcy, 1]]).map(([c, w]) => ({
      c, w, fxOf: c === 'TWD' || c === 'USD' ? () => 1 : makeAsof(fxd, data.fx[c]), bm: c === 'TWD' ? null : makeRate(data.rates[c]),
    }));
    // 外幣借款利率：
    //  'pro'  ＝ IBKR Pro 分級：基準利率（負值以 0 計）＋分級利差，依借款餘額分段加權
    //  'lite' ＝ IBKR Lite：基準＋2.5%（不分級）
    //  'manual' ＝ 基準＋自訂利差
    const TIERS = { // [上限（借款幣別）, 利差 %]，IBKR Pro 2026-12 公告
      USD: [[1e5, 1.5], [1e6, 1.0], [5e7, 0.75], [Infinity, 0.5]],
      CHF: [[9e4, 1.5], [9e5, 1.0], [4.6e7, 0.75], [Infinity, 0.5]],
      JPY: [[1.1e7, 1.5], [1.14e8, 1.0], [5.7e9, 0.75], [Infinity, 0.5]],
    };
    // 台股質押利率：'fixed'（預設，全期 p.twRate）或 'hist'（元大證金歷年專案利率 data.rates.TWD_PLEDGE，
    // 精選／限定標的依 p.twTier，加上 p.twShift 個百分點；已借部位隨公告利率浮動）
    const tp = data.rates && data.rates.TWD_PLEDGE;
    const twHist = p.twRateMode === 'hist' && tp ? makeAsof(tp.map(x => x[0]), tp.map(x => x[p.twTier === 'lim' ? 2 : 1])) : null;
    const twRateAt = d => twHist ? Math.max(0, twHist(d) + (p.twShift || 0)) : p.twRate;
    const mode = p.rateMode || 'manual';
    const legRate = (g, d, debt) => {
      if (g.c === 'TWD') return twRateAt(d);
      const b = g.bm(d);
      if (mode === 'manual') return b + ((p.spread || {})[g.c] || 0);
      const b0 = Math.max(0, b);
      if (mode === 'lite') return b0 + 2.5;
      const t = TIERS[g.c]; debt = debt > 0 ? debt : 0;
      if (debt <= t[0][0]) return b0 + t[0][1];
      let lo = 0, acc = 0;
      for (const [hi, sp] of t) { const amt = Math.min(debt, hi) - lo; if (amt <= 0) break; acc += amt * Math.max(b0 + sp, hi === Infinity || sp <= 0.5 ? 0.75 : 0); lo = hi; }
      return acc / debt;
    };

    const L = Math.max(1, p.lev);
    const bc = (p.buyCost || 0) / 100, sc = (p.sellCost || 0) / 100;
    const cap = p.capital || 1;
    // 利息處理：'cap'＝到期併入借款（借新還舊、不還息）；'sell'＝到期賣股付息；'cash'＝到期用外部現金付息
    // 付息週期：台股質押預設 18 個月；IB 每月入帳一次（月初）
    const intMode = p.intMode || 'cap';
    const cycle = Math.max(1, Math.round(p.loanCcy === 'TWD' ? (p.intCycle || 18) : 1));
    const ym = d => { const t = new Date(d * DAY); return [t.getUTCFullYear() * 12 + t.getUTCMonth(), t.getUTCDate()]; };
    const [m0, dom0] = ym(s.days[i0]);
    const dueKey = d => { // 第幾個付息週期（台股以撥款日起算的週年月；IB 以曆月）
      const [m, dom] = ym(d);
      if (p.loanCcy !== 'TWD') return m;
      return Math.floor((m - m0 - (dom < dom0 ? 1 : 0)) / cycle);
    };

    // 初始建倉：自有資金 cap 買進後質押／融資，借款回買到 L 倍（只計「借款買進」部分的手續費）
    let A = cap * L, dead = false;
    for (const g of legs) { g.fx = g.fxOf(s.days[i0]); g.Dl = 0; g.acc = 0; }
    const prin = () => legs.reduce((t, g) => t + g.Dl * g.fx, 0);          // 借款本金（標的幣別）
    const accB = () => legs.reduce((t, g) => t + g.acc * g.fx, 0);         // 應計未付利息（標的幣別）
    const setPrin = P => { for (const g of legs) g.Dl = g.w * P / g.fx; };  // 依目標比例重設各幣別本金
    const rateNow = d => { const P = prin(); return P > 1e-12 ? legs.reduce((t, g) => t + legRate(g, d, g.Dl) * g.Dl * g.fx, 0) / P : legs.reduce((t, g) => t + legRate(g, d, g.Dl) * g.w, 0); };
    const repay = R => { // 用標的幣別 R 還款：先還本金（各幣別調回目標比例），多的抵應計利息，再多的轉回持股
      let P = prin() - R;
      if (P < 0) {
        let ex = -P; P = 0; const ab = accB();
        if (ab > 0) { const f = Math.min(1, ex / ab); for (const g of legs) g.acc *= 1 - f; ex -= Math.min(ex, ab); }
        A += ex;
      }
      setPrin(P);
    };
    const fxSw = (p.fxCost ?? 0.02) / 100; // 換幣成本（借款市值的 %）：IB 換匯手續費約 0.002%＋買賣價差
    let act = -1, switches = 0, cumSw = 0;
    const pickLow = (d, P) => { // 回傳利率最低的幣別索引；同利率時選基準利率較低者
      let best = -1, br = Infinity, bb = Infinity;
      legs.forEach((g, j) => {
        const r = legRate(g, d, P / g.fx), b = g.bm(d);
        if (r < br - 1e-6 || (Math.abs(r - br) <= 1e-6 && (j === act || (best !== act && b < bb)))) { best = j; br = r; bb = b; }
      });
      if (act >= 0 && legRate(legs[act], d, P / legs[act].fx) - br < Math.max(1e-6, p.swMin ?? 0.1)) return act; // 至少便宜 swMin 個百分點才換（預設 0.1）
      return best;
    };
    // 動態借款幣別：act＝目前狀態索引，ccNames[act]＝該狀態的幣別名稱，W[act]＝各幣別權重（USD, CHF, JPY）
    const ccNames = LOW ? ['USD', 'CHF', 'JPY'] : THR ? ['USD', thrAlt] : null;
    const W = LOW ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : THR ? [[1, 0, 0], thrAlt === 'MIX' ? [0, 0.5, 0.5] : thrAlt === 'JPY' ? [0, 0, 1] : [0, 1, 0]] : null;
    const pickThr = d => legs[0].bm(d) < thrRate - 1e-9 ? 0 : 1;
    const pick = (d, P) => LOW ? pickLow(d, P) : pickThr(d);
    const setW = j => { act = j; W[j].forEach((w, t) => { legs[t].w = w; }); };
    const extra = A - cap;
    if (DYN) setW(pick(s.days[i0], extra));
    setPrin(extra);
    A -= extra * bc;
    let cumInt = 0, cumFx = 0, cumCost = extra * bc, cumDiv = 0, cumExt = 0, calls = 0, rebs = 0, pays = 0;
    let lastKey = periodKey(s.days[i0], p.reb), lastDue = dueKey(s.days[i0]);
    const n = i1 - i0 + 1;
    const out = { days: new Int32Array(n), eq: new Float64Array(n), twr: new Float64Array(n), A: new Float64Array(n), D: new Float64Array(n),
      lev: new Float64Array(n), mr: new Float64Array(n), rate: new Float32Array(n), bh: new Float64Array(n),
      cumInt: new Float64Array(n), cumFx: new Float64Array(n), cumCost: new Float64Array(n), cumExt: new Float64Array(n), events: [], flows: [],
      cc: DYN ? new Int8Array(n) : null, switches: [] };
    let bh = cap, twr = cap, prevE = cap;
    const eqNow = () => A - prin() - accB();
    const rec = (k, d) => {
      const P = prin(), D = P + accB(), E = A - D;
      out.days[k] = d; out.eq[k] = E; out.twr[k] = twr; out.A[k] = A; out.D[k] = D; out.bh[k] = bh;
      out.lev[k] = E > 0 ? A / E : Infinity; out.mr[k] = P > 1e-12 ? A / P : Infinity;
      out.rate[k] = rateNow(d); if (out.cc) out.cc[k] = act; out.cumInt[k] = cumInt; out.cumFx[k] = cumFx; out.cumCost[k] = cumCost; out.cumExt[k] = cumExt;
    };
    out.flows.push([s.days[i0], -cap]);
    rec(0, s.days[i0]);
    const targetTrade = (Ltarget) => { // 調到目標槓桿（以含應計利息的淨值計）
      const E = eqNow();
      if (E <= 0) return 0;
      let x;
      const want = Ltarget * E - A;
      if (want > 0) { x = want / (1 - bc + Ltarget * bc); A += x * (1 - bc); setPrin(prin() + x); cumCost += x * bc; }
      else if (want < 0) {
        const y = -want / (1 - Ltarget * sc); // 賣出市值 y，還款 y(1-sc)
        const yy = Math.min(y, A);
        A -= yy; cumCost += yy * sc; x = -yy;
        repay(yy * (1 - sc));
      } else x = 0;
      return x;
    };

    for (let k = 1; k < n; k++) {
      const i = i0 + k, d = s.days[i], dPrev = s.days[i - 1];
      const dtDays = d - dPrev;
      let ext = 0;
      for (const g of legs) {
        // 1) 計息：本金按前一日利率單利累計，到期才處理
        const intLoan = g.Dl * legRate(g, dPrev, g.Dl) / 100 * dtDays / 365;
        g.acc += intLoan;
        // 2) 匯率：借款幣別升值＝虧損
        const fxNew = g.fxOf(d);
        cumFx -= (g.Dl + g.acc) * (fxNew - g.fx);
        cumInt += intLoan * fxNew;
        g.fx = fxNew;
      }
      // 2b) 最低利率幣別：利率排序改變就把借款整筆換到新幣別（應計利息留在原幣別，到付息日結清）
      if (DYN && !dead) {
        const P = prin(), j = pick(d, P);
        if (j !== act) {
          const from = ccNames[act], rf = rateNow(d), c = P * fxSw;
          setW(j);
          setPrin(P + c); cumCost += c; cumSw += c; switches++;
          out.switches.push({ day: d, k, from, to: ccNames[j], rFrom: rf, rTo: rateNow(d) });
        }
      }
      // 3) 標的漲跌與股利
      A *= 1 + s.pr[i];
      bh *= 1 + s.pr[i] + s.dr[i];
      const div = A / (1 + s.pr[i]) * s.dr[i];
      cumDiv += div;
      if (p.divMode === 'repay' && prin() + accB() > 0) {
        const pay = Math.min(div, prin() + accB()), ab = accB();
        const pa = Math.min(ab, pay);
        if (ab > 0) for (const g of legs) g.acc *= 1 - pa / ab;
        if (pay - pa > 0) setPrin(prin() - (pay - pa));
        A += div - pay;
      } else A += div;
      // 4) 付息日
      const dk = dueKey(d);
      if (dk !== lastDue && accB() > 0 && !dead) {
        const amt = accB();
        if (intMode === 'cap') for (const g of legs) g.Dl += g.acc;
        else if (intMode === 'sell') { const y = Math.min(A, amt / (1 - sc)); A -= y; cumCost += y * sc; }
        else { ext = amt; cumExt += amt; out.flows.push([d, -amt]); }
        for (const g of legs) g.acc = 0;
        pays++;
      }
      lastDue = dk;

      let E = eqNow();
      if (E <= 0 && !dead) {
        dead = true; out.events.push({ day: d, k, type: 'wipe', note: '淨值歸零' });
        A = 0; for (const g of legs) { g.Dl = 0; g.acc = 0; } E = 0;
      }
      if (!dead) {
        // 5) 追繳 / 保證金不足 → 賣股還款回到目標槓桿（看本金：台股維持率＝市值÷借款本金；IB 看已入帳的借款）
        const D = prin();
        const mr = D > 0 ? A / D * 100 : Infinity, eqr = A > 0 ? (A - D) / A * 100 : 100;
        const breach = p.callType === 'mr' ? (D > 0 && mr < p.callMR) : (eqr < p.mm);
        let done = false;
        if (breach && L > 1) {
          const levBefore = A / E;
          targetTrade(L);
          calls++; done = true;
          out.events.push({ day: d, k, type: 'call', mrPre: mr, levPre: levBefore, note: (p.callType === 'mr' ? `維持率 ${mr.toFixed(0)}%` : `權益比 ${eqr.toFixed(1)}%`) + ` → 減碼至 ${L.toFixed(2)}x（原 ${levBefore.toFixed(2)}x）` });
        }
        // 6) 定期／區間再平衡
        if (!done && L > 1 && p.reb !== 'none') {
          const key = periodKey(d, p.reb);
          let go = false;
          if (p.reb === 'band') { const lv = A / E; go = lv < p.bandLo || lv > p.bandHi; }
          else go = key !== lastKey;
          lastKey = key;
          if (go) { targetTrade(L); rebs++; }
        }
        E = eqNow();
      }
      // 時間加權報酬：外部付息視為當日投入，不算報酬
      twr = prevE > 0 ? twr * (E - ext) / prevE : 0;
      prevE = E;
      rec(k, d);
    }
    out.flows.push([s.days[i1], out.eq[n - 1]]);
    out.n = n; out.calls = calls; out.rebs = rebs; out.pays = pays; out.cumDiv = cumDiv; out.dead = dead; out.cap = cap;
    out.ccy = s.ccy; out.nSwitch = switches; out.ccNames = ccNames;
    // 換算台幣
    if (p.report === 'TWD' && s.ccy === 'USD') {
      const conv = (arr) => { for (let k = 0; k < n; k++) { const t = twdOf(out.days[k]); arr[k] = arr[k] * t; } };
      const arrs = [out.eq, out.twr, out.A, out.D, out.bh, out.cumInt, out.cumFx, out.cumCost, out.cumExt];
      arrs.forEach(conv);
      const f = (p._capTWD || cap) / out.eq[0]; // 初始資金視為台幣金額
      arrs.forEach(arr => { for (let k = 0; k < n; k++) arr[k] *= f; });
      out.flows = out.flows.map(([d, v]) => [d, v * twdOf(d) * f]);
      out.ccy = 'TWD';
    }
    return out;
  }

  function metrics(days, eq, rf) {
    const n = eq.length; rf = (rf || 0) / 100;
    const yrs = (days[n - 1] - days[0]) / 365.25;
    const tot = eq[n - 1] / eq[0];
    const cagr = tot > 0 ? Math.pow(tot, 1 / yrs) - 1 : -1;
    let sum = 0, sum2 = 0, dsum2 = 0, cnt = 0, peak = eq[0], mdd = 0, mddDay = days[0], uiSum = 0;
    for (let k = 1; k < n; k++) {
      const r = eq[k - 1] > 0 ? eq[k] / eq[k - 1] - 1 : 0;
      sum += r; sum2 += r * r; if (r < 0) dsum2 += r * r; cnt++;
      if (eq[k] > peak) peak = eq[k];
      const dd = peak > 0 ? eq[k] / peak - 1 : -1;
      if (dd < mdd) { mdd = dd; mddDay = days[k]; }
      uiSum += dd * dd;
    }
    const ppy = cnt / yrs;
    const mean = sum / cnt, vol = Math.sqrt(Math.max(0, sum2 / cnt - mean * mean)) * Math.sqrt(ppy);
    const dvol = Math.sqrt(dsum2 / cnt) * Math.sqrt(ppy);
    const annMean = mean * ppy;
    const ui = Math.sqrt(uiSum / cnt);
    return { cagr, vol, mdd, mddDay, sharpe: vol > 0 ? (annMean - rf) / vol : 0, sortino: dvol > 0 ? (annMean - rf) / dvol : 0,
      calmar: mdd < 0 ? cagr / -mdd : 0, upi: ui > 0 ? (cagr - rf) / ui : 0, tot, yrs };
  }
  // 資金加權報酬（XIRR）：flows＝[[day, 金額]]，投入為負、期末淨值為正
  function irr(flows) {
    const t0 = flows[0][0];
    const npv = r => flows.reduce((a, [d, v]) => a + v / Math.pow(1 + r, (d - t0) / 365.25), 0);
    let lo = -0.99, hi = 5;
    if (npv(lo) * npv(hi) > 0) return NaN;
    for (let k = 0; k < 200; k++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid; }
    return (lo + hi) / 2;
  }
  function drawdown(eq) {
    const out = new Float64Array(eq.length); let pk = eq[0];
    for (let k = 0; k < eq.length; k++) { if (eq[k] > pk) pk = eq[k]; out[k] = pk > 0 ? eq[k] / pk - 1 : -1; }
    return out;
  }
  function annual(days, eq) {
    const res = []; let y0 = null, start = eq[0], last = null, cnt = 0;
    for (let k = 0; k < days.length; k++) {
      const y = new Date(days[k] * DAY).getUTCFullYear();
      if (y0 === null) y0 = y;
      if (y !== y0) { res.push({ year: y0, ret: last / start - 1, n: cnt }); start = last; y0 = y; cnt = 0; }
      last = eq[k]; cnt++;
    }
    res.push({ year: y0, ret: last / start - 1, n: cnt });
    return res;
  }

  const api = { run, metrics, drawdown, annual, irr, ymd, periodKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LevEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
