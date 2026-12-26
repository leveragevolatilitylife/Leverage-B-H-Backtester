#!/usr/bin/env python3
"""把自己模擬的 Strategic Tail Risk 回測（STRS_*.xlsx）轉成 data/strs_backtest.csv。

取「VTS - Strategic Tail Risk Strategy "real trade"」區塊的日報酬（BN 欄，換倉日用開盤價成交），
只保留到 --until（含）為止；之後的日子由 Volatility_Barometer_model.xlsx 的 VTS 訊號實際回測接手。
槓桿存股回測平台（build_data.py）和 MPT 回測平台（build_multi_strategy_data.py）都從這個 CSV 讀歷史段。

  python3 scripts/import_strs.py STRS_261226.xlsx --until 2025-05-28
"""
import argparse, csv, datetime as dt, openpyxl

ap = argparse.ArgumentParser()
ap.add_argument('xlsx')
ap.add_argument('--until', default='2025-05-28', help='最後一天（美股日期，含）；之後改用 Barometer 模型')
ap.add_argument('--out', default='data/strs_backtest.csv')
a = ap.parse_args()
until = dt.date.fromisoformat(a.until)
wb = openpyxl.load_workbook(a.xlsx, read_only=True, data_only=True)
ws = wb.worksheets[0]
hdr = next(ws.iter_rows(min_row=1, max_row=1, values_only=True))
col = next(i for i, v in enumerate(hdr) if isinstance(v, str) and 'real trade' in v)  # 部位欄；下一欄是日報酬
rows = []
for r in ws.iter_rows(min_row=4, values_only=True):
    if not isinstance(r[0], dt.datetime) or not isinstance(r[col + 1], (int, float)) or isinstance(r[col + 1], bool): continue
    d = r[0].date()
    if d <= until: rows.append((d, r[col], float(r[col + 1])))
rows.sort()
with open(a.out, 'w', newline='') as f:
    f.write(f'# Strategic Tail Risk 自建回測（{a.xlsx.split("/")[-1]}「real trade」區塊，美股交易日，1 倍日報酬，未計成本與股息）；{until} 之後改用 Barometer 模型\n')
    w = csv.writer(f); w.writerow(['Date', 'Position', 'Return'])
    for d, p, x in rows: w.writerow([d.isoformat(), p, f'{x:.10g}'])
print(f'{a.out}：{len(rows)} 天，{rows[0][0]} → {rows[-1][0]}')
