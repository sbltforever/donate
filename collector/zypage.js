// Lấy và tổng hợp dữ liệu donate công khai của một trang Zypage.
const ZYPAGE = 'https://zypage.com';
const PAGE_SIZE = 100; // API trả tối đa 100 lượt mỗi trang
// API chỉ cho xem tới trang 101 (khoảng 10.100 lượt gần nhất); trang sau đó trả lặp lại trang 101.
const ZYPAGE_HISTORY_CAP = 10000;

/** "https://zypage.com/mixigaming?x" | "zypage.com/mixigaming" | "mixigaming" -> "mixigaming" */
function parseSlug(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Hãy nhập link Zypage.');
  s = s.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  if (/^zypage\.com/i.test(s)) s = s.slice('zypage.com'.length);
  s = s.replace(/^\/+/, '').split(/[/?#]/)[0];
  if (!/^[\w.\-]+$/.test(s)) throw new Error('Link Zypage không hợp lệ.');
  return s;
}

/** Tìm shop_id và thông tin trang từ link. */
async function getShop(slug) {
  const res = await fetch(`${ZYPAGE}/${encodeURIComponent(slug)}`, { credentials: 'omit' });
  if (res.status === 429 || res.status === 403) throw new RateLimitError(Number(res.headers.get('retry-after')) || 0);
  if (!res.ok) throw new Error(`Không mở được trang zypage.com/${slug} (HTTP ${res.status}).`);
  const html = await res.text();
  const m = html.match(/shop_id\s*=\s*['"](\d+)['"]/);
  if (!m) throw new Error(`Không tìm thấy trang donate "${slug}" trên Zypage.`);
  const id = m[1];
  let info = {};
  try {
    await sleep(REQUEST_DELAY_MS);
    const j = await fetchJson(`${ZYPAGE}/api/get_data_by_id?table=shop&data=info&id=${id}`);
    info = JSON.parse(j.data.info || '{}');
  } catch (e) { if (e instanceof RateLimitError) throw e; /* thông tin phụ, không bắt buộc */ }
  await sleep(REQUEST_DELAY_MS);
  return { id, slug, name: info.name || slug, currency: (info.currency || 'vnd').toUpperCase(), avatar: info.avatar };
}

const REQUEST_DELAY_MS = 2000; // nghỉ giữa 2 lần gọi để không bị Cloudflare chặn

class RateLimitError extends Error {
  constructor(retryAfter) {
    const mins = retryAfter ? Math.ceil(retryAfter / 60) : null;
    super('Zypage đang tạm chặn vì truy cập quá nhiều (Cloudflare 1015).' +
      (mins ? ` Hãy đợi khoảng ${mins} phút rồi thử lại, trong lúc đó đừng mở Zypage.` : ' Hãy đợi khoảng 10 phút rồi thử lại.'));
    this.name = 'RateLimitError';
    this.retryAfter = retryAfter || 0;
  }
}

const sleep = (ms, signal) => new Promise((ok, fail) => {
  const t = setTimeout(ok, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); fail(new DOMException('Đã dừng', 'AbortError')); }, { once: true });
});

async function fetchJson(url, { signal } = {}) {
  for (let i = 0; ; i++) {
    let r;
    try {
      r = await fetch(url, { credentials: 'omit', signal });
    } catch (e) {
      if (e.name === 'AbortError' || i >= 1) throw e;
      await sleep(3000, signal); // lỗi mạng: thử lại đúng 1 lần
      continue;
    }
    // Bị chặn: dừng hẳn, không thử lại (thử lại chỉ kéo dài thời gian bị chặn)
    if (r.status === 429 || r.status === 403) throw new RateLimitError(Number(r.headers.get('retry-after')) || 0);
    if (!r.ok) {
      if (r.status >= 500 && i < 1) { await sleep(3000, signal); continue; }
      throw new Error('HTTP ' + r.status);
    }
    try { return await r.json(); }
    catch (_) { throw new RateLimitError(0); } // trang chặn trả HTML thay vì JSON
  }
}

function historyUrl(shopId, page) {
  return `${ZYPAGE}/api/shop_donate_statics?target=history&type=all&child_type=all&shop_id=${shopId}&page=${page}&limit=${PAGE_SIZE}`;
}

function parseItem(raw) {
  let d = {};
  try { d = JSON.parse(raw.data || '{}'); } catch (_) {}
  let info = {};
  try { info = JSON.parse(raw.info || '{}'); } catch (_) {}
  return {
    id: raw.order_id,
    date: String(raw.date || ''),            // "YYYY-MM-DD HH:mm:ss"
    amount: Number(d.amount) || 0,
    name: d.name || info.name || 'Ẩn danh',
    text: d.text || '',
    type: d.type || '',
    userId: raw.id_user,
  };
}

/**
 * Tải lịch sử donate (mới -> cũ). Dừng khi gặp lượt cũ hơn `from` (YYYY-MM-DD).
 * onProgress({loaded, total, page, pages})
 */
async function fetchDonations(shopId, { from, to, onProgress, signal, onTotal, store, delayMs = REQUEST_DELAY_MS, saveEvery = 5 } = {}) {
  // Bộ nhớ đệm: { items: [...] từ mới nhất trở xuống, complete: đã tới lượt cũ nhất chưa,
  //   capped: đã chạm giới hạn của Zypage (API chỉ trả ~10.100 lượt gần nhất), gaps: các ngày bị hở }
  const cache = (store && await store.get(shopId)) || { items: [], complete: false };
  const known = new Set(cache.items.map(it => it.id));
  let items = cache.items, complete = cache.complete, capped = !!cache.capped;
  const gaps = cache.gaps || [];
  let requests = 0, total = cache.total || 0, pages = 1;

  const getPage = async (p) => {
    if (requests > 0) await sleep(delayMs, signal);
    requests++;
    const r = await fetchJson(historyUrl(shopId, p), { signal });
    total = Number(r?.data?.total) || total;
    pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    return (r?.data?.data || []).map(parseItem);
  };
  const save = async () => { if (store) await store.set(shopId, { items, complete, capped, total, gaps }); };
  const filtered = () => items.filter(it => {
    const day = it.date.slice(0, 10);
    return (!from || day >= from) && (!to || day <= to);
  });
  const report = (phase, page) => onProgress && onProgress({ phase, page, pages, total, cached: items.length });

  // 1) Lượt donate MỚI: tải từ trang 1 cho tới khi gặp lượt đã có trong bộ nhớ đệm
  //    (thường chỉ cần 1 lần gọi).
  if (items.length) {
    const fresh = [];
    for (let p = 1; ; p++) {
      const list = await getPage(p);
      report('new', p);
      let linked = !list.length, added = 0;
      for (const it of list) {
        if (known.has(it.id)) linked = true;
        else if (!fresh.some(f => f.id === it.id)) { fresh.push(it); added++; }
      }
      if (linked || p >= pages) break;
      // Chạm giới hạn trang mà vẫn chưa nối được với dữ liệu cũ (lâu ngày không cập nhật,
      // có hơn ~10.100 lượt mới) -> phần ở giữa không lấy được nữa, ghi nhận chỗ hở.
      if (!added) { gaps.push(fresh[fresh.length - 1].date); break; }
    }
    fresh.forEach(it => known.add(it.id));
    items = fresh.concat(items);
    // Dữ liệu cũ (bản trước) từng bị đánh dấu "đủ" nhầm khi chạm giới hạn -> sửa lại.
    if (complete && total && items.length < total - 5 && items.length >= ZYPAGE_HISTORY_CAP) { complete = false; capped = true; }
    await save();
  }

  // 2) Lượt donate CŨ hơn phần đã lưu (nếu khoảng thời gian cần tới).
  const oldestDay = () => (items.length ? items[items.length - 1].date.slice(0, 10) : null);
  const needOlder = () => !complete && !capped && (!items.length || !from || oldestDay() >= from);

  if (needOlder()) {
    // Bắt đầu lùi 1 trang so với phần đã có để chắc chắn không bị hở (trùng thì bỏ qua).
    let p = Math.max(1, Math.floor(items.length / PAGE_SIZE));
    if (!items.length) {
      const list = await getPage(1);
      list.forEach(it => { if (!known.has(it.id)) { known.add(it.id); items.push(it); } });
      if (!list.length || pages <= 1) complete = true;
      report('old', 1);
      p = 2;
    }
    const remaining = Math.max(0, pages - p + 1);
    if (needOlder() && !from && remaining > 30 && onTotal &&
        !(await onTotal({ total, pages: remaining, cached: items.length }))) {
      await save();
      throw new DOMException('Đã dừng', 'AbortError');
    }
    try {
      let sinceSave = 0, firstPage = true;
      while (needOlder()) {
        if (p > pages) { complete = true; break; }
        const list = await getPage(p);
        if (!list.length) { complete = true; break; }
        let added = 0;
        list.forEach(it => { if (!known.has(it.id)) { known.add(it.id); items.push(it); added++; } });
        report('old', p);
        // Zypage trả lặp lại cùng một trang khi vượt quá ~10.100 lượt -> dừng, không lấy được cũ hơn.
        // (Trang đầu tiên của lượt tải tiếp được phép trùng vì cố ý lùi 1 trang.)
        if (!added && !firstPage) { capped = true; break; }
        firstPage = false;
        p++;
        if (++sinceSave >= saveEvery) { sinceSave = 0; await save(); }
      }
    } catch (e) {
      // Bị chặn / bấm dừng giữa chừng: vẫn lưu phần đã tải để lần sau tải tiếp
      await save();
      e.cached = items.length;
      throw e;
    }
    await save();
  }

  return { items: filtered(), requests, cached: items.length, complete, capped, total, gaps,
    oldest: items.length ? items[items.length - 1].date : null };
}

/** Lưu bộ nhớ đệm trong chrome.storage.local (gọn: mỗi lượt là 1 mảng). */
const chromeStore = {
  key: (id) => 'shop:' + id,
  async get(id) {
    const k = this.key(id);
    const r = await chrome.storage.local.get(k);
    const v = r[k];
    if (!v) return null;
    return { complete: !!v.c, capped: !!v.p, total: v.n || 0, gaps: v.g || [],
      items: v.i.map(a => ({ id: a[0], date: a[1], amount: a[2], name: a[3], text: a[4], userId: a[5] })) };
  },
  async set(id, { items, complete, capped, total, gaps }) {
    await chrome.storage.local.set({ [this.key(id)]: { c: complete, p: !!capped, n: total || 0, g: gaps || [], t: Date.now(),
      i: items.map(it => [it.id, it.date, it.amount, it.name, it.text, it.userId]) } });
  },
  async clear(id) { await chrome.storage.local.remove(this.key(id)); },
};

function groupBy(items, keyFn) {
  const m = new Map();
  for (const it of items) {
    const k = keyFn(it);
    const g = m.get(k) || { key: k, total: 0, count: 0, max: 0 };
    g.total += it.amount; g.count++; g.max = Math.max(g.max, it.amount);
    m.set(k, g);
  }
  return [...m.values()];
}

function summarize(items) {
  const total = items.reduce((s, it) => s + it.amount, 0);
  const byDay = groupBy(items, it => it.date.slice(0, 10)).sort((a, b) => (a.key < b.key ? 1 : -1));
  const byMonth = groupBy(items, it => it.date.slice(0, 7)).sort((a, b) => (a.key < b.key ? 1 : -1));
  const donors = groupBy(items, it => it.name).sort((a, b) => b.total - a.total);
  return { total, count: items.length, byDay, byMonth, donors };
}

if (typeof module !== 'undefined') module.exports = { parseSlug, getShop, fetchDonations, summarize, parseItem, RateLimitError };
