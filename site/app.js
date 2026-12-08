const $ = (id) => document.getElementById(id);
const S = {
  daily: {},         // slug -> Map(day -> {total,count,max})
  meta: { accounts: {} },
  feed: [],          // 300 lượt mới nhất của cả team
  items: {},         // slug -> toàn bộ lượt (chỉ tải khi cần)
  on: new Set(TEAM.map(a => a.slug)),
  range: 'full',
  tab: 'feed', feedLimit: 100,
};
// Lựa chọn của khung biểu đồ (lưu lại trên máy người xem)
const CHART_DEFAULT = { metric: 'total', group: 'auto', calc: 'each', type: 'line', split: 'acc' };
S.chart = { ...CHART_DEFAULT };
try { Object.assign(S.chart, JSON.parse(localStorage.getItem('chartOpts') || '{}')); } catch (_) {}

// ---------- tiện ích ----------
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const money = (n) => Math.round(n).toLocaleString('vi-VN') + ' đ';
const num = (n) => Number(n).toLocaleString('vi-VN');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDay = (k, short) => { const [y, m, d] = k.split('-'); return short ? `${d}/${m}` : `${d}/${m}/${y}`; };
const fmtMonth = (k, short) => { const [y, m] = k.split('-'); return short ? `${m}/${y.slice(2)}` : `Tháng ${m}/${y}`; };
const fmtTime = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
const acc = (slug) => TEAM.find(a => a.slug === slug);
const active = () => TEAM.filter(a => S.on.has(a.slug));
const narrow = () => window.innerWidth < 600;

function daysBetween(from, to) {
  const out = [];
  const d = new Date(from + 'T00:00:00'), end = new Date(to + 'T00:00:00');
  while (d <= end) { out.push(ymd(d)); d.setDate(d.getDate() + 1); }
  return out;
}
function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const [ey, em] = to.slice(0, 7).split('-').map(Number);
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${pad(m)}`); if (++m > 12) { m = 1; y++; } }
  return out;
}

// ---------- dữ liệu ----------
const getJson = (p) => fetch(`data/${p}?t=${Date.now()}`, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(p + ': HTTP ' + r.status); return r.json(); });

async function loadData() {
  const [meta, daily, feed] = await Promise.all([getJson('meta.json'), getJson('daily.json'), getJson('feed.json')]);
  S.meta = meta;
  S.feed = feed.map(x => ({ slug: x[0], date: x[1], amount: x[2], name: x[3], text: x[4] }));
  for (const a of TEAM) {
    const m = new Map();
    for (const [k, total, count, max] of daily[a.slug] || []) m.set(k, { total, count, max });
    S.daily[a.slug] = m;
  }
  S.items = {}; // dữ liệu chi tiết cũ không còn đúng
}

// Toàn bộ lượt donate của các tài khoản đang chọn (tải khi mở "Top người donate", "Xem thêm", "Xuất CSV")
async function ensureItems() {
  const need = active().filter(a => !S.items[a.slug]);
  if (!need.length) return;
  const res = await Promise.all(need.map(a => getJson(`items/${a.slug}.json`)));
  need.forEach((a, i) => { S.items[a.slug] = res[i].map(x => ({ slug: a.slug, date: x[0], amount: x[1], name: x[2], text: x[3] })); });
}
const haveItems = () => active().every(a => S.items[a.slug]);

const metaOf = (slug) => S.meta.accounts?.[slug] || {};
function firstDay(slugs) {
  let min = null;
  for (const s of slugs) for (const k of S.daily[s]?.keys() || []) { if (!min || k < min) min = k; break; }
  return min || today();
}
// Ngày đầu tiên mà mọi tài khoản đang chọn đều có dữ liệu đầy đủ (null = đủ từ đầu)
function teamFullFrom() {
  let max = null;
  for (const a of active()) { const f = metaOf(a.slug).fullFrom; if (f && (!max || f > max)) max = f; }
  return max;
}

function currentRange() {
  const now = new Date(), t = today();
  const first = firstDay(active().map(a => a.slug));
  switch (S.range) {
    case 'full': return { from: teamFullFrom() || first, to: t };
    case 'today': return { from: t, to: t };
    case '7': case '30': { const d = new Date(now); d.setDate(d.getDate() - (Number(S.range) - 1)); return { from: ymd(d), to: t }; }
    case 'thismonth': return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: t };
    case 'lastmonth': return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
    case 'thisyear': return { from: `${now.getFullYear()}-01-01`, to: t };
    case 'custom': return { from: $('from').value || first, to: $('to').value || t };
    default: return { from: first, to: t };
  }
}
const inRange = (day, r) => day >= r.from && day <= r.to;

function sumRange(slug, r) {
  let total = 0, count = 0, max = 0;
  for (const [day, g] of S.daily[slug] || []) if (inRange(day, r)) { total += g.total; count += g.count; if (g.max > max) max = g.max; }
  return { total, count, max };
}

// ---------- render ----------
function renderAll() {
  const r = currentRange();
  S.cur = r;
  renderChips();
  renderCoverage(r);
  renderKpis(r);
  renderShare(r);
  renderChart(r);
  renderTable(r);
}

function renderCoverage(r) {
  const box = $('coverage');
  const short = active().filter(a => metaOf(a.slug).fullFrom && r.from < metaOf(a.slug).fullFrom);
  const gapped = active().filter(a => (metaOf(a.slug).gaps || []).some(g => g.slice(0, 10) >= r.from));
  if (!short.length && !gapped.length) { box.hidden = true; return; }
  box.hidden = false;
  const parts = [];
  if (short.length) parts.push(`Zypage chỉ cho xem khoảng 10.100 lượt donate gần nhất của mỗi tài khoản, nên trước các ngày sau số liệu bị thiếu: ` +
    short.map(a => `<b>${esc(a.slug)}</b> từ ${fmtDay(metaOf(a.slug).fullFrom)}`).join(', ') +
    `. Chọn <b>"Đủ dữ liệu"</b> để so sánh công bằng.`);
  if (gapped.length) parts.push(`Có khoảng bị hở (bỏ lỡ một số lượt) ở: ` +
    gapped.map(a => `<b>${esc(a.slug)}</b> trước ${metaOf(a.slug).gaps.map(g => fmtDay(g.slice(0, 10))).join(', ')}`).join('; ') + '.');
  box.innerHTML = parts.map(p => `<p>${p}</p>`).join('');
}

function renderChips() {
  $('chips').replaceChildren(...TEAM.map(a => {
    const b = document.createElement('button');
    b.className = 'chip' + (S.on.has(a.slug) ? '' : ' off');
    b.setAttribute('aria-pressed', S.on.has(a.slug));
    const sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = a.color;
    b.append(sw, document.createTextNode(a.slug));
    b.title = 'Bật/tắt tài khoản này';
    b.onclick = () => {
      if (S.on.has(a.slug)) { if (S.on.size > 1) S.on.delete(a.slug); } else S.on.add(a.slug);
      S.feedLimit = 100;
      renderAll();
    };
    return b;
  }));
}

function renderKpis(r) {
  const t = today();
  const days = Math.max(1, daysBetween(r.from, r.to).length);
  const sums = Object.fromEntries(TEAM.map(a => [a.slug, sumRange(a.slug, r)]));
  const teamTotal = active().reduce((s, a) => s + sums[a.slug].total, 0);
  const teamCount = active().reduce((s, a) => s + sums[a.slug].count, 0);
  const teamToday = active().reduce((s, a) => s + (S.daily[a.slug].get(t)?.total || 0), 0);
  $('teamLabel').textContent = `Tổng team ${TEAM_NAME}` + (S.on.size < TEAM.length ? ` (${S.on.size} tài khoản)` : '') +
    ` · ${r.from === r.to ? fmtDay(r.from) : `${fmtDay(r.from)} – ${fmtDay(r.to)}`}`;
  $('teamTotal').textContent = money(teamTotal);
  $('teamSub').textContent = `${num(teamCount)} lượt · TB ${money(teamTotal / days)}/ngày · hôm nay ${money(teamToday)}`;

  $('accCards').innerHTML = TEAM.map(a => {
    const s = sums[a.slug], meta = metaOf(a.slug);
    const share = teamTotal && S.on.has(a.slug) ? (s.total / teamTotal * 100).toFixed(1) + '%' : '—';
    const tod = S.daily[a.slug].get(t)?.total || 0;
    let note = '';
    if (!meta.complete && !meta.capped) note = `<dt>Đã tải</dt><dd>${num(meta.cached || 0)} lượt</dd>`;
    else if (meta.oldest) note = `<dt>Dữ liệu từ</dt><dd title="${meta.capped ? 'Zypage chỉ cho xem ~10.100 lượt gần nhất' : 'Đủ toàn bộ lịch sử'}">${fmtDay(meta.oldest.slice(0, 10))}${meta.capped ? ' *' : ''}</dd>`;
    if (meta.total) note += `<dt>Lượt trên Zypage</dt><dd>${num(meta.total)}</dd>`;
    return `<div class="kpi acc${S.on.has(a.slug) ? '' : ' off'}" style="--c:${a.color}">
      <span class="label"><img class="avatar" src="https://zypage.com/assets/tmp/shop/avatar/${a.id}.webp" alt="" loading="lazy">
        <a href="https://zypage.com/${a.slug}" target="_blank" rel="noopener">${esc(a.slug)}</a></span>
      <b>${money(s.total)}</b>
      <dl>
        <dt>Số lượt</dt><dd>${num(s.count)}</dd>
        <dt>Tỷ trọng</dt><dd>${share}</dd>
        <dt>Hôm nay</dt><dd>${money(tod)}</dd>
        <dt>TB / ngày</dt><dd>${money(s.total / days)}</dd>
        <dt>Lớn nhất</dt><dd>${money(s.max)}</dd>
        ${note}
      </dl>
    </div>`;
  }).join('');
  $('accCards').querySelectorAll('img.avatar').forEach(img => img.addEventListener('error', () => { img.style.visibility = 'hidden'; }));
}

function renderShare(r) {
  const parts = active().map(a => ({ a, total: sumRange(a.slug, r).total }));
  const all = parts.reduce((s, p) => s + p.total, 0);
  const box = $('share');
  if (!all) { box.innerHTML = '<div class="empty">Chưa có donate trong khoảng này.</div>'; return; }
  const sorted = [...parts].sort((x, y) => y.total - x.total);
  box.innerHTML = `<div class="share-bar">${sorted.filter(p => p.total).map(p =>
      `<div style="flex:${p.total};background:${p.a.color}" title="${esc(p.a.slug)}: ${money(p.total)} (${(p.total / all * 100).toFixed(1)}%)"></div>`).join('')}</div>
    <div class="share-legend">${sorted.map(p =>
      `<span><span class="sw" style="background:${p.a.color}"></span><b>${(p.total / all * 100).toFixed(1)}%</b>${esc(p.a.slug)} <span class="muted">· ${money(p.total)}</span></span>`).join('')}</div>`;
}

// Thứ Hai của tuần chứa ngày d
function weekStart(d) {
  const x = new Date(d + 'T00:00:00');
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return ymd(x);
}

// ---------- khung biểu đồ chung ----------
const METRIC = {
  total: { name: 'Số tiền donate', of: (b) => b.total, fmt: money },
  count: { name: 'Số lượt donate', of: (b) => b.count, fmt: (v) => num(Math.round(v)) + ' lượt' },
  avg:   { name: 'Trung bình mỗi lượt', of: (b) => (b.count ? b.total / b.count : 0), fmt: money },
  max:   { name: 'Lượt donate lớn nhất', of: (b) => b.max, fmt: money },
};
const GROUP_NAME = { day: 'ngày', week: 'tuần', month: 'tháng', year: 'năm' };

// Sửa các tổ hợp không có nghĩa, khóa lựa chọn tương ứng trong ô chọn
function chartOptions() {
  // Bỏ giá trị lạ (ví dụ lưu từ bản cũ)
  for (const [id, key] of Object.entries(OPT_IDS)) if (![...$(id).options].some(op => op.value === S.chart[key])) S.chart[key] = CHART_DEFAULT[key];
  const o = { ...S.chart };
  const additive = o.metric === 'total' || o.metric === 'count'; // cộng dồn / chia tỷ trọng được
  const team = o.split === 'team' || S.on.size < 2;
  const lock = { share: !additive || team, stack: !additive || team };
  if (o.calc === 'share' && lock.share) o.calc = 'each';
  if (o.type === 'stack' && lock.stack) o.type = 'bar';
  const set = (id, val, dis) => {
    const el = $(id); el.value = val;
    for (const op of el.options) op.disabled = !!dis[op.value];
  };
  set('optMetric', o.metric, {});
  set('optGroup', o.group, {});
  set('optCalc', o.calc, { share: lock.share });
  set('optType', o.type, { stack: lock.stack });
  set('optSplit', o.split, {});
  $('chartReset').hidden = JSON.stringify(S.chart) === JSON.stringify(CHART_DEFAULT);
  return o;
}

function renderChart(r) {
  const o = chartOptions();
  const days = daysBetween(r.from, r.to);
  const nd = days.length;
  let group = o.group;
  if (group === 'auto') group = nd <= (narrow() ? 45 : 120) ? 'day' : nd <= (narrow() ? 240 : 540) ? 'week' : 'month';
  const keyOf = { day: (d) => d, week: weekStart, month: (d) => d.slice(0, 7), year: (d) => d.slice(0, 4) }[group];
  const labels = [...new Set(days.map(keyOf))];

  // Số liệu từng kỳ của mỗi tài khoản: {total, count, max}
  const bucketsOf = (slugs) => {
    const m = new Map(labels.map(k => [k, { total: 0, count: 0, max: 0 }]));
    for (const slug of slugs) for (const d of days) {
      const g = S.daily[slug].get(d); if (!g) continue;
      const b = m.get(keyOf(d)); b.total += g.total; b.count += g.count; if (g.max > b.max) b.max = g.max;
    }
    let run = { total: 0, count: 0, max: 0 };
    return labels.map(k => {
      const b = m.get(k);
      if (o.calc !== 'cum') return b;
      run = { total: run.total + b.total, count: run.count + b.count, max: Math.max(run.max, b.max) };
      return run;
    });
  };
  const M = METRIC[o.metric];
  const team = o.split === 'team';
  let series = team
    ? [{ name: `Tổng ${TEAM_NAME}`, color: '#c3c2b7', values: bucketsOf(active().map(a => a.slug)).map(M.of) }]
    : active().map(a => ({ name: a.slug, color: a.color, values: bucketsOf([a.slug]).map(M.of) }));
  let fmtValue = M.fmt, fmtAxis = shortMoney;
  if (o.calc === 'share') {
    const sums = labels.map((_, i) => series.reduce((t, s) => t + s.values[i], 0));
    series = series.map(s => ({ ...s, values: s.values.map((v, i) => (sums[i] ? (v / sums[i]) * 100 : 0)) }));
    fmtValue = (v) => v.toFixed(1).replace('.', ',') + '%';
    fmtAxis = (v) => Math.round(v) + '%';
  }

  const span = nd > 300;
  const fmtLabel = (k, short) => {
    if (group === 'year') return short ? k : `Năm ${k}`;
    if (group === 'month') return fmtMonth(k, short);
    const [y, m, d] = k.split('-');
    if (short) return span ? `${d}/${m}/${y.slice(2)}` : `${d}/${m}`;
    return group === 'week' ? `Tuần từ ${d}/${m}/${y}` : `${d}/${m}/${y}`;
  };
  $('chartTitle').textContent = M.name + (o.calc === 'cum' ? ' tích lũy' : '') + (o.calc === 'share' ? ' (tỷ trọng)' : '') + ' theo ' + GROUP_NAME[group];
  const note = $('chartNote');
  note.hidden = S.chart.group !== 'auto';
  note.textContent = `Tự động gom theo ${GROUP_NAME[group]} cho khoảng ${num(nd)} ngày. Đổi ở ô "Gom theo".`;

  const opts = { labels, series, fmtLabel, fmtValue, fmtAxis, height: narrow() ? 240 : 310,
    showTotal: o.calc !== 'share' && (o.metric === 'total' || o.metric === 'count') };
  if (o.type === 'line') lineChart($('chart'), opts);
  else groupedBarChart($('chart'), { ...opts, stacked: o.type === 'stack' });
}

const tag = (slug) => `<span class="tag"><i style="background:${acc(slug).color}"></i>${esc(slug)}</span>`;

function tableRows(r) {
  const accs = active();
  if (S.tab === 'feed') {
    const src = haveItems() ? accs.flatMap(a => S.items[a.slug]) : S.feed.filter(it => S.on.has(it.slug));
    const all = src.filter(it => inRange(it.date.slice(0, 10), r)).sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
    const msgCol = SHOW_MESSAGES;
    // Số tiền đặt ngay sau thời gian để điện thoại không phải vuốt ngang mới thấy
    return { all, partial: !haveItems(), head: ['Thời gian', 'Số tiền', 'Người donate', 'Tài khoản', ...(msgCol ? ['Lời nhắn'] : [])],
      csv: all.map(it => [it.date, it.amount, it.name, it.slug, ...(msgCol ? [it.text] : [])]),
      html: all.slice(0, S.feedLimit).map(it => `<tr><td>${esc(fmtDay(it.date.slice(0, 10), true))} ${esc(it.date.slice(11, 16))}</td><td class="num"><b>${money(it.amount)}</b></td><td>${esc(it.name)}</td><td>${tag(it.slug)}</td>${msgCol ? `<td class="msg">${esc(it.text)}</td>` : ''}</tr>`).join('') };
  }
  if (S.tab === 'day' || S.tab === 'month') {
    const keyOf = S.tab === 'day' ? (d) => d : (d) => d.slice(0, 7);
    const agg = new Map();
    for (const a of accs) for (const [day, g] of S.daily[a.slug]) if (inRange(day, r)) {
      const k = keyOf(day);
      const row = agg.get(k) || {};
      const c = row[a.slug] || { total: 0, count: 0 };
      c.total += g.total; c.count += g.count; row[a.slug] = c;
      agg.set(k, row);
    }
    const keys = [...agg.keys()].sort().reverse();
    const fmt = S.tab === 'day' ? fmtDay : fmtMonth;
    return { all: keys, head: [S.tab === 'day' ? 'Ngày' : 'Tháng', 'Tổng team', ...accs.map(a => a.slug), 'Số lượt'],
      csv: keys.map(k => { const row = agg.get(k); return [k, accs.reduce((s, a) => s + (row[a.slug]?.total || 0), 0), ...accs.map(a => row[a.slug]?.total || 0), accs.reduce((s, a) => s + (row[a.slug]?.count || 0), 0)]; }),
      html: keys.map(k => { const row = agg.get(k);
        const tot = accs.reduce((s, a) => s + (row[a.slug]?.total || 0), 0), cnt = accs.reduce((s, a) => s + (row[a.slug]?.count || 0), 0);
        return `<tr><td>${fmt(k)}</td><td class="num team-col">${money(tot)}</td>${accs.map(a => `<td class="num" title="${num(row[a.slug]?.count || 0)} lượt">${row[a.slug] ? money(row[a.slug].total) : '<span class="muted">—</span>'}</td>`).join('')}<td class="num">${num(cnt)}</td></tr>`; }).join('') };
  }
  // Top người donate (gộp theo tên trên cả team) - cần dữ liệu chi tiết
  if (!haveItems()) return { loading: true, all: [] };
  const m = new Map();
  for (const a of accs) for (const it of S.items[a.slug]) {
    if (!inRange(it.date.slice(0, 10), r)) continue;
    const g = m.get(it.name) || { name: it.name, total: 0, count: 0, by: {} };
    g.total += it.amount; g.count++; g.by[a.slug] = (g.by[a.slug] || 0) + it.amount;
    m.set(it.name, g);
  }
  const all = [...m.values()].sort((x, y) => y.total - x.total);
  return { all, head: ['#', 'Người donate', 'Tổng', 'Số lượt', ...accs.map(a => a.slug)],
    csv: all.map((g, i) => [i + 1, g.name, g.total, g.count, ...accs.map(a => g.by[a.slug] || 0)]),
    html: all.slice(0, 200).map((g, i) => `<tr><td class="num">${i + 1}</td><td>${esc(g.name)}</td><td class="num team-col">${money(g.total)}</td><td class="num">${num(g.count)}</td>${accs.map(a => `<td class="num">${g.by[a.slug] ? money(g.by[a.slug]) : '<span class="muted">—</span>'}</td>`).join('')}</tr>`).join('') };
}

async function renderTable(r) {
  const t = tableRows(r);
  S.lastTable = t;
  if (t.loading) {
    $('table').innerHTML = '<div class="empty">Đang tải dữ liệu chi tiết…</div>';
    try { await ensureItems(); } catch (e) { $('table').innerHTML = `<div class="empty">Không tải được dữ liệu: ${esc(e.message)}</div>`; return; }
    return renderTable(S.cur);
  }
  if (!t.all.length) {
    $('table').innerHTML = `<div class="empty">Chưa có donate trong khoảng này.${t.partial ? ' <button id="moreBtn" class="secondary">Tìm trong toàn bộ dữ liệu</button>' : ''}</div>`;
    bindMore(); return;
  }
  const numCols = new Set(S.tab === 'feed' ? [1] : S.tab === 'donors' ? [0, 2, 3, ...active().map((_, i) => 4 + i)] : t.head.map((_, i) => i).slice(1));
  let more = '';
  if (S.tab === 'feed' && (t.all.length > S.feedLimit || t.partial)) more = `<div class="more">Đang hiện ${num(Math.min(S.feedLimit, t.all.length))}${t.partial ? '' : ' / ' + num(t.all.length)} lượt. <button id="moreBtn" class="secondary">Xem thêm</button></div>`;
  if (S.tab === 'donors' && t.all.length > 200) more = `<div class="more">Hiện 200 / ${num(t.all.length)} người. Dùng "Xuất CSV" để lấy đủ.</div>`;
  $('table').innerHTML = `<table class="tab-${S.tab}"><thead><tr>${t.head.map((h, i) => `<th class="${numCols.has(i) ? 'num' : ''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${t.html}</tbody></table>${more}`;
  bindMore();
}
function bindMore() {
  const mb = $('moreBtn');
  if (mb) mb.onclick = async () => {
    mb.disabled = true; mb.textContent = 'Đang tải…';
    try { await ensureItems(); } catch (_) {}
    S.feedLimit += 200; renderTable(S.cur);
  };
}

// ---------- trạng thái cập nhật ----------
function renderSync() {
  const m = S.meta;
  const accs = m.accounts || {};
  const done = (a) => accs[a.slug]?.complete || accs[a.slug]?.capped;
  const blocked = Date.now() < (m.blockedUntil || 0);
  let text = m.lastSync ? `Cập nhật lần cuối ${fmtTime(m.lastSync)} · tự cập nhật khoảng 15 phút một lần.` : 'Đang chuẩn bị số liệu lần đầu…';
  if (m.lastSync && Date.now() - m.lastSync > 2 * 3600e3) text = `Cập nhật lần cuối ${fmtTime(m.lastSync)} · máy cập nhật số liệu có thể đang tắt.`;
  if (blocked) text = `Zypage đang tạm chặn vì truy cập nhiều, sẽ tự tải tiếp sau ${fmtTime(m.blockedUntil)}.`;
  $('syncText').textContent = text;
  $('syncText').classList.toggle('blocked', blocked);

  const incomplete = TEAM.filter(a => !done(a));
  $('syncPanel').hidden = incomplete.length === 0;
  if (incomplete.length) {
    $('syncRows').innerHTML = TEAM.map(a => {
      const s = accs[a.slug] || {};
      const target = Math.min(s.total || a.size || 0, 10100);
      const pct = done(a) ? 100 : target ? Math.min(99, (s.cached || 0) / target * 100) : 0;
      const info = s.complete ? `Đủ ${num(s.cached || 0)} lượt`
        : s.capped ? `${num(s.cached || 0)} lượt gần nhất (giới hạn Zypage)`
        : target ? `${num(s.cached || 0)} / ${num(target)} lượt (${pct.toFixed(0)}%)` : 'Đang chờ…';
      return `<div class="sync-row"><span class="name"><span class="tag"><i style="background:${a.color}"></i>${esc(a.slug)}</span></span>
        <div class="progress"><div style="width:${pct}%;background:${a.color}"></div></div><span class="info">${info}</span></div>`;
    }).join('');
  }
}

// ---------- sự kiện ----------
$('rangeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  S.range = b.dataset.range;
  $('rangeSeg').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelector('.custom').hidden = S.range !== 'custom';
  if (S.range === 'custom' && !$('from').value) { const r = currentRange(); $('from').value = r.from; $('to').value = r.to; }
  S.feedLimit = 100;
  renderAll();
});
['from', 'to'].forEach(id => $(id).addEventListener('change', renderAll));
const OPT_IDS = { optMetric: 'metric', optGroup: 'group', optCalc: 'calc', optType: 'type', optSplit: 'split' };
for (const [id, key] of Object.entries(OPT_IDS)) $(id).addEventListener('change', () => {
  S.chart[key] = $(id).value;
  try { localStorage.setItem('chartOpts', JSON.stringify(S.chart)); } catch (_) {}
  renderChart(S.cur);
});
$('chartReset').addEventListener('click', () => {
  S.chart = { ...CHART_DEFAULT };
  try { localStorage.removeItem('chartOpts'); } catch (_) {}
  renderChart(S.cur);
});
$('tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  S.tab = b.dataset.tab;
  $('tabs').querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
  renderTable(S.cur);
});

function csvCell(v) { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
$('csv').addEventListener('click', async () => {
  if (S.tab === 'feed' || S.tab === 'donors') {
    $('csv').disabled = true;
    try { await ensureItems(); } finally { $('csv').disabled = false; }
  }
  const t = tableRows(S.cur);
  if (!t.head) return;
  const csv = '﻿' + [t.head, ...t.csv].map(r => r.map(csvCell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `donate-${TEAM_NAME.toLowerCase()}-${S.tab}-${S.cur.from}_${S.cur.to}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

let resizeT, lastW = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === lastW) return; // điện thoại: thanh địa chỉ ẩn/hiện không cần vẽ lại
  lastW = window.innerWidth;
  clearTimeout(resizeT); resizeT = setTimeout(() => renderChart(S.cur), 200);
});

// Tự làm mới khi có số liệu mới (mỗi 5 phút, và khi quay lại tab)
async function refresh() {
  try {
    const meta = await getJson('meta.json');
    if (meta.generatedAt !== S.meta.generatedAt) { await loadData(); renderSync(); renderAll(); }
  } catch (_) {}
}
setInterval(refresh, 5 * 60e3);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

(async function init() {
  try {
    await loadData();
  } catch (e) {
    $('syncText').textContent = 'Chưa có số liệu. Lần cập nhật đầu tiên đang chạy, hãy quay lại sau ít phút.';
    return;
  }
  renderSync();
  renderAll();
})();
