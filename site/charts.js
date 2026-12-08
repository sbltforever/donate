// Biểu đồ SVG tự vẽ (không dùng thư viện ngoài): đường theo ngày, cột nhóm theo tháng.
const SVGNS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function shortMoney(n) {
  const a = Math.abs(n);
  const f = (v, u) => (Math.round(v * 10) / 10).toLocaleString('vi-VN') + u;
  if (a >= 1e9) return f(n / 1e9, ' tỷ');
  if (a >= 1e6) return f(n / 1e6, ' tr');
  if (a >= 1e3) return f(n / 1e3, 'k');
  return String(Math.round(n));
}

function niceTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw);
  const ticks = [];
  for (let v = 0; v < max + step * 0.999; v += step) ticks.push(v);
  return ticks;
}

function getTooltip(container) {
  let tt = container.querySelector(':scope > .tt');
  if (!tt) { tt = document.createElement('div'); tt.className = 'tt'; tt.hidden = true; container.appendChild(tt); }
  return tt;
}
// Tên tài khoản / nhãn luôn gán bằng textContent.
function fillTooltip(tt, title, rows) {
  tt.replaceChildren();
  const h = document.createElement('div'); h.className = 'tt-title'; h.textContent = title; tt.append(h);
  for (const r of rows) {
    const row = document.createElement('div'); row.className = 'tt-row';
    const key = document.createElement('span'); key.className = 'tt-key'; key.style.background = r.color;
    const v = document.createElement('b'); v.textContent = r.value;
    const l = document.createElement('span'); l.className = 'tt-label'; l.textContent = r.label;
    row.append(key, v, l); tt.append(row);
  }
}
function placeTooltip(tt, container, x, y) {
  tt.hidden = false;
  const cw = container.clientWidth, w = tt.offsetWidth;
  let left = x + 16;
  if (left + w > cw + container.scrollLeft) left = x - 16 - w;
  tt.style.left = Math.max(container.scrollLeft, left) + 'px';
  tt.style.top = Math.max(0, y - 20) + 'px';
}

function emptyChart(container, text) {
  container.replaceChildren();
  const d = document.createElement('div'); d.className = 'empty'; d.textContent = text; container.append(d);
}

/** Biểu đồ đường: labels = ['2026-11-01', ...], series = [{name, color, values}] */
function lineChart(container, { labels, series, fmtLabel, fmtValue, fmtAxis = shortMoney, showTotal = true, height = 300 }) {
  if (!labels.length || !series.length) return emptyChart(container, 'Chưa có dữ liệu trong khoảng này.');
  container.replaceChildren();
  const W = Math.max(320, container.clientWidth), H = height;
  const m = { l: 52, r: series.length <= 4 && W >= 520 ? 104 : 16, t: 14, b: 28 }; // màn hình hẹp: bỏ nhãn cuối đường, xem chú thích phía trên
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img' }, container);
  const n = labels.length;
  const max = Math.max(1, ...series.flatMap(s => s.values));
  const ticks = niceTicks(max), top = ticks[ticks.length - 1];
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const x = (i) => m.l + (n === 1 ? pw / 2 : (i * pw) / (n - 1));
  const y = (v) => m.t + ph - (v / top) * ph;

  for (const t of ticks) {
    svgEl('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t ? 'grid' : 'baseline' }, svg);
    svgEl('text', { x: m.l - 8, y: y(t) + 4, class: 'axis', 'text-anchor': 'end' }, svg).textContent = fmtAxis(t);
  }
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 90))));
  for (let i = 0; i < n; i += every) {
    svgEl('text', { x: x(i), y: H - 8, class: 'axis', 'text-anchor': i === 0 && n > 1 ? 'start' : 'middle' }, svg).textContent = fmtLabel(labels[i], true);
  }
  for (const s of series) {
    const d = s.values.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join('');
    svgEl('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    if (n === 1) svgEl('circle', { cx: x(0), cy: y(s.values[0]), r: 4, fill: s.color }, svg);
  }
  // Nhãn tên ở cuối đường (tránh chồng chữ)
  if (m.r > 16) {
    const ends = series.map(s => ({ s, y: y(s.values[n - 1]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 14);
    const over = ends.length ? ends[ends.length - 1].y - (H - m.b) : 0;
    if (over > 0) ends.forEach(e => e.y -= over);
    for (const e of ends) svgEl('text', { x: W - m.r + 8, y: e.y + 4, class: 'endlabel' }, svg).textContent = e.s.name;
  }

  // Lớp hover: đường dọc bắt theo ngày gần nhất, tooltip liệt kê mọi tài khoản
  const cross = svgEl('line', { y1: m.t, y2: m.t + ph, class: 'cross', visibility: 'hidden' }, svg);
  const dots = series.map(s => svgEl('circle', { r: 4, fill: s.color, class: 'dot', visibility: 'hidden' }, svg));
  const hit = svgEl('rect', { x: m.l - 8, y: 0, width: pw + 16, height: H, fill: 'transparent', tabindex: 0 }, svg);
  const tt = getTooltip(container);
  let cur = n - 1;
  const show = (i, clientY) => {
    cur = i;
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    series.forEach((s, k) => { dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(s.values[i])); dots[k].setAttribute('visibility', 'visible'); });
    const rows = series.map(s => ({ color: s.color, label: s.name, value: fmtValue(s.values[i]) , raw: s.values[i] })).sort((a, b) => b.raw - a.raw);
    if (series.length > 1 && showTotal) rows.push({ color: 'transparent', label: 'Tổng', value: fmtValue(series.reduce((t, s) => t + s.values[i], 0)) });
    fillTooltip(tt, fmtLabel(labels[i]), rows);
    const r = svg.getBoundingClientRect(), cr = container.getBoundingClientRect();
    placeTooltip(tt, container, (x(i) * r.width) / W + (r.left - cr.left) + container.scrollLeft, clientY != null ? clientY - cr.top : m.t + 20);
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); tt.hidden = true; };
  const onPoint = (e) => {
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) * W) / r.width;
    const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - m.l) * (n - 1)) / pw)));
    show(i, e.clientY);
  };
  hit.addEventListener('pointermove', onPoint);
  hit.addEventListener('pointerdown', onPoint); // chạm trên điện thoại
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('focus', () => show(cur));
  hit.addEventListener('blur', hide);
  hit.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') { show(Math.max(0, cur - 1)); e.preventDefault(); }
    if (e.key === 'ArrowRight') { show(Math.min(n - 1, cur + 1)); e.preventDefault(); }
  });
}

/** Biểu đồ cột nhóm: mỗi nhãn (tháng) một nhóm, mỗi tài khoản một cột. */
function groupedBarChart(container, { labels, series, fmtLabel, fmtValue, fmtAxis = shortMoney, showTotal = true, stacked = false, height = 300 }) {
  if (!labels.length || !series.length) return emptyChart(container, 'Chưa có dữ liệu trong khoảng này.');
  container.replaceChildren();
  const k = series.length, n = labels.length;
  const m = { l: 52, r: 12, t: 14, b: 28 };
  const minGroup = stacked ? 10 : k * 4 + 8; // co vừa khung; chỉ cuộn ngang khi quá nhiều cột
  const W = Math.max(container.clientWidth, m.l + m.r + n * minGroup), H = height;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img' }, container);
  const max = Math.max(1, ...(stacked ? labels.map((_, i) => series.reduce((t, s) => t + s.values[i], 0)) : series.flatMap(s => s.values)));
  const ticks = niceTicks(max), top = ticks[ticks.length - 1];
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const gw = pw / n, pad = Math.min(16, gw * 0.2);
  const bw = stacked ? Math.max(3, Math.min(40, gw - pad)) : Math.max(3, Math.min(28, (gw - pad - 2 * (k - 1)) / k));
  const y = (v) => m.t + ph - (v / top) * ph;

  for (const t of ticks) {
    svgEl('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: t ? 'grid' : 'baseline' }, svg);
    svgEl('text', { x: m.l - 8, y: y(t) + 4, class: 'axis', 'text-anchor': 'end' }, svg).textContent = fmtAxis(t);
  }
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 70))));
  const tt = getTooltip(container);
  for (let i = 0; i < n; i++) {
    const gx = m.l + i * gw;
    const g = svgEl('g', { class: 'bargroup', tabindex: 0 }, svg);
    svgEl('rect', { x: gx, y: m.t, width: gw, height: ph, class: 'groupwash' }, g);
    const inner = k * bw + (k - 1) * 2;
    if (stacked) {
      // Cột chồng: các đoạn xếp từ dưới lên, chỉ bo tròn đầu đoạn trên cùng
      const bx = gx + (gw - bw) / 2;
      let base = 0;
      const segs = series.map(s => ({ s, v: s.values[i] })).filter(o => o.v > 0);
      segs.forEach((o, j) => {
        const y0 = y(base), y1 = y(base + o.v); base += o.v;
        const isTop = j === segs.length - 1, r = isTop ? Math.min(4, bw / 2, y0 - y1) : 0;
        const d = `M${bx},${y0}V${y1 + r}Q${bx},${y1} ${bx + r},${y1}H${bx + bw - r}Q${bx + bw},${y1} ${bx + bw},${y1 + r}V${y0}Z`;
        svgEl('path', { d, fill: o.s.color }, g);
        if (!isTop && y0 - y1 > 2) svgEl('line', { x1: bx, x2: bx + bw, y1, y2: y1, class: 'seg-gap' }, g);
      });
    } else series.forEach((s, j) => {
      const v = s.values[i]; if (!v) return;
      const bx = gx + (gw - inner) / 2 + j * (bw + 2), by = y(v), bh = m.t + ph - by;
      const r = Math.min(4, bw / 2, bh);
      // Bo tròn 4px ở đầu cột, chân cột vuông trên trục
      const d = `M${bx},${m.t + ph}V${by + r}Q${bx},${by} ${bx + r},${by}H${bx + bw - r}Q${bx + bw},${by} ${bx + bw},${by + r}V${m.t + ph}Z`;
      svgEl('path', { d, fill: s.color }, g);
    });
    if (i % every === 0) svgEl('text', { x: gx + gw / 2, y: H - 8, class: 'axis', 'text-anchor': 'middle' }, svg).textContent = fmtLabel(labels[i], true);
    const show = (clientY) => {
      const rows = series.map(s => ({ color: s.color, label: s.name, value: fmtValue(s.values[i]), raw: s.values[i] })).sort((a, b) => b.raw - a.raw);
      if (k > 1 && showTotal) rows.push({ color: 'transparent', label: 'Tổng', value: fmtValue(series.reduce((t, s) => t + s.values[i], 0)) });
      fillTooltip(tt, fmtLabel(labels[i]), rows);
      const r = svg.getBoundingClientRect(), cr = container.getBoundingClientRect();
      placeTooltip(tt, container, ((gx + gw) * r.width) / W + (r.left - cr.left) + container.scrollLeft - 12, clientY != null ? clientY - cr.top : m.t + 20);
    };
    g.addEventListener('pointermove', (e) => show(e.clientY));
    g.addEventListener('pointerdown', (e) => show(e.clientY));
    g.addEventListener('focus', () => show());
    g.addEventListener('pointerleave', () => { tt.hidden = true; });
    g.addEventListener('blur', () => { tt.hidden = true; });
  }
  // Kênh lớn nhiều tháng: cuộn tới tháng mới nhất
  container.scrollLeft = container.scrollWidth;
}
