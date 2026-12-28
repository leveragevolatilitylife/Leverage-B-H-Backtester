# Leverage B&H Backtester｜槓桿存股回測平台

用標的當抵押品借錢（台股：元大證金質押；美股：IB 外幣融資），再用借款回買同一個標的，長期維持固定槓桿。
比較借款幣別（美元／瑞郎／日圓）、再平衡方式（每日／週／月／季／年／區間）與槓桿倍數對報酬、回撤、利息與追繳的影響。

網址（開啟 Pages 後）：https://leveragevolatilitylife.github.io/Leverage-B-H-Backtester/

## 檔案

| 檔案 | 用途 |
|---|---|
| `index.html` | 頁面（站點共用風格） |
| `app.js` | 介面、圖表、比較表 |
| `engine.js` | 回測引擎（瀏覽器與 Node 共用：`require('./engine.js')`） |
| `data.json` | 價格、股利、匯率、利率（由 workflow 自動重建，不要手動改） |
| `scripts/build_data.py` | 重建 `data.json` 的腳本 |
| `scripts/export_series.js` | 依 `exports/presets/*.json` 重算日報酬 CSV（`exports/*.csv`） |
| `exports/presets/*.json` | 要長期輸出的回測設定（網頁「下載設定檔」存下的 JSON） |
| `.github/workflows/update-data.yml` | 每日重建資料並部署 Pages |

## 第一次設定

1. **Pages**：Settings → Pages → Source 選 **GitHub Actions**。
   repo 目前是私有的；GitHub Free 方案的私有 repo 不能開 Pages，需改成公開或使用 Pro 方案。
2. **Secret**：Settings → Secrets and variables → Actions → New repository secret
   - 名稱 `DATA_REPO_SECRET`
   - 值：fine-grained PAT，Repository access 選 `stock-data-collection`、`backtest-weekly-update`、`volatility-thermometer-model`，權限 Contents: Read-only（可沿用 MPT 回測平台的 `SOURCE_REPOS_TOKEN`，它對這三個 repo 已有讀取權限）
3. **每日觸發**：在 cron-job.org 新增排程，每個平日 14:30（Asia/Taipei）
   - URL：`https://api.github.com/repos/leveragevolatilitylife/Leverage-B-H-Backtester/actions/workflows/update-data.yml/dispatches`
   - Method：POST
   - Headers：`Authorization: Bearer <可觸發 workflow 的 PAT（Actions: Read and write）>`、`Accept: application/vnd.github+json`
   - Body：`{"ref":"main","inputs":{"dry_run":"false"}}`
4. 到 Actions 分頁手動執行一次 `update-data`，確認 summary 與網站正常。

## 輸出給 MPT 資料檔的序列（exports）

`multi_strategy_data.xlsx` 裡來自本平台的欄位（MPT repo `strategies.yml` 中 `type: lev_preset` 的欄位），每週由 MPT repo 的 workflow 用同一個引擎重算：

1. 在網頁設定好回測，到「輸出報酬序列」按「下載設定檔」。
2. 把 JSON 放進 `exports/presets/`（檔名用英數字），再到 MPT repo 的 `strategies.yml` 加一筆 `source: {type: lev_preset, preset: <檔名>}`，`title` 要和設定檔的 `seriesName` 完全一樣。
3. 每次執行 `update-data` 會依設定檔輸出 `exports/<同檔名>.csv`（A 欄日期新到舊、B 欄日報酬，結束日一律是最新資料）。

目前的設定檔：`00713_2x_pledge_band190-210_hist.json`（2026-12-27 改用元大證金歷年專案利率；原 3.92% 固定版由 2026-12-23 的 MPT 資料檔反推）、`tail_1.5x_chf_band1.3-1.8.json`（由 2026-12-23 的 MPT 資料檔反推，逐日誤差小於 5e-9）、`tail_1.5x_low_band1.3-1.8.json`（2026-12-28，借款幣別最低利率）、`tail_1.3x_chf_monthly.json`（2026-12-24 取代 MPT 原本的 Strategic Tail Risk x1.3 近似欄）、`spy_1.3x_chf_monthly.json`（2026-12-25 取代 MPT 原本的 Buy & hold SPY 1.3x 近似欄）。

## 資料來源與更新頻率

- `stock-data-collection@data`：台股價格、SPY、QQQ、匯率、BOJ／SNB 利率（平日 14:00）
- `backtest-weekly-update@data` 的「台股波動率輪換策略回測」xlsx：0050、2330、00713 的現金股利欄（每週五）
  → 週五之前的新除息，要等該檔週更後才會補進來
- Strategic Tail Risk（美股交易日的 1 倍日報酬）：`data/strs_backtest.csv`（自建回測 STRS，2012-01-05～2025-05-28；換新版 STRS 時執行 `python3 scripts/import_strs.py STRS_xxxxxx.xlsx --until 2025-05-28`）＋ `volatility-thermometer-model` 的 Barometer 模型（2025-05-29 起，VTS 訊號實際回測）。MPT 回測平台的 Strategic Tail Risk 欄也讀同一個 CSV。
- `TWN-rotation-strategy-backtester@main` 的 `src/data/fed_rates.json`：FOMC 決議（2015-12 起）；更早的美元利率寫在 `build_data.py` 的 `USD_HIST`
- 2546 的除權息是手動核對的表（`FIX_2546`、`DIV_2546`、`STOCK_2546`），新的除權息請補在這三個表（MPT repo 的 `scripts/build_multi_strategy_data.py` 有同一份表，兩邊要一起改）

`build_data.py` 會檢查列數、日期遞增、單日價格變動與股利反推合計；驗證不過時不會覆蓋 `data.json`。

## 本機重建

```bash
pip install openpyxl pandas
python3 scripts/build_data.py --stock Stock_data_collection.xlsx --forex Forex_Historical_Data.xlsx \
  --mpt multi_strategy_data.xlsx --fed fed_rates.json --twn 台股波動率輪換策略回測__TWN_Stocks_VIX_Strategy_.xlsx \
  [--barometer Volatility_Barometer_model.xlsx] --out data.json
node scripts/export_series.js data.json exports
```

## 注意

- 計算方式、IB 分級利率與未計入的項目，見網頁最下方「計算方式與資料來源」。
- 若改成公開 repo，`data.json` 內含 Strategic Tail Risk 的逐日報酬，公開前請確認訂閱條款。
- 本網站內容僅為個人資料整理與策略追蹤工具，不構成任何投資建議。

## 台股質押利率
預設用元大證金歷年專案利率（`scripts/build_data.py` 的 `TW_PLEDGE` 表 → `data.json` 的 `rates.TWD_PLEDGE`：生效日、精選標的、限定標的、依據）。2021 年以前用央行重貼現率 +0.175% 推估；只知道區間的段落生效日取央行調息後的季初。整筆借款依當天利率計息（已借部位隨公告浮動）。有新公告時在表尾加一列。設定檔沒有 `twRateMode` 時沿用固定利率 `twRate`（MPT 用的 00713 設定檔不受影響）。
