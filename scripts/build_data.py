#!/usr/bin/env python3
"""重建 data.json（槓桿存股回測平台用）

輸入：
  --stock  Stock_data_collection.xlsx   （stock-data-collection@data）
  --forex  Forex_Historical_Data.xlsx   （stock-data-collection@data）
  --mpt    multi_strategy_data.xlsx     （MPT-allocation-backtester@main，公開）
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

# 2546 已核對的現金股利（元／股）；股票股利另列（股／股，以除權日收盤價折算）
CASH_2546 = [('2015-08-11', 1.5), ('2016-08-01', 1.0), ('2017-07-19', 1.5), ('2018-07-18', 2.16), ('2019-07-04', 3.0),
    ('2020-07-15', 3.0), ('2021-08-09', 3.6), ('2022-08-01', 2.6), ('2023-07-27', 4.15), ('2024-07-29', 4.0),
    ('2025-08-05', 3.2), ('2026-08-10', 4.8)]
STOCK_2546 = [('2026-08-10', 0.12)]
# 2546 之後的新除息請補在上面兩個表；其他台股標的由 MPT 資料檔的「還原」欄自動反推

TW = {  # 代號: (起始日, 名稱, MPT 還原欄, 說明)
    '0050': ('2015-04-08', '0050 元大台灣50', 'Buy & hold 0050 (還原)', '股價（已還原 2025 分割）＋由 MPT 資料檔「還原」欄反推的現金股利'),
    '00713': ('2017-09-28', '00713 元大台灣高息低波', 'Buy & hold 00713 (還原)', '上市日 2017-09-28 起；股利由「還原」欄反推'),
    '2330': ('2015-04-08', '2330 台積電', 'Buy & hold 2330 (還原)', '股價＋由「還原」欄反推的現金股利'),
    '2546': ('2015-04-08', '2546 根基', None, '股價＋已核對的現金股利；2026-08-10 股票股利 0.12 股以除權日收盤價折算'),
}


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


def derive_divs(ret, price, start):
    """MPT「還原」欄是「股價＋累積股利」的加法還原：C_t = L_t × P_0 − P_t 為階梯函數，跳階＝除息金額。
    日期錯位造成的雜訊用 7 日中位數濾掉，再在跳階前後 4 日內取原始跳最大的那天當除息日。"""
    r = num(ret).fillna(0)
    r = r[r.index >= start]
    p = price.reindex(r.index).ffill()
    L = (1 + r.iloc[1:]).cumprod()
    L = pd.concat([pd.Series([1.0], index=[r.index[0]]), L])
    C = L * p.iloc[0] - p
    Cm = C.rolling(7, center=True, min_periods=1).median()
    dCm = Cm.diff().fillna(0)
    idx = list(C.index)
    ev, used = [], []
    for t in dCm[dCm > 0.0015 * p].index:
        k = idx.index(t)
        if any(abs(k - u) <= 4 for u in used):
            continue
        lo, hi = max(0, k - 4), min(len(idx) - 1, k + 4)
        amt = float(Cm.iloc[hi] - Cm.iloc[lo])
        ex = C.diff().iloc[lo:hi + 1].idxmax()
        used.append(k)
        ev.append((ex, amt))
    return ev, float(C.iloc[-1])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--stock', required=True); ap.add_argument('--forex', required=True)
    ap.add_argument('--mpt', required=True); ap.add_argument('--fed', required=True)
    ap.add_argument('--out', default='data.json')
    a = ap.parse_args()

    tw = by_date(sheet(a.stock, 'TWN historical data'), 'Date')
    mp = by_date(sheet(a.mpt, 'Strategies'), 'Date')
    al = by_date(sheet(a.forex, 'Data alignment'), 'c0')
    nq = by_date(sheet(a.stock, 'NASDAQ historical data'), 'Date')
    jp = by_date(sheet(a.forex, 'BBD-JPY (1995-)'), 'Date')
    ch = by_date(sheet(a.forex, 'BBD-CHF (1995-)'), 'Date')

    # 台股交易日：平日且至少一檔價格有變動（資料檔含週末與假日的重複列）
    twp = tw[['IX0001 price', '0050 price', '2330 price', '2546 price', '00713 price']].apply(num)
    twp = twp[twp.index.dayofweek < 5]
    twp = twp[twp.diff().abs().sum(axis=1) != 0]

    assets, log = {}, []
    for code, (start, name, col, note) in TW.items():
        p = twp[f'{code} price'].loc[start:].dropna()
        if code == '2546':
            ev = [(pd.Timestamp(d), v) for d, v in CASH_2546]
            for d, sh in STOCK_2546:
                t = pd.Timestamp(d)
                after = p.loc[t:]
                if len(after):
                    ev.append((t, sh * float(after.iloc[0])))
        else:
            ev, ctot = derive_divs(mp[col], p, start)
            s = sum(v for _, v in ev)
            log.append(f'{code}: 反推 {len(ev)} 筆股利，合計 {s:.3f}，還原欄累積 {ctot:.3f}')
            if ctot > 0 and abs(s - ctot) / ctot > 0.08:
                raise SystemExit(f'{code} 股利反推合計與累積差距過大（{s:.3f} vs {ctot:.3f}），請檢查資料')
        dv = pd.Series(0.0, index=p.index)
        for t, amt in ev:
            nxt = dv.index[dv.index >= t]
            if len(nxt):
                dv[nxt[0]] += float(amt)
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
    tr = num(mp['Strategic  Tail Risk Strategy']).loc['2015-04-09':].fillna(0.0)
    assets['TAIL'] = dict(name='Strategic Tail Risk（VTS）', ccy='USD', market='US', strategy=True, d=dn(tr.index),
                          r=[round(float(x), 7) for x in tr],
                          note='MPT 回測平台資料檔的 1 倍日報酬（台股交易日曆，美股獨有交易日未計入）')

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
    if min(len(rates[c]) for c in rates) < 2:
        raise SystemExit('利率資料不足')

    last = max(max(v['d']) for v in assets.values())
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
