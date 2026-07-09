import fs from "node:fs/promises";

const SOURCE_URL =
  "https://stock2.finance.sina.com.cn/futures/api/json.php/InnerFuturesNewService.getDailyKLine?symbol=LC2609";
const WEEKDAY_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function dateOnly(text) {
  const [year, month, day] = text.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function number(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid number: ${value}`);
  return parsed;
}

function round1(value) {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

function weekKey(dateText) {
  const date = dateOnly(dateText);
  const day = date.getUTCDay() || 7;
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - day + 1);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return {
    key: monday.toISOString().slice(0, 10),
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
  };
}

function rowsByMonth(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    if (!grouped.has(month)) grouped.set(month, []);
    grouped.get(month).push(row);
  }
  return grouped;
}

function monthLabel(monthText) {
  return `${monthText.slice(0, 4)}年${Number(monthText.slice(5, 7))}月`;
}

function summarize(rows, keyFn) {
  const groups = new Map();
  for (const row of rows) {
    const period = keyFn(row.date);
    const key = typeof period === "string" ? period : period.key;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        period,
        rows: [],
        high: -Infinity,
        low: Infinity,
      });
    }
    const group = groups.get(key);
    group.rows.push(row);
    group.high = Math.max(group.high, row.high);
    group.low = Math.min(group.low, row.low);
  }
  return [...groups.values()].map((group) => {
    const dailyTotal = round1(group.rows.reduce((sum, row) => sum + row.amplitude, 0));
    return {
      ...group,
      startDate: group.rows[0].date,
      endDate: group.rows.at(-1).date,
      amplitude: round1(group.high - group.low),
      tradingDays: group.rows.length,
      dailyTotal,
      dailyAverage: group.rows.length ? round1(dailyTotal / group.rows.length) : 0,
    };
  });
}

function formatNumber(value) {
  if (value === null || value === undefined || value === "") return "";
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return String(value);
  return numberValue.toLocaleString("zh-CN", { maximumFractionDigits: 1 });
}

function formatPercent(value) {
  if (value === null || value === undefined || value === "") return "";
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) return String(value);
  return `${(numberValue * 100).toFixed(2)}%`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildDailySections(rows) {
  return [...rowsByMonth(rows).entries()].map(([month, monthRows]) => {
    const dailyTotal = round1(monthRows.reduce((sum, row) => sum + row.amplitude, 0));
    const dailyAverage = round1(dailyTotal / monthRows.length);
    const body = monthRows.map((row, index) => `
      <tr>
        <td>${index + 1}</td>
        <td>${WEEKDAY_ZH[dateOnly(row.date).getUTCDay()]}</td>
        <td>${Number(row.date.slice(5, 7))}月${Number(row.date.slice(8, 10))}日</td>
        <td>${formatNumber(row.open)}</td>
        <td>${formatNumber(row.close)}</td>
        <td class="${row.changePct >= 0 ? "rise" : "fall"}">${formatPercent(row.changePct)}</td>
        <td>${formatNumber(row.high)}</td>
        <td>${formatNumber(row.low)}</td>
        <td class="amplitude">${formatNumber(row.amplitude)}</td>
        <td>LC2609</td>
      </tr>`).join("");
    return `
      <section class="month-section">
        <h2>${monthLabel(month)}</h2>
        <table>
          <thead><tr><th>序号</th><th>星期</th><th>日期</th><th>开盘价</th><th>收盘价</th><th>涨跌幅</th><th>高点</th><th>低点</th><th>振幅</th><th>标的</th></tr></thead>
          <tbody>${body}</tbody>
          <tfoot>
            <tr><td>合计</td><td>${monthRows.length}</td><td></td><td></td><td></td><td></td><td></td><td></td><td>${formatNumber(dailyTotal)}</td><td></td></tr>
            <tr><td>均值</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td class="average">${formatNumber(dailyAverage)}</td><td></td></tr>
          </tfoot>
        </table>
      </section>`;
  }).join("");
}

function buildPeriodRows(periodRows, labelAccessor) {
  return periodRows.map((row, index) => `
    <tr>
      <td>${index + 1}</td>
      <td>${escapeHtml(labelAccessor(row))}</td>
      <td>${escapeHtml(row.startDate)}</td>
      <td>${escapeHtml(row.endDate)}</td>
      <td>${row.tradingDays}</td>
      <td>${formatNumber(row.high)}</td>
      <td>${formatNumber(row.low)}</td>
      <td class="amplitude">${formatNumber(row.amplitude)}</td>
      <td>${formatNumber(row.dailyTotal)}</td>
      <td>${formatNumber(row.dailyAverage)}</td>
    </tr>`).join("");
}

function buildWebHtml(rows, weekly, monthly) {
  const latest = rows.at(-1);
  const dailyTotal = round1(rows.reduce((sum, row) => sum + row.amplitude, 0));
  const generatedAt = new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>LC2609 碳酸锂振幅统计</title>
  <style>
    :root { --panel: #ffffff; --ink: #1f2937; --muted: #6b7280; --line: #d9d9d9; --title: #7030a0; --soft: #fff2cc; --hot: #ffff00; --red: #e11d48; --green: #047857; }
    * { box-sizing: border-box; }
    body { margin: 0; color: var(--ink); background: #f6f7fb; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
    header { background: var(--soft); border-bottom: 1px solid var(--line); padding: 22px 16px 18px; text-align: center; }
    h1 { margin: 0 0 8px; color: var(--title); font-size: 28px; }
    .meta { color: var(--muted); font-size: 13px; }
    main { width: min(1120px, 100%); margin: 0 auto; padding: 18px 14px 42px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
    .card { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 12px; text-align: center; }
    .card span { display: block; color: var(--muted); font-size: 12px; }
    .card strong { display: block; margin-top: 5px; color: var(--red); font-size: 22px; }
    .tabs { display: flex; gap: 8px; overflow-x: auto; margin: 8px 0 14px; padding-bottom: 4px; }
    .tabs a { display: inline-flex; align-items: center; min-height: 34px; padding: 0 12px; color: var(--title); background: #fff; border: 1px solid var(--line); border-radius: 6px; text-decoration: none; white-space: nowrap; font-weight: 600; }
    .month-section, .summary-section { background: var(--panel); border: 1px solid var(--line); margin: 14px 0; overflow-x: auto; }
    h2 { margin: 0; padding: 9px 12px; color: var(--title); background: var(--soft); font-size: 18px; text-align: center; }
    table { width: 100%; border-collapse: collapse; min-width: 960px; }
    th, td { border: 1px solid var(--line); padding: 7px 6px; text-align: center; vertical-align: middle; white-space: nowrap; }
    th { background: #f3f4f6; font-weight: 700; }
    tfoot td { font-weight: 700; }
    .amplitude { color: var(--red); font-weight: 700; }
    .rise { color: var(--red); font-weight: 700; }
    .fall { color: var(--green); font-weight: 700; }
    .average { background: var(--hot); color: var(--red); font-weight: 700; }
    .note { margin-top: 18px; color: var(--muted); font-size: 12px; line-height: 1.7; text-align: center; }
    @media (max-width: 640px) { h1 { font-size: 22px; } main { padding: 12px 8px 32px; } .card strong { font-size: 18px; } }
  </style>
</head>
<body>
  <header>
    <h1>LC2609 碳酸锂振幅统计</h1>
    <div class="meta">统计区间：${rows[0].date} 至 ${latest.date} · 生成时间：${generatedAt}</div>
  </header>
  <main>
    <div class="cards">
      <div class="card"><span>最新日振幅</span><strong>${formatNumber(latest.amplitude)}</strong></div>
      <div class="card"><span>最新涨跌幅</span><strong>${formatPercent(latest.changePct)}</strong></div>
      <div class="card"><span>交易日数量</span><strong>${rows.length}</strong></div>
      <div class="card"><span>振幅合计</span><strong>${formatNumber(dailyTotal)}</strong></div>
      <div class="card"><span>日均振幅</span><strong>${formatNumber(round1(dailyTotal / rows.length))}</strong></div>
      <div class="card"><span>最大月振幅</span><strong>${formatNumber(Math.max(...monthly.map((row) => row.amplitude)))}</strong></div>
    </div>
    <nav class="tabs"><a href="#daily">日振幅</a><a href="#weekly">周振幅</a><a href="#monthly">月振幅</a></nav>
    <div id="daily">${buildDailySections(rows)}</div>
    <section id="weekly" class="summary-section">
      <h2>周振幅汇总</h2>
      <table><thead><tr><th>序号</th><th>周区间</th><th>首个交易日</th><th>最后交易日</th><th>交易日数</th><th>周期最高</th><th>周期最低</th><th>周振幅</th><th>日振幅合计</th><th>平均日振幅</th></tr></thead><tbody>${buildPeriodRows(weekly, (row) => `${row.period.start}~${row.period.end}`)}</tbody></table>
    </section>
    <section id="monthly" class="summary-section">
      <h2>月振幅汇总</h2>
      <table><thead><tr><th>序号</th><th>月份</th><th>首个交易日</th><th>最后交易日</th><th>交易日数</th><th>周期最高</th><th>周期最低</th><th>月振幅</th><th>日振幅合计</th><th>平均日振幅</th></tr></thead><tbody>${buildPeriodRows(monthly, (row) => row.key)}</tbody></table>
    </section>
    <p class="note">口径：日振幅=当日最高价-当日最低价；周/月振幅=周期内最高价-周期内最低价；平均日振幅=该周期每日振幅平均。<br>数据源：${escapeHtml(SOURCE_URL)}</p>
  </main>
</body>
</html>`;
}

const response = await fetch(SOURCE_URL, {
  headers: {
    "User-Agent": "Mozilla/5.0",
    "Referer": "https://finance.sina.com.cn/",
  },
});
if (!response.ok) throw new Error(`Failed to fetch LC2609 data: HTTP ${response.status}`);

const raw = await response.json();
const rows = raw
  .map((row) => ({
    date: row.d,
    open: number(row.o),
    high: number(row.h),
    low: number(row.l),
    close: number(row.c),
    amplitude: round1(number(row.h) - number(row.l)),
  }))
  .sort((a, b) => a.date.localeCompare(b.date));

rows.forEach((row, index) => {
  const previousClose = rows[index - 1]?.close;
  row.changePct = previousClose ? round1(((row.close - previousClose) / previousClose) * 100) / 100 : null;
});

if (!rows.length) throw new Error("No LC2609 rows found");

const weekly = summarize(rows, weekKey);
const monthly = summarize(rows, (date) => date.slice(0, 7));
await fs.writeFile("index.html", buildWebHtml(rows, weekly, monthly), "utf8");
console.log(`Generated index.html with ${rows.length} trading days through ${rows.at(-1).date}`);
