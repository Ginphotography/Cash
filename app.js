/* ============================================================
   自选行情 · app.js
   行情主源：腾讯财经（qt.gtimg.cn / smartbox / ifzq）
   备用源：东方财富（push2 / searchapi）
   ============================================================ */
(function () {
  'use strict';

  /* ---------------------------- 配置 ---------------------------- */
  const CFG = {
    refreshMs: 5000,
    maxItems: 30,
    trendEveryTicks: 12,
    trendMinGap: 55000,
    searchDelay: 220,
    timeout: 9000,
  };

  const LS_ITEMS = 'wb.watchlist.v2';
  const LS_PREFS = 'wb.watchlist.prefs.v2';

  const INDICES = [
    { key: 'SH:000001', code: '000001', name: '上证指数', market: 'SH', type: 'index' },
    { key: 'SZ:399001', code: '399001', name: '深证成指', market: 'SZ', type: 'index' },
    { key: 'SZ:399006', code: '399006', name: '创业板指', market: 'SZ', type: 'index' },
  ];

  const PRESETS = [
    { key: 'SH:600519', code: '600519', name: '贵州茅台', market: 'SH', type: 'stock' },
    { key: 'SZ:300750', code: '300750', name: '宁德时代', market: 'SZ', type: 'stock' },
    { key: 'HK:00700', code: '00700', name: '腾讯控股', market: 'HK', type: 'stock' },
    { key: 'US:AAPL', code: 'AAPL', name: '苹果', market: 'US', type: 'stock' },
  ];

  const DEFAULTS = [
    { key: 'SH:600519', code: '600519', name: '贵州茅台', market: 'SH', type: 'stock' },
    { key: 'SZ:300750', code: '300750', name: '宁德时代', market: 'SZ', type: 'stock' },
    { key: 'SH:601318', code: '601318', name: '中国平安', market: 'SH', type: 'stock' },
    { key: 'HK:00700', code: '00700', name: '腾讯控股', market: 'HK', type: 'stock' },
  ];

  const MKT_PREFIX = { SH: 'sh', SZ: 'sz', BJ: 'bj', HK: 'hk', US: 'us' };

  /* ---------------------------- 工具 ---------------------------- */
  const $ = (sel, root) => (root || document).querySelector(sel);

  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function num(v) {
    if (v === null || v === undefined || v === '' || v === '-') return null;
    const n = typeof v === 'number' ? v : parseFloat(v);
    return Number.isFinite(n) ? n : null;
  }

  function decodeU(s) {
    return String(s == null ? '' : s).replace(/\\u([0-9a-fA-F]{4})/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16)));
  }

  function loadScript(src, charset, timeout) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('timeout'));
      }, timeout || CFG.timeout);

      function cleanup() {
        clearTimeout(timer);
        if (s.parentNode) s.parentNode.removeChild(s);
      }

      s.onload = () => {
        if (done) return;
        done = true;
        cleanup();
        resolve();
      };
      s.onerror = () => {
        if (done) return;
        done = true;
        cleanup();
        reject(new Error('network'));
      };
      if (charset) s.charset = charset;
      s.async = true;
      s.src = src;
      document.head.appendChild(s);
    });
  }

  let jsonpSeq = 0;
  function jsonp(url, timeout, cbParam) {
    return new Promise((resolve, reject) => {
      const name = '__jp' + Date.now().toString(36) + (++jsonpSeq);
      const script = document.createElement('script');
      let settled = false;

      function cleanup() {
        try { delete window[name]; } catch (e) { window[name] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function finish(fn, val) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        fn(val);
      }
      const timer = setTimeout(() => finish(reject, new Error('timeout')), timeout || CFG.timeout);

      window[name] = (data) => finish(resolve, data);
      script.onerror = () => finish(reject, new Error('network'));
      script.async = true;
      script.src = url + (url.indexOf('?') >= 0 ? '&' : '?') + (cbParam || 'cb') + '=' + name;
      document.head.appendChild(script);
    });
  }

  /* ---------------------------- 格式化 ---------------------------- */
  function fmtPrice(v, dec) {
    if (v == null) return '—';
    const d = (Number.isFinite(dec) && dec >= 0 && dec <= 4) ? dec : 2;
    return v.toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function fmtSigned(v, dec) {
    if (v == null) return '—';
    const d = (Number.isFinite(dec) && dec >= 0 && dec <= 4) ? dec : 2;
    return (v > 0 ? '+' : '') + v.toFixed(d);
  }

  function fmtAmount(v) {
    if (v == null) return '—';
    const a = Math.abs(v);
    if (a >= 1e12) return (v / 1e12).toFixed(2) + '万亿';
    if (a >= 1e8) return (v / 1e8).toFixed(2) + '亿';
    if (a >= 1e4) return (v / 1e4).toFixed(2) + '万';
    return v.toFixed(0);
  }

  function fmtClock(sec) {
    if (!sec) return '';
    const d = new Date(sec * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function decimalsOf(str) {
    const s = String(str == null ? '' : str);
    const i = s.indexOf('.');
    if (i < 0) return 0;
    return Math.min(3, s.length - i - 1);
  }

  function keyOf(market, code) {
    return market + ':' + code;
  }

  const tagOf = (it) => (it.type === 'index' ? 'IDX' : (it.market || 'MKT'));

  /* ---------------------------- 状态 ---------------------------- */
  const state = {
    items: [],
    quotes: new Map(),
    trends: new Map(),
    prevPrice: new Map(),
    view: 'card',
    theme: 'light',
    live: true,
    polling: false,
    tick: 0,
    fails: 0,
    source: 'tx',
    trendBusy: false,
  };

  const refs = new Map();
  const els = {};
  let timer = null;
  let suggestItems = [];
  let activeIdx = -1;
  let searchSeq = 0;
  let searchTimer = null;
  let toastTimer = null;

  /* ---------------------------- 存储 ---------------------------- */
  function validItem(x) {
    return x && typeof x.key === 'string' && /^[A-Z]+:[A-Za-z0-9.\-]+$/.test(x.key) &&
      typeof x.code === 'string' && typeof x.name === 'string' &&
      ['SH', 'SZ', 'BJ', 'HK', 'US'].indexOf(x.market) >= 0;
  }

  function loadItems() {
    try {
      const raw = localStorage.getItem(LS_ITEMS);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return null;
      return parsed.filter(validItem).slice(0, CFG.maxItems);
    } catch (e) {
      return null;
    }
  }

  function saveItems() {
    try {
      localStorage.setItem(LS_ITEMS, JSON.stringify(state.items));
    } catch (e) { /* 忽略 */ }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(LS_PREFS);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(LS_PREFS, JSON.stringify({ theme: state.theme, view: state.view }));
    } catch (e) { /* 忽略 */ }
  }

  /* ---------------------------- 行情：腾讯 ---------------------------- */
  function txSymbol(it) {
    const p = MKT_PREFIX[it.market];
    return p ? p + it.code : '';
  }

  function parseTxTime(s) {
    if (!s) return null;
    let m = String(s).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() / 1000;
    m = String(s).match(/^(\d{4})[\/\-](\d{2})[\/\-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() / 1000;
    return null;
  }

  function parseTxQuote(arr, item) {
    if (!arr || arr.length < 35) return null;
    const price = num(arr[3]);
    const prev = num(arr[4]);
    if (price == null && prev == null) return null;

    const mkt = String(arr[0]);
    const isCn = mkt === '1' || mkt === '51' || mkt === '62';
    let amount = num(arr[37]);
    if (amount != null && isCn) amount *= 1e4;

    let chg = num(arr[31]);
    let pct = num(arr[32]);
    if (chg == null && price != null && prev != null) chg = price - prev;
    if (pct == null && chg != null && prev) pct = (chg / prev) * 100;

    return {
      key: item.key,
      code: item.code,
      name: item.name,
      dec: decimalsOf(arr[3]),
      price,
      prev,
      open: num(arr[5]),
      high: num(arr[33]),
      low: num(arr[34]),
      chg,
      pct,
      amount,
      vol: num(arr[6]),
      time: parseTxTime(arr[30]),
    };
  }

  async function fetchQuotesTx(items) {
    const plain = [];
    const dotted = [];
    items.forEach((it) => {
      const sym = txSymbol(it);
      if (!sym) return;
      if (sym.indexOf('.') >= 0) dotted.push({ it, sym });
      else plain.push({ it, sym });
    });

    const out = [];

    if (plain.length) {
      const syms = plain.map((x) => x.sym);
      syms.forEach((s) => { window['v_' + s] = undefined; });
      await loadScript('https://qt.gtimg.cn/q=' + syms.join(','), 'GBK', CFG.timeout);
      plain.forEach(({ it, sym }) => {
        const raw = window['v_' + sym];
        if (typeof raw === 'string' && raw.indexOf('~') > 0) {
          const q = parseTxQuote(raw.split('~'), it);
          if (q) out.push(q);
        }
        window['v_' + sym] = undefined;
      });
    }

    // 含点号的美股代码（如 BRK.B）腾讯会生成非法变量名，单独请求并容错
    await Promise.all(dotted.map(async ({ it, sym }) => {
      try {
        await loadScript('https://qt.gtimg.cn/q=' + sym, 'GBK', 6000);
      } catch (e) { /* 忽略该只 */ }
    }));

    return out;
  }

  /* ---------------------------- 行情：东方财富（备用） ---------------------------- */
  function emSecids(it) {
    if (it.market === 'SH') return ['1.' + it.code];
    if (it.market === 'SZ') return ['0.' + it.code];
    if (it.market === 'BJ') return ['0.' + it.code];
    if (it.market === 'HK') return ['116.' + it.code];
    if (it.market === 'US') return ['105.' + it.code, '106.' + it.code, '107.' + it.code];
    return [];
  }

  function emMarket(m, code) {
    const s = String(m);
    if (s === '1') return 'SH';
    if (s === '0') return /^[48]/.test(code) ? 'BJ' : 'SZ';
    if (s === '116' || s === '100') return 'HK';
    if (s === '105' || s === '106' || s === '107') return 'US';
    return null;
  }

  async function fetchQuotesEm(items) {
    const ids = [];
    items.forEach((it) => { ids.push.apply(ids, emSecids(it)); });
    if (!ids.length) return [];

    const fields = 'f1,f2,f3,f4,f5,f6,f12,f13,f14,f15,f16,f17,f18,f124';
    const url = 'https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=' +
      encodeURIComponent(ids.join(',')) + '&fields=' + fields;
    const res = await jsonp(url);
    const diff = res && res.data && res.data.diff;
    if (!Array.isArray(diff)) return [];

    const out = [];
    diff.forEach((d) => {
      const market = emMarket(d.f13, d.f12);
      if (!market) return;
      const key = keyOf(market, String(d.f12));
      const item = state.items.concat(INDICES).find((x) => x.key === key);
      const price = num(d.f2);
      const prev = num(d.f18);
      out.push({
        key,
        code: String(d.f12),
        name: item ? item.name : String(d.f14),
        dec: num(d.f1) == null ? 2 : num(d.f1),
        price,
        prev,
        open: num(d.f17),
        high: num(d.f15),
        low: num(d.f16),
        chg: num(d.f4),
        pct: num(d.f3),
        amount: num(d.f6),
        vol: num(d.f5),
        time: num(d.f124),
      });
    });
    return out;
  }

  /* ---------------------------- 行情调度 ---------------------------- */
  async function fetchQuotes(items) {
    const order = state.source === 'em' ? ['em', 'tx'] : ['tx', 'em'];
    let anyOk = false;
    let lastRows = [];

    for (let i = 0; i < order.length; i++) {
      const src = order[i];
      try {
        const rows = src === 'tx' ? await fetchQuotesTx(items) : await fetchQuotesEm(items);
        anyOk = true;
        if (rows.length) {
          if (state.source !== src) {
            state.source = src;
            if (els.srcNote) els.srcNote.textContent = src === 'tx' ? '腾讯财经' : '东方财富';
          }
          return rows;
        }
        lastRows = rows;
      } catch (e) { /* 换下一个源 */ }
    }

    if (anyOk) return lastRows;          // 请求成功但无该标的
    throw new Error('network');          // 全部数据源不可达
  }

  /* ---------------------------- 分时 ---------------------------- */
  async function fetchTrend(item) {
    const cached = state.trends.get(item.key);
    if (cached && Date.now() - cached.at < CFG.trendMinGap) return;

    let pts = [];
    let preClose = null;

    try {
      const sym = txSymbol(item);
      const res = await jsonp('https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=' +
        encodeURIComponent(sym), 8000, '_callback');
      const node = res && res.data && res.data[sym];
      const raw = node && node.data && node.data.data;
      if (Array.isArray(raw) && raw.length > 1) {
        raw.forEach((line) => {
          const parts = String(line).split(' ');
          const v = parseFloat(parts[1]);
          if (Number.isFinite(v)) pts.push(v);
        });
        if (node.qt && node.qt[sym]) preClose = num(node.qt[sym][4]);
      }
    } catch (e) { /* 尝试备用源 */ }

    if (pts.length < 2) {
      try {
        const ids = emSecids(item);
        for (let i = 0; i < ids.length && pts.length < 2; i++) {
          const res = await jsonp('https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=' +
            encodeURIComponent(ids[i]) + '&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f53,f56,f58&iscr=0&ndays=1', 8000);
          const d = res && res.data;
          if (d && Array.isArray(d.trends) && d.trends.length > 1) {
            d.trends.forEach((line) => {
              const v = parseFloat(String(line).split(',')[1]);
              if (Number.isFinite(v)) pts.push(v);
            });
            preClose = num(d.preClose);
          }
        }
      } catch (e) { /* 无分时数据 */ }
    }

    state.trends.set(item.key, { pts, preClose, at: Date.now() });
    paintSparkByKey(item.key);
  }

  async function refreshTrends(list, force) {
    if (state.trendBusy) return;
    state.trendBusy = true;
    try {
      for (let i = 0; i < list.length; i++) {
        if (force) state.trends.delete(list[i].key);
        await fetchTrend(list[i]);
        await sleep(160);
      }
    } finally {
      state.trendBusy = false;
    }
  }

  /* ---------------------------- 轮询 ---------------------------- */
  async function poll() {
    if (state.polling) return;
    const all = INDICES.concat(state.items);
    if (!all.length) return;

    state.polling = true;
    try {
      const rows = await fetchQuotes(all);
      let maxTime = 0;

      rows.forEach((q) => {
        state.quotes.set(q.key, q);
        if (q.time && q.time > maxTime) maxTime = q.time;
      });

      state.fails = 0;
      setConnState('ok');
      if (maxTime) {
        const sh = state.quotes.get('SH:000001');
        const stale = sh && sh.time ? (Date.now() / 1000 - sh.time) > 1200 : false;
        els.dataTime.textContent = '数据 ' + fmtClock(maxTime) + (stale ? ' · 已休市' : '');
      }

      paintAll();

      state.tick++;
      if (state.tick % CFG.trendEveryTicks === 0) {
        refreshTrends(state.items.slice(0, 14), true);
      }
    } catch (e) {
      state.fails++;
      setConnState('error');
    } finally {
      state.polling = false;
      scheduleNext();
    }
  }

  function scheduleNext() {
    clearTimeout(timer);
    if (!state.live || document.hidden) return;
    const backoff = state.fails ? Math.min(CFG.refreshMs * Math.pow(1.7, state.fails), 30000) : 0;
    timer = setTimeout(poll, CFG.refreshMs + backoff);
  }

  function setConnState(kind) {
    const pill = els.liveToggle;
    pill.classList.remove('is-error');
    if (!state.live) {
      pill.classList.remove('is-live');
      pill.classList.add('is-paused');
      els.liveLabel.textContent = '已暂停';
      return;
    }
    pill.classList.add('is-live');
    pill.classList.remove('is-paused');
    if (kind === 'error') {
      pill.classList.add('is-error');
      els.liveLabel.textContent = '重连中';
    } else {
      els.liveLabel.textContent = '实时 ' + (CFG.refreshMs / 1000) + 's';
    }
  }

  /* ---------------------------- 渲染 ---------------------------- */
  function cardHTML(it) {
    return '<article class="card" data-key="' + esc(it.key) + '" data-dir="flat">' +
      '<div class="card-top">' +
        '<span class="card-code" data-f="code">' + esc(it.code) + '</span>' +
        '<span class="tag" data-f="tag">' + tagOf(it) + '</span>' +
        '<button class="remove" type="button" data-act="remove" aria-label="移除 ' + esc(it.name) + '">' +
          '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">' +
            '<path d="M1.4 1.4l7.2 7.2M8.6 1.4L1.4 8.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
          '</svg>' +
        '</button>' +
      '</div>' +
      '<h3 class="card-name" data-f="name">' + esc(it.name) + '</h3>' +
      '<div class="price" data-f="price">—</div>' +
      '<div class="chg">' +
        '<span class="abs" data-f="chgAbs">—</span>' +
        '<span class="pct" data-f="chgPct">—</span>' +
      '</div>' +
      '<div class="spark" data-f="spark"></div>' +
      '<dl class="stats">' +
        '<div class="stat"><dt>今开</dt><dd data-f="open">—</dd></div>' +
        '<div class="stat"><dt>最高</dt><dd data-f="high">—</dd></div>' +
        '<div class="stat"><dt>最低</dt><dd data-f="low">—</dd></div>' +
        '<div class="stat"><dt>成交额</dt><dd data-f="amount">—</dd></div>' +
      '</dl>' +
    '</article>';
  }

  function rowHTML(it) {
    return '<div class="row" data-key="' + esc(it.key) + '" data-dir="flat">' +
      '<div class="row-id">' +
        '<span class="row-name" data-f="name">' + esc(it.name) + '</span>' +
        '<span class="row-code"><span data-f="code">' + esc(it.code) + '</span> · ' + tagOf(it) + '</span>' +
      '</div>' +
      '<div class="spark row-spark" data-f="spark"></div>' +
      '<div class="row-price" data-f="price">—</div>' +
      '<div class="row-chg" data-f="chg"><span data-f="chgPct">—</span></div>' +
      '<button class="remove" type="button" data-act="remove" aria-label="移除 ' + esc(it.name) + '">' +
        '<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">' +
          '<path d="M1.4 1.4l7.2 7.2M8.6 1.4L1.4 8.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>' +
        '</svg>' +
      '</button>' +
    '</div>';
  }

  function render() {
    const prev = new Set(refs.keys());
    const listEl = els.list;
    listEl.className = state.view === 'card' ? 'grid' : 'list';
    listEl.innerHTML = state.items
      .map((it) => (state.view === 'card' ? cardHTML(it) : rowHTML(it)))
      .join('');

    refs.clear();
    Array.prototype.forEach.call(listEl.children, (el) => {
      const key = el.getAttribute('data-key');
      refs.set(key, {
        el,
        price: $('[data-f="price"]', el),
        chgAbs: $('[data-f="chgAbs"]', el),
        chgPct: $('[data-f="chgPct"]', el),
        open: $('[data-f="open"]', el),
        high: $('[data-f="high"]', el),
        low: $('[data-f="low"]', el),
        amount: $('[data-f="amount"]', el),
        spark: $('[data-f="spark"]', el),
      });
      if (!prev.has(key)) el.classList.add('is-new');
    });

    els.empty.hidden = state.items.length > 0;
    els.count.textContent = state.items.length ? state.items.length + ' 只' : '';
    paintAll();
  }

  function renderIndices() {
    els.indexStrip.innerHTML = INDICES.map((it) =>
      '<div class="idx" data-key="' + it.key + '" data-dir="flat">' +
        '<span class="idx-name">' + esc(it.name) + '</span>' +
        '<div class="idx-line">' +
          '<span class="idx-price" data-f="price">—</span>' +
          '<span class="idx-chg" data-f="chgPct">—</span>' +
        '</div>' +
      '</div>'
    ).join('');
  }

  function paintAll() {
    state.items.forEach((it) => paintItem(it.key, true));
    INDICES.forEach((it) => paintItem(it.key, false));
  }

  function paintItem(key, withStats) {
    const q = state.quotes.get(key);
    if (!q) return;
    const nodes = document.querySelectorAll('[data-key="' + key + '"]');
    if (!nodes.length) return;

    const dir = q.pct == null ? 'flat' : q.pct > 0 ? 'up' : q.pct < 0 ? 'down' : 'flat';

    Array.prototype.forEach.call(nodes, (el) => {
      if (el.getAttribute('data-dir') !== dir) el.setAttribute('data-dir', dir);

      const set = (f, txt) => {
        const n = $('[data-f="' + f + '"]', el);
        if (n && n.textContent !== txt) n.textContent = txt;
      };

      set('price', fmtPrice(q.price, q.dec));
      set('chgAbs', fmtSigned(q.chg, q.dec));
      set('chgPct', fmtSigned(q.pct, 2) + '%');

      if (withStats) {
        set('open', fmtPrice(q.open, q.dec));
        set('high', fmtPrice(q.high, q.dec));
        set('low', fmtPrice(q.low, q.dec));
        set('amount', fmtAmount(q.amount));
      }
    });

    if (withStats) {
      const old = state.prevPrice.get(key);
      if (old != null && q.price != null && q.price !== old) {
        Array.prototype.forEach.call(nodes, (el) => flash(el, q.price > old ? 'up' : 'down'));
      }
      if (q.price != null) state.prevPrice.set(key, q.price);
    }
  }

  function flash(el, dir) {
    const cls = dir === 'up' ? 'flash-up' : 'flash-down';
    el.classList.remove('flash-up', 'flash-down');
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), 950);
  }

  function paintSparkByKey(key) {
    const t = state.trends.get(key);
    const nodes = document.querySelectorAll('[data-key="' + key + '"]');
    if (!nodes.length) return;
    Array.prototype.forEach.call(nodes, (el) => {
      const box = $('[data-f="spark"]', el);
      if (!box) return;
      box.innerHTML = (!t || !t.pts || t.pts.length < 2) ? '' : sparkSVG(t.pts, t.preClose);
    });
  }

  function sparkSVG(pts, preClose) {
    const W = 100, H = 30;
    const ref = preClose != null ? preClose : pts[0];
    let min = Math.min.apply(null, pts.concat([ref]));
    let max = Math.max.apply(null, pts.concat([ref]));
    if (!(max > min)) max = min + Math.max(Math.abs(min) * 0.001, 0.01);
    const pad = (max - min) * 0.16;
    min -= pad;
    max += pad;

    const n = pts.length;
    const X = (i) => (i / (n - 1)) * W;
    const Y = (v) => H - ((v - min) / (max - min)) * H;

    let d = '';
    for (let i = 0; i < n; i++) {
      d += (i === 0 ? 'M' : 'L') + X(i).toFixed(2) + ' ' + Y(pts[i]).toFixed(2);
    }
    const area = d + 'L' + W + ' ' + H + 'L0 ' + H + 'Z';
    const y0 = Math.max(0, Math.min(H, Y(ref)));

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<path d="' + area + '" fill="currentColor" opacity=".07"/>' +
      '<line x1="0" y1="' + y0.toFixed(2) + '" x2="' + W + '" y2="' + y0.toFixed(2) +
        '" stroke="currentColor" stroke-width=".5" stroke-dasharray="2 2" opacity=".35" vector-effect="non-scaling-stroke"/>' +
      '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round" ' +
        'stroke-linecap="round" vector-effect="non-scaling-stroke"/>' +
    '</svg>';
  }

  /* ---------------------------- 增删 ---------------------------- */
  function addItem(item) {
    if (!item || !item.key) return;
    if (state.items.some((x) => x.key === item.key)) {
      toast(item.name + ' 已在自选列表中');
      return;
    }
    if (state.items.length >= CFG.maxItems) {
      toast('最多添加 ' + CFG.maxItems + ' 只标的');
      return;
    }
    state.items.push(item);
    saveItems();
    render();
    poll();
    fetchTrend(item);
    toast('已添加 ' + item.name);
  }

  function removeItem(key) {
    const idx = state.items.findIndex((x) => x.key === key);
    if (idx < 0) return;
    const removed = state.items[idx];
    state.items.splice(idx, 1);
    saveItems();
    render();
    state.prevPrice.delete(key);

    toast('已移除 ' + removed.name, {
      label: '撤销',
      onClick: () => {
        state.items.splice(Math.min(idx, state.items.length), 0, removed);
        saveItems();
        render();
        poll();
        fetchTrend(removed);
      },
    });
  }

  /* ---------------------------- 搜索 ---------------------------- */
  const TX_TYPE = { 'GP-A': 'stock', 'GP': 'stock', 'ZS': 'index', 'ETF': 'stock' };

  function cleanUsCode(code) {
    return String(code).replace(/\.(oq|n|ps|nq|am|a|p)$/i, '').toUpperCase();
  }

  function fromTx(part) {
    const f = String(part).split('~');
    if (f.length < 5) return null;
    const mk = f[0];
    const map = { sh: 'SH', sz: 'SZ', bj: 'BJ', hk: 'HK', us: 'US' };
    const market = map[mk];
    if (!market) return null;
    const type = TX_TYPE[f[4]];
    if (!type) return null;
    const code = market === 'US' ? cleanUsCode(f[1]) : String(f[1]).trim();
    if (!code) return null;
    return {
      key: keyOf(market, code),
      code,
      name: decodeU(f[2]),
      market,
      type,
    };
  }

  async function searchTx(q) {
    window.v_hint = undefined;
    await loadScript('https://smartbox.gtimg.cn/s3/?q=' + encodeURIComponent(q) + '&t=all', null, 8000);
    const raw = window.v_hint;
    window.v_hint = undefined;
    if (!raw || raw === 'N') return [];
    return raw.split('^').map(fromTx).filter(Boolean).slice(0, 8);
  }

  const EM_CLASSIFY = { AStock: 'stock', HK: 'stock', UsStock: 'stock', Index: 'index' };

  function emMarketOf(secid, code) {
    const m = String(secid).split('.')[0];
    if (m === '1') return 'SH';
    if (m === '0') return /^[48]/.test(code || '') ? 'BJ' : 'SZ';
    if (m === '116' || m === '100') return 'HK';
    if (m === '105' || m === '106' || m === '107') return 'US';
    return null;
  }

  async function searchEm(q) {
    const url = 'https://searchapi.eastmoney.com/api/suggest/get?input=' + encodeURIComponent(q) +
      '&type=14&token=D43BF722C8E33BDC906FB84D85E326E8&count=10';
    const res = await jsonp(url, 8000);
    const data = (res && res.QuotationCodeTable && res.QuotationCodeTable.Data) || [];
    return data.filter((d) => EM_CLASSIFY[d.Classify]).slice(0, 8).map((d) => {
      const market = emMarketOf(d.QuoteID, d.Code);
      if (!market) return null;
      const code = market === 'US' ? String(d.Code).toUpperCase() : String(d.Code);
      return {
        key: keyOf(market, code),
        code,
        name: d.Name,
        market,
        type: EM_CLASSIFY[d.Classify],
      };
    }).filter(Boolean);
  }

  async function searchStocks(q) {
    const order = ['em', 'tx'];   // 东方财富搜索相关度更好，腾讯兜底
    for (let i = 0; i < order.length; i++) {
      try {
        const rows = order[i] === 'tx' ? await searchTx(q) : await searchEm(q);
        if (rows.length) return rows;
      } catch (e) { /* 换下一个源 */ }
    }
    return [];
  }

  function guessItem(raw) {
    let s = String(raw || '').trim().replace(/\s+/g, '').toUpperCase();
    if (!s) return null;

    let m = s.match(/^(SH|SZ|BJ)(\d{6})$/);
    if (m) return { market: m[1], code: m[2] };
    m = s.match(/^(\d{6})\.(SH|SZ|BJ)$/);
    if (m) return { market: m[2], code: m[1] };
    m = s.match(/^(\d{5})\.HK$/);
    if (m) return { market: 'HK', code: m[1] };

    if (/^\d{6}$/.test(s)) {
      if (/^[69]/.test(s)) return { market: 'SH', code: s };
      if (/^[48]/.test(s)) return { market: 'BJ', code: s };
      return { market: 'SZ', code: s };
    }
    if (/^\d{5}$/.test(s)) return { market: 'HK', code: s };
    if (/^[A-Z][A-Z.\-]{0,9}$/.test(s)) return { market: 'US', code: s };
    return null;
  }

  async function resolveAndAdd(raw) {
    const guess = guessItem(raw);
    if (!guess) {
      toast('未找到匹配的标的，试试完整代码');
      return;
    }

    const found = await searchStocks(raw.trim());
    const exact = found.find((x) => x.market === guess.market && x.code === guess.code);
    if (exact) {
      addItem(exact);
      return;
    }

    const item = {
      key: keyOf(guess.market, guess.code),
      code: guess.code,
      name: guess.code,
      market: guess.market,
      type: 'stock',
    };
    try {
      const rows = await fetchQuotes([item]);
      if (!rows.length) {
        toast('未找到该代码对应的标的');
        return;
      }
      if (found[0]) item.name = found[0].name;
      addItem(item);
    } catch (e) {
      toast('网络异常，请稍后重试');
    }
  }

  /* ---------------------------- 建议列表 ---------------------------- */
  function renderSuggest(rows) {
    if (!rows.length) {
      els.suggest.innerHTML = '<div class="si-empty">没有找到匹配的标的</div>';
      els.suggest.hidden = false;
      els.input.setAttribute('aria-expanded', 'true');
      suggestItems = [];
      activeIdx = -1;
      return;
    }
    suggestItems = rows;
    activeIdx = -1;
    els.suggest.innerHTML = rows.map((it, i) =>
      '<div class="suggest-item" role="option" data-i="' + i + '" aria-selected="false">' +
        '<span class="si-code">' + esc(it.code) + '</span>' +
        '<span class="si-name">' + esc(it.name) + '</span>' +
        '<span class="si-tag">' + tagOf(it) + '</span>' +
      '</div>'
    ).join('');
    els.suggest.hidden = false;
    els.input.setAttribute('aria-expanded', 'true');
  }

  function hideSuggest() {
    els.suggest.hidden = true;
    els.suggest.innerHTML = '';
    els.input.setAttribute('aria-expanded', 'false');
    suggestItems = [];
    activeIdx = -1;
  }

  function setActive(i) {
    const nodes = els.suggest.querySelectorAll('.suggest-item');
    if (!nodes.length) return;
    activeIdx = (i + nodes.length) % nodes.length;
    Array.prototype.forEach.call(nodes, (n, idx) => {
      const on = idx === activeIdx;
      n.classList.toggle('is-active', on);
      n.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && n.scrollIntoView) n.scrollIntoView({ block: 'nearest' });
    });
  }

  async function doSearch(q) {
    const seq = ++searchSeq;
    try {
      const rows = await searchStocks(q);
      if (seq !== searchSeq) return;
      renderSuggest(rows);
    } catch (e) {
      if (seq !== searchSeq) return;
      hideSuggest();
    }
  }

  function clearSearch() {
    els.input.value = '';
    hideSuggest();
  }

  /* ---------------------------- Toast ---------------------------- */
  function toast(msg, action) {
    const host = els.toastHost;
    host.innerHTML = '';
    const el = document.createElement('div');
    el.className = 'toast';

    const span = document.createElement('span');
    span.textContent = msg;
    el.appendChild(span);

    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label;
      btn.addEventListener('click', () => {
        action.onClick();
        dismiss();
      });
      el.appendChild(btn);
    }

    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));

    clearTimeout(toastTimer);
    toastTimer = setTimeout(dismiss, action ? 4600 : 2200);

    function dismiss() {
      clearTimeout(toastTimer);
      el.classList.remove('in');
      setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 280);
    }
  }

  /* ---------------------------- 事件 ---------------------------- */
  function bind() {
    els.input = $('#searchInput');
    els.suggest = $('#suggest');
    els.list = $('#list');
    els.empty = $('#empty');
    els.count = $('#count');
    els.chips = $('#chips');
    els.indexStrip = $('#indexStrip');
    els.liveToggle = $('#liveToggle');
    els.liveLabel = $('#liveLabel');
    els.dataTime = $('#dataTime');
    els.themeToggle = $('#themeToggle');
    els.toastHost = $('#toastHost');
    els.srcNote = $('#srcNote');

    els.input.addEventListener('input', () => {
      const q = els.input.value.trim();
      clearTimeout(searchTimer);
      if (!q) { hideSuggest(); return; }
      searchTimer = setTimeout(() => doSearch(q), CFG.searchDelay);
    });

    els.input.addEventListener('keydown', (e) => {
      const open = !els.suggest.hidden && suggestItems.length > 0;

      if (e.key === 'ArrowDown' && open) {
        e.preventDefault();
        setActive(activeIdx + 1);
      } else if (e.key === 'ArrowUp' && open) {
        e.preventDefault();
        setActive(activeIdx - 1);
      } else if (e.key === 'Escape') {
        hideSuggest();
        els.input.blur();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const q = els.input.value.trim();
        if (open) {
          addItem(suggestItems[activeIdx >= 0 ? activeIdx : 0]);
          clearSearch();
        } else if (q) {
          resolveAndAdd(q);
          clearSearch();
        }
      }
    });

    els.input.addEventListener('focus', () => {
      if (els.input.value.trim() && suggestItems.length) {
        els.suggest.hidden = false;
        els.input.setAttribute('aria-expanded', 'true');
      }
    });

    els.suggest.addEventListener('mousedown', (e) => {
      const node = e.target.closest('.suggest-item');
      if (!node) return;
      e.preventDefault();
      const i = Number(node.getAttribute('data-i'));
      if (suggestItems[i]) {
        addItem(suggestItems[i]);
        clearSearch();
      }
    });

    els.suggest.addEventListener('mousemove', (e) => {
      const node = e.target.closest('.suggest-item');
      if (!node) return;
      const i = Number(node.getAttribute('data-i'));
      if (i !== activeIdx) setActive(i);
    });

    document.addEventListener('mousedown', (e) => {
      if (!els.suggest.hidden && !e.target.closest('.search-wrap')) hideSuggest();
    });

    els.list.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act="remove"]');
      if (!btn) return;
      const host = btn.closest('[data-key]');
      if (host) removeItem(host.getAttribute('data-key'));
    });

    document.querySelectorAll('.view-switch button').forEach((b) => {
      b.addEventListener('click', () => {
        const v = b.getAttribute('data-view');
        if (v === state.view) return;
        state.view = v;
        document.querySelectorAll('.view-switch button').forEach((x) => {
          x.classList.toggle('is-active', x === b);
        });
        savePrefs();
        render();
        state.items.forEach((it) => paintSparkByKey(it.key));
      });
    });

    els.liveToggle.addEventListener('click', () => {
      state.live = !state.live;
      els.liveToggle.setAttribute('aria-pressed', state.live ? 'true' : 'false');
      if (state.live) {
        state.fails = 0;
        setConnState('ok');
        poll();
      } else {
        clearTimeout(timer);
        setConnState('paused');
      }
    });

    els.themeToggle.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
      savePrefs();
    });

    document.addEventListener('keydown', (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        els.input.focus();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        clearTimeout(timer);
      } else if (state.live) {
        poll();
      }
    });

    window.addEventListener('online', () => {
      if (state.live) poll();
    });
  }

  function renderChips() {
    els.chips.innerHTML = PRESETS.map((p, i) =>
      '<button class="chip" type="button" data-i="' + i + '">' +
        esc(p.name) + '<span class="chip-code">' + esc(p.code) + '</span>' +
      '</button>'
    ).join('');

    els.chips.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      const p = PRESETS[Number(b.getAttribute('data-i'))];
      if (p) addItem({ key: p.key, code: p.code, name: p.name, market: p.market, type: p.type });
    });
  }

  function applyTheme(t) {
    state.theme = t;
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? 'dark' : 'light dark');
  }

  /* ---------------------------- 启动 ---------------------------- */
  function init() {
    bind();
    renderChips();
    renderIndices();

    const prefs = loadPrefs();
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefs.theme || (prefersDark ? 'dark' : 'light'));

    state.view = prefs.view === 'list' ? 'list' : 'card';
    document.querySelectorAll('.view-switch button').forEach((x) => {
      x.classList.toggle('is-active', x.getAttribute('data-view') === state.view);
    });

    const stored = loadItems();
    state.items = stored === null ? DEFAULTS.slice() : stored;
    if (stored === null) saveItems();

    setConnState('ok');
    render();
    poll();
    refreshTrends(state.items.slice(0, 14), false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
