#!/usr/bin/env node
// Lấy donate mới của team từ Zypage, lưu lịch sử vào thư mục store,
// rồi xuất các file số liệu gọn cho trang web vào thư mục out.
//
//   node collector/collect.js --store store --out site/data [--max-minutes 40] [--build-only]
//
// Lịch sử trong store được giữ qua các lần chạy (trên GitHub nằm ở nhánh "data"),
// nên mỗi lần chỉ cần tải lượt donate mới. Zypage chỉ cho xem ~10.100 lượt gần nhất
// mỗi tài khoản, phần cũ hơn không lấy được.
const fs = require('fs');
const path = require('path');
const { TEAM, TEAM_NAME, SHOW_MESSAGES } = require('../site/team.js');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const STORE = path.resolve(arg('store', 'store'));
const OUT = path.resolve(arg('out', 'site/data'));
const MAX_MINUTES = Number(arg('max-minutes', 40));
const BUILD_ONLY = args.includes('--build-only');

// Nói rõ chương trình là ai khi gọi Zypage.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts = {}) => realFetch(url, {
  ...opts,
  headers: { 'User-Agent': 'tong_hop_donate_sblt (thong ke donate team SBLT)', ...(opts.headers || {}) },
});
const Z = require('./zypage.js');

const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return def; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// Lưu lịch sử mỗi tài khoản thành 1 file JSON gọn (mỗi lượt là 1 mảng).
const fileStore = {
  file: (id) => path.join(STORE, 'raw', id + '.json'),
  async get(id) {
    const v = readJson(this.file(id), null);
    if (!v) return null;
    return { complete: !!v.c, capped: !!v.p, total: v.n || 0, gaps: v.g || [],
      items: v.i.map(a => ({ id: a[0], date: a[1], amount: a[2], name: a[3], text: a[4], userId: a[5] })) };
  },
  async set(id, { items, complete, capped, total, gaps }) {
    writeJson(this.file(id), { c: complete, p: !!capped, n: total || 0, g: gaps || [],
      i: items.map(it => [it.id, it.date, it.amount, it.name, it.text, it.userId]) });
  },
};

async function collect(state) {
  if (Date.now() < (state.blockedUntil || 0)) {
    log('Zypage đang tạm chặn tới', new Date(state.blockedUntil).toISOString(), '- bỏ qua lần này.');
    return;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), MAX_MINUTES * 60e3); // dừng trước khi hết giờ chạy
  const accs = state.accounts;
  const done = (a) => accs[a.slug]?.complete || accs[a.slug]?.capped;
  const order = [...TEAM].sort((a, b) => {
    if (!!done(a) !== !!done(b)) return done(a) ? -1 : 1;
    return (accs[a.slug]?.total || a.size || Infinity) - (accs[b.slug]?.total || b.size || Infinity);
  });
  try {
    for (const a of order) {
      log(`${a.slug}: bắt đầu`);
      try {
        const res = await Z.fetchDonations(a.id, {
          store: fileStore, saveEvery: 10, signal: ctrl.signal, onTotal: () => true,
          onProgress: ({ phase, page, pages, cached }) => { if (page % 20 === 0) log(`${a.slug}: ${phase} trang ${page}/${pages}, đã có ${cached}`); },
        });
        accs[a.slug] = { cached: res.cached, total: res.total, complete: res.complete, capped: res.capped,
          gaps: res.gaps, lastSync: Date.now(), error: null };
        log(`${a.slug}: xong, ${res.cached} lượt, ${res.requests} lần gọi${res.capped ? ' (chạm giới hạn Zypage)' : ''}`);
      } catch (e) {
        if (e.cached != null) accs[a.slug] = { ...(accs[a.slug] || {}), cached: e.cached };
        if (e.name === 'RateLimitError') {
          state.blockedUntil = Date.now() + (e.retryAfter || 600) * 1000 + 30e3;
          log(`${a.slug}: Zypage tạm chặn, lần sau tải tiếp.`);
          return;
        }
        if (e.name === 'AbortError') { log(`${a.slug}: hết giờ chạy, lần sau tải tiếp.`); return; }
        accs[a.slug] = { ...(accs[a.slug] || {}), error: String(e.message || e) };
        log(`${a.slug}: lỗi`, e.message || e);
      }
    }
    state.lastSync = Date.now();
    state.blockedUntil = 0;
  } finally {
    clearTimeout(timer);
  }
}

// Xuất số liệu cho trang web:
//   meta.json   trạng thái từng tài khoản
//   daily.json  tổng theo ngày (nhỏ, tải ngay khi mở trang)
//   feed.json   300 lượt donate mới nhất của cả team
//   items/<slug>.json  toàn bộ lượt donate đã có (chỉ tải khi cần)
async function build(state) {
  const meta = { team: TEAM_NAME, generatedAt: Date.now(), lastSync: state.lastSync || 0,
    blockedUntil: state.blockedUntil || 0, accounts: {} };
  const daily = {}, feed = [];
  for (const a of TEAM) {
    const c = (await fileStore.get(a.id)) || { items: [], complete: false, capped: false, total: 0, gaps: [] };
    const items = c.items;
    const oldest = items.length ? items[items.length - 1].date : null;
    let fullFrom = null;
    if (c.capped && oldest) { const d = new Date(oldest.slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); fullFrom = d.toISOString().slice(0, 10); }
    const st = state.accounts[a.slug] || {};
    meta.accounts[a.slug] = { cached: items.length, total: c.total || st.total || 0, complete: c.complete, capped: c.capped,
      oldest, fullFrom, gaps: c.gaps, lastSync: st.lastSync || 0, error: st.error || null };

    const m = new Map();
    for (const it of items) {
      const k = it.date.slice(0, 10);
      const g = m.get(k) || [k, 0, 0, 0];
      g[1] += it.amount; g[2]++; if (it.amount > g[3]) g[3] = it.amount;
      m.set(k, g);
    }
    daily[a.slug] = [...m.values()].sort((x, y) => (x[0] < y[0] ? -1 : 1));
    for (const it of items.slice(0, 300)) feed.push([a.slug, it.date, it.amount, it.name, SHOW_MESSAGES ? it.text : '']);
    writeJson(path.join(OUT, 'items', a.slug + '.json'), items.map(it => [it.date, it.amount, it.name, SHOW_MESSAGES ? it.text : '']));
  }
  feed.sort((x, y) => (x[1] < y[1] ? 1 : x[1] > y[1] ? -1 : 0));
  writeJson(path.join(OUT, 'meta.json'), meta);
  writeJson(path.join(OUT, 'daily.json'), daily);
  writeJson(path.join(OUT, 'feed.json'), feed.slice(0, 300));
}

(async () => {
  const stateFile = path.join(STORE, 'state.json');
  const state = readJson(stateFile, { accounts: {} });
  state.accounts = state.accounts || {};
  if (!BUILD_ONLY) await collect(state);
  writeJson(stateFile, state);
  await build(state);
  log('Đã xuất số liệu vào', OUT);
})().catch(e => { console.error(e); process.exit(1); });
