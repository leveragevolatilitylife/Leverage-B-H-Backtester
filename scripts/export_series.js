#!/usr/bin/env node
/* 依 exports/presets/*.json（網頁「下載設定檔」存下來的 JSON）重算日報酬序列，輸出 exports/<檔名>.csv
 * 格式與網頁「下載 CSV」相同的 A、B 欄：A＝日期（新到舊）、B＝槓桿策略時間加權日報酬（小數 8 位），標題＝seriesName。
 * 結束日一律用 data.json 的最新資料，開始日用設定檔的 params.start。
 * 用法：node scripts/export_series.js [data.json] [exports]
 */
'use strict';
const fs = require('fs'), path = require('path');
const E = require('../engine.js');
const data = JSON.parse(fs.readFileSync(process.argv[2] || 'data.json', 'utf8'));
const dir = process.argv[3] || 'exports';
const pdir = path.join(dir, 'presets');
const files = fs.existsSync(pdir) ? fs.readdirSync(pdir).filter(f => f.endsWith('.json')).sort() : [];
const csvCell = v => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
let n = 0;
for (const f of files) {
  const cfg = JSON.parse(fs.readFileSync(path.join(pdir, f), 'utf8'));
  const name = cfg.seriesName, p = { ...cfg.params, end: 1e9 };
  if (!name || !cfg.params) throw new Error(`${f}：缺少 seriesName 或 params`);
  if (!data.assets[p.asset]) throw new Error(`${f}：data.json 沒有標的 ${p.asset}`);
  const align = (cfg.ui && cfg.ui.ex && cfg.ui.ex.align) || 'native';
  if (align !== 'native' && data.assets[p.asset].ccy !== 'TWD') throw new Error(`${f}：目前只支援「標的自己的交易日」對齊（設定為 ${align}）`);
  const o = E.run(data, p);
  const lines = [['Date', name].map(csvCell).join(',')];
  for (let k = o.n - 1; k >= 0; k--) lines.push(`${E.ymd(o.days[k])},${(k ? o.twr[k] / o.twr[k - 1] - 1 : 0).toFixed(8)}`);
  const out = path.join(dir, f.replace(/\.json$/, '.csv'));
  fs.writeFileSync(out, lines.join('\n') + '\n');
  console.log(`${out}：${name}，${o.n} 列，${E.ymd(o.days[0])} → ${E.ymd(o.days[o.n - 1])}`);
  n++;
}
if (!n) console.log('exports/presets 沒有設定檔');
