#!/usr/bin/env python3
"""重建 data.json（槓桿存股回測平台用）

輸入：
  --stock  Stock_data_collection.xlsx   （stock-data-collection@data）
  --forex  Forex_Historical_Data.xlsx   （stock-data-collection@data）
  --twn    台股波動率輪換策略回測__TWN_Stocks_VIX_Strategy_.xlsx（backtest-weekly-update@data）：台股現金股利
  --barometer Volatility_Barometer_model.xlsx（volatility-thermometer-model）＋ data/strs_backtest.csv：Strategic Tail Risk
  --fed    fed_rates.json               （TWN-rotation-strategy-backtester@main src/data，公開）
  --out    data.json
結束碼：0＝已寫入新檔、10＝內容與既有檔相同、其他＝失敗（驗證不過時不寫檔）
"""
import argparse, json, os, sys
import pandas as pd
import openpyxl

EPOCH = pd.Timestamp('1970-01-01')

# 2015-12 以前的 FOMC 目標利率（%；2008-12 後為 0–0.25% 區間中點），決議次日生效
USD_HIST = [('1994-11-15', 5.5), ('1995-02-01', 6.0), ('1995-07-06', 5.75), ('1995-12-19', 5.5), ('1996-01-31', 5.25),
    ('1997-03-25', 5.5), ('1998-09-29', 5.25), ('1998-10-15', 5.0), ('1998-11-17', 4.75), ('1999-06-30', 5.0),
    ('1999-08-24', 5.25), ('1999-11-16', 5.5), ('2000-02-02', 5.75), ('2000-03-21', 6.0), ('2000-05-16', 6.5),
    ('2001-01-03', 6.0), ('2001-01-31', 5.5), ('2001-03-20', 5.0), ('2001-04-18', 4.5), ('2001-05-15', 4.0),
    ('2001-06-27', 3.75), ('2001-08-21', 3.5), ('2001-09-17', 3.0), ('2001-10-02', 2.5), ('2001-11-06', 2.0),
    ('2001-12-11', 1.75), ('2002-11-06', 1.25), ('2003-06-25', 1.0), ('2004-06-30', 1.25), ('2004-08-10', 1.5),
    ('2004-09-21', 1.75), ('2004-11-10', 2.0), ('2004-12-14', 2.25), ('2005-02-02', 2.5), ('2005-03-22', 2.75),
    ('2005-05-03', 3.0), ('2005-06-30', 3.25), ('2005-08-09', 3.5), ('2005-09-20', 3.75), ('2005-11-01', 4.0),
    ('2005-12-13', 4.25), ('2006-01-31', 4.5), ('2006-03-28', 4.75), ('2006-05-10', 5.0), ('2006-06-29', 5.25),
    ('2007-09-18', 4.75), ('2007-10-31', 4.5), ('2007-12-11', 4.25), ('2008-01-22', 3.5), ('2008-01-30', 3.0),
    ('2008-03-18', 2.25), ('2008-04-30', 2.0), ('2008-10-08', 1.5), ('2008-10-29', 1.0), ('2008-12-16', 0.125)]

# 2546（與 MPT-allocation-backtester 的 build_multi_strategy_data.py 同一套核對結果）：
#   股價序列在下列日期有提前回溯調整股票股利造成的人為跳動，報酬乘回係數；除息日用現金股利 ÷ 實際除息前價；
#   2026-08-10 的股票股利 0.12 股未反映在股價，以除權日收盤價計入。新的除權息請補在這三個表。
FIX_2546 = {'2020-07-13': 1.10, '2023-07-24': 1.035, '2024-07-10': 1.02, '2025-07-29': 1.06}
DIV_2546 = {'2015-08-11': (1.5, 17.0), '2016-08-01': (1.0, 16.3), '2017-07-19': (1.5, 18.7), '2018-07-18': (2.16, 25.4),
    '2019-07-04': (3.0, 38.9), '2020-07-15': (3.0, 44.45), '2021-08-09': (3.6, 48.0), '2022-08-01': (2.6, 55.7),
    '2023-07-27': (4.15, 75.4), '2024-07-29': (4.0, 99.3), '2025-08-05': (3.2, 84.5), '2026-08-10': (4.8, 99.1)}
STOCK_2546 = {'2026-08-10': 0.12}

TW = {  # 代號: (起始日, 名稱, 股利來源分頁, 說明)
    '0050': ('2015-04-08', '0050 元大台灣50', 'B&H 0050 (還原股價)', '股價（已還原 2025 分割）＋現金股利（台股波動率輪換策略回測的股利欄），股利再投入'),
    '00713': ('2017-09-28', '00713 元大台灣高息低波', '回測(00713還原股價)', '上市日 2017-09-28 起；股價＋現金股利，股利再投入'),
    '2330': ('2015-04-08', '2330 台積電', 'B&H 2330 (還原股價)', '股價＋現金股利，股利再投入'),
    '2546': ('2015-04-08', '2546 根基', None, '股價（修正提前回溯的股票股利跳動）＋已核對的現金股利；2026-08-10 股票股利 0.12 股以除權日收盤價計入'),
}


def sheet_divs(path, name):
    """來源分頁 A 欄日期、C 欄現金股利 → {日期: 金額}"""
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = {}
    for r in wb[name].iter_rows(values_only=True):
        if len(r) > 2 and hasattr(r[0], 'year') and isinstance(r[2], (int, float)) and not isinstance(r[2], bool) and r[2]:
            out[pd.Timestamp(r[0]).normalize()] = float(r[2])
    wb.close()
    return out


def sheet(path, name):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    rows = list(wb[name].iter_rows(values_only=True))
    hdr = [(str(h).replace('\n', ' ').strip() if h is not None else f'c{i}') for i, h in enumerate(rows[0])]
    return pd.DataFrame(rows[1:], columns=hdr)


def by_date(df, col):
    df = df.dropna(subset=[col]).copy()
    df[col] = pd.to_datetime(df[col], errors='coerce')
    df = df.dropna(subset=[col])
    return df.set_index(col).sort_index()


num = lambda s: pd.to_numeric(s, errors='coerce')
dn = lambda ix: [int((t - EPOCH).days) for t in ix]


# 元大證金有價證券擔保放款（股票質押）專案利率，年利率 %：(生效日, 精選標的, 限定標的, 依據)
# 依據 'ann'＝使用者整理的官網公告與報導（2026-12）及元大證金專案網頁（2027-01）；'est'＝推估：
#   2021 年以前沒有公告紀錄，用央行重貼現率 + 0.175%（＝2021 年 1.30% 與當時重貼現率 1.125% 的差）
#   資料只寫出區間或沒寫生效日的段落，生效日取央行調息後的下一個季初（元大證金每年 1、4、7、10 月 1 日可調整）
#   2024-04 以前沒有分精選／限定，兩者同值；2025 年初限定標的沿用 2024 下半年
# 已借款部位隨新公告利率浮動計息（合約條款），所以回測整筆借款都依當天適用的利率計息
TW_PLEDGE = [
    ('2014-01-01', 2.05, 2.05, 'est'), ('2015-09-25', 1.93, 1.93, 'est'), ('2015-12-18', 1.80, 1.80, 'est'),
    ('2016-03-25', 1.68, 1.68, 'est'), ('2016-07-01', 1.55, 1.55, 'est'), ('2020-03-20', 1.30, 1.30, 'est'),
    ('2021-01-01', 1.30, 1.30, 'ann'), ('2022-04-01', 1.56, 1.56, 'est'), ('2022-07-01', 1.69, 1.69, 'est'),
    ('2022-10-03', 1.81, 1.81, 'ann'), ('2023-01-01', 2.06, 2.06, 'est'), ('2023-04-01', 2.18, 2.18, 'est'),
    ('2024-04-01', 2.27, 2.52, 'ann'), ('2024-07-01', 2.56, 2.72, 'ann'), ('2024-07-12', 2.84, 2.88, 'ann'),
    ('2025-01-01', 2.76, 2.88, 'est'), ('2025-03-18', 2.68, 2.88, 'ann'), ('2025-06-23', 2.48, 2.68, 'ann'),
    ('2026-02-24', 2.59, 2.79, 'ann'), ('2026-04-23', 2.89, 2.89, 'ann'), ('2026-07-01', 3.92, 3.98, 'ann'),
    ('2027-01-04', 3.98, 4.08, 'ann'),  # 喜洋洋專案（起息日 2027-01-04 起；之後依元大銀行定儲利率指數，每年 3、6、9、12 月第一個星期五調整）
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--stock', required=True); ap.add_argument('--forex', required=True)
    ap.add_argument('--mpt', default=None, help='（不再使用，保留相容）'); ap.add_argument('--fed', required=True); ap.add_argument('--twn', required=True)
    ap.add_argument('--out', default='data.json')
    ap.add_argument('--barometer', default=None, help='Volatility_Barometer_model.xlsx：Strategic Tail Risk 在 data/strs_backtest.csv 之後的 VTS 訊號回測（必填）')
    ap.add_argument('--tw-calendar', default=None, help='（不再使用，保留相容；Strategic Tail Risk 改用美股交易日）')
    ap.add_argument('--strs', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'strs_backtest.csv'), help='Strategic Tail Risk 自建回測（scripts/import_strs.py 產生）')
    a = ap.parse_args()

    tw = by_date(sheet(a.stock, 'TWN historical data'), 'Date')
    al = by_date(sheet(a.forex, 'Data alignment'), 'c0')
    nq = by_date(sheet(a.stock, 'NASDAQ historical data'), 'Date')
    jp = by_date(sheet(a.forex, 'BBD-JPY (1995-)'), 'Date')
    ch = by_date(sheet(a.forex, 'BBD-CHF (1995-)'), 'Date')

    # 台股交易日：至少一檔價格有變動的日子（資料檔含週末與假日的重複列；補班的週六有交易，會保留）
    twp = tw[['IX0001 price', '0050 price', '2330 price', '2546 price', '00713 price']].apply(num)
    twp = twp[twp.diff().abs().sum(axis=1) != 0]

    assets, log = {}, []
    for code, (start, name, col, note) in TW.items():
        p = twp[f'{code} price'].loc[start:].dropna()
        dv = pd.Series(0.0, index=p.index)
        if code == '2546':
            # 價格序列乘回人為跳動，股利換算成「修正後價格」單位，讓引擎的 價格報酬＋股利÷前一日價格 等於實際總報酬
            g = (p / p.shift(1)).fillna(1.0)
            for d, f in FIX_2546.items():
                t = pd.Timestamp(d)
                if t in g.index: g[t] *= f
            padj = p.iloc[0] * g.cumprod()
            for d, (cash, pre) in DIV_2546.items():
                t = pd.Timestamp(d)
                if t not in p.index: continue
                k = p.index.get_loc(t)
                amt = cash + STOCK_2546.get(d, 0.0) * float(p.iloc[k])
                dv.iloc[k] += amt * float(padj.iloc[k - 1]) / pre
            log.append(f'2546: {len(DIV_2546)} 筆核對過的股利、{len(FIX_2546)} 個股價跳動修正')
            p = padj
        else:
            divs = sheet_divs(a.twn, col)
            for t, amt in divs.items():
                nxt = dv.index[dv.index >= t]
                if len(nxt) and nxt[0] >= p.index[1]:
                    dv[nxt[0]] += amt
            log.append(f'{code}: {len(divs)} 筆現金股利（{col}），合計 {sum(divs.values()):.3f}')
        assets[code] = dict(name=name, ccy='TWD', market='TW', d=dn(p.index), c=[round(x, 4) for x in p],
                            dv=[round(x, 4) for x in dv], note=note)

    spy = num(al['SPY price']).dropna()
    spy = spy[spy.index.dayofweek < 5]
    assets['SPY'] = dict(name='SPY 標普500 ETF', ccy='USD', market='US', d=dn(spy.index), c=[round(x, 4) for x in spy],
                         dyDefault=1.6, note='收盤價（不含息）；股息以年化殖利率參數逐日計入')
    q = num(nq['QQQ  Close']).dropna()
    q = q[q.index.dayofweek < 5]
    assets['QQQ'] = dict(name='QQQ 那斯達克100 ETF', ccy='USD', market='US', d=dn(q.index), c=[round(x, 4) for x in q],
                         dyDefault=0.7, note='收盤價（不含息，2003 起）；股息以年化殖利率參數逐日計入')
    # Strategic Tail Risk：美股交易日的 1 倍日報酬
    #   data/strs_backtest.csv 最後一天（含）以前＝自建回測（STRS_*.xlsx「real trade」，scripts/import_strs.py 產生）
    #   之後＝Volatility_Barometer_model.xlsx「VTS (Strategic Tail Risk)」第 40 欄（VTS 訊號實際回測）
    if not a.barometer:
        raise SystemExit('需要 --barometer（Strategic Tail Risk 的 VTS 訊號回測段）')
    hist = pd.read_csv(a.strs, comment='#', parse_dates=['Date']).set_index('Date')['Return'].astype(float)
    wb = openpyxl.load_workbook(a.barometer, read_only=True, data_only=True)
    bar = {pd.Timestamp(r[0]).normalize(): float(r[40]) for r in wb['VTS (Strategic Tail Risk)'].iter_rows(values_only=True)
           if len(r) > 40 and hasattr(r[0], 'year') and isinstance(r[40], (int, float)) and not isinstance(r[40], bool)}
    wb.close()
    spyc = [c for c in nq.columns if c.startswith('SPY') and 'Close' in c][0]
    usd = sorted(num(nq[spyc]).dropna().index)
    miss = [d for d in usd if hist.index[0] <= d <= hist.index[-1] and d not in hist.index]
    if miss: raise SystemExit(f'{a.strs} 缺 {len(miss)} 個美股交易日（例如 {miss[0].date()}）')
    ext = []
    for d in [x for x in usd if x > hist.index[-1]]:
        if d not in bar: break  # Barometer 模型還沒更新到的日子不延伸
        ext.append((d, bar[d]))
    if not ext or ext[0][0] != min(x for x in usd if x > hist.index[-1]):
        raise SystemExit(f'Barometer 模型沒有接上 {a.strs} 的最後一天 {hist.index[-1].date()}')
    tr = pd.concat([hist, pd.Series(dict(ext))])
    log.append(f'TAIL: 自建回測 {len(hist)} 天（{hist.index[0].date()} → {hist.index[-1].date()}）＋ Barometer 模型 {len(ext)} 天（→ {ext[-1][0].date()}）')
    assets['TAIL'] = dict(name='Strategic Tail Risk（VTS）', ccy='USD', market='US', strategy=True, d=dn(tr.index),
                          r=[round(float(x), 7) for x in tr],
                          note=f'1 倍日報酬（美股交易日）：{hist.index[-1].date()} 以前為自建回測（STRS，2018 年前的訊號由 Barometer 模型回推），之後為 VTS 訊號實際回測（Barometer 模型）；未計成本')

    fx = pd.DataFrame({'JPY': num(al['JPY/USD']), 'CHF': num(al['CHF/USD']), 'TWD': num(al['USD/TWD'])})
    fx = fx[fx.index.dayofweek < 5].dropna(subset=['JPY', 'CHF'])
    fxo = dict(d=dn(fx.index), JPY=[round(x, 8) for x in fx.JPY], CHF=[round(x, 6) for x in fx.CHF],
               TWD=[None if pd.isna(x) else round(x, 4) for x in fx.TWD])

    def cps(series):
        out, prev = [], None
        for t, v in series.dropna().items():
            v = round(float(v) * 100, 4)
            if v != prev:
                out.append([int((t - EPOCH).days), v]); prev = v
        return out
    fed = json.load(open(a.fed, encoding='utf-8'))
    day1 = lambda s: int((pd.Timestamp(s) + pd.Timedelta(days=1) - EPOCH).days)
    rates = {'JPY': cps(num(jp['BOJ interest rate'])), 'CHF': cps(num(ch['SNB interest rate'])),
             'USD': [[day1(d), v] for d, v in USD_HIST] + [[day1(d), v] for d, v in fed['decisions']]}

    # ---- 驗證 ----
    for k, v in assets.items():
        n = len(v['d'])
        if n < 500:
            raise SystemExit(f'{k} 資料只有 {n} 列')
        if any(b <= a for a, b in zip(v['d'], v['d'][1:])):
            raise SystemExit(f'{k} 日期未遞增或重複')
        if 'c' in v:
            s = pd.Series(v['c'])
            r = s.pct_change().abs()
            if (s <= 0).any() or r.max() > 0.35:
                raise SystemExit(f'{k} 價格異常（非正值或單日變動 {r.max():.1%}）')
    if min(len(rates[c]) for c in ('JPY', 'CHF', 'USD') if c in rates) < 2:
        raise SystemExit('利率資料不足')

    last = max(max(v['d']) for v in assets.values())
    rates['TWD_PLEDGE'] = [[dn([pd.Timestamp(d)])[0], sel, lim, src] for d, sel, lim, src in TW_PLEDGE]
    data = dict(updated=str((EPOCH + pd.Timedelta(days=last)).date()), assets=assets, fx=fxo, rates=rates)
    s = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    for line in log:
        print(line)
    for k, v in assets.items():
        print(f"{k}: {len(v['d'])} 列，{(EPOCH + pd.Timedelta(days=v['d'][0])).date()} → {(EPOCH + pd.Timedelta(days=v['d'][-1])).date()}")
    print(f'資料更新至 {data["updated"]}，{len(s) / 1024:.0f} KB')
    if os.path.exists(a.out) and open(a.out, encoding='utf-8').read() == s:
        print('內容沒有變動')
        sys.exit(10)
    open(a.out, 'w', encoding='utf-8').write(s)


if __name__ == '__main__':
    main()
