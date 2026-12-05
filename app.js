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
    trendEveryTicks: 60,
    trendMinGap: 55000,
    searchDelay: 220,
    timeout: 9000,
  };

  const LS_ITEMS = 'wb.watchlist.v3';
  const LS_PREFS = 'wb.watchlist.prefs.v3';

  const INDICES = [
    { key: 'SH:000001', code: '000001', name: '上证指数', market: 'SH', type: 'index' },
    { key: 'SZ:399001', code: '399001', name: '深证成指', market: 'SZ', type: 'index' },
    { key: 'SZ:399006', code: '399006', name: '创业板指', market: 'SZ', type: 'index' },
  ];

  const PRESETS = [
    { key: 'SH:600519', code: '600519', name: '贵州茅台', market: 'SH', type: 'stock' },
    { key: 'SZ:300750', code: '300750', name: '宁德时代', market: 'SZ', type: 'stock' },
    { key: 'SZ:002594', code: '002594', name: '比亚迪', market: 'SZ', type: 'stock' },
    { key: 'SH:688256', code: '688256', name: '寒武纪', market: 'SH', type: 'stock' },
    { key: 'HK:00700', code: '00700', name: '腾讯控股', market: 'HK', type: 'stock' },
    { key: 'HK:01810', code: '01810', name: '小米集团-W', market: 'HK', type: 'stock' },
    { key: 'US:NVDA', code: 'NVDA', name: '英伟达', market: 'US', type: 'stock' },
    { key: 'US:AAPL', code: 'AAPL', name: '苹果', market: 'US', type: 'stock' },
  ];

  // 默认自选：A 股 / 港股 / 美股里关注度最高的一批
  const DEFAULTS = [
    { key: 'SH:600519', code: '600519', name: '贵州茅台', market: 'SH', type: 'stock' },
    { key: 'SZ:300750', code: '300750', name: '宁德时代', market: 'SZ', type: 'stock' },
    { key: 'SZ:002594', code: '002594', name: '比亚迪', market: 'SZ', type: 'stock' },
    { key: 'SH:688256', code: '688256', name: '寒武纪', market: 'SH', type: 'stock' },
    { key: 'SZ:300059', code: '300059', name: '东方财富', market: 'SZ', type: 'stock' },
    { key: 'SH:688981', code: '688981', name: '中芯国际', market: 'SH', type: 'stock' },
    { key: 'SH:600036', code: '600036', name: '招商银行', market: 'SH', type: 'stock' },
    { key: 'SH:601318', code: '601318', name: '中国平安', market: 'SH', type: 'stock' },
    { key: 'SZ:000858', code: '000858', name: '五粮液', market: 'SZ', type: 'stock' },
    { key: 'SH:601899', code: '601899', name: '紫金矿业', market: 'SH', type: 'stock' },
    { key: 'HK:00700', code: '00700', name: '腾讯控股', market: 'HK', type: 'stock' },
    { key: 'HK:01810', code: '01810', name: '小米集团-W', market: 'HK', type: 'stock' },
    { key: 'HK:09988', code: '09988', name: '阿里巴巴-W', market: 'HK', type: 'stock' },
    { key: 'US:NVDA', code: 'NVDA', name: '英伟达', market: 'US', type: 'stock' },
    { key: 'US:AAPL', code: 'AAPL', name: '苹果', market: 'US', type: 'stock' },
    { key: 'US:TSLA', code: 'TSLA', name: '特斯拉', market: 'US', type: 'stock' },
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
    sheetKey: null,
    cross: { active: false, x: 0 },
  };

  let chartGeom = null;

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

    const volRaw = num(arr[6]);
    // 46 之后是 A 股专有字段：港美股这些位置是英文名 / 52 周高低，不能照搬
    let avg = isCn ? num(arr[51]) : null;
    if (avg == null && amount != null && volRaw && volRaw > 0) {
      avg = amount / (isCn ? volRaw * 100 : volRaw);
    }

    // 五档盘口：9~18 买一~买五，19~28 卖一~卖五
    const bids = [];
    const asks = [];
    for (let i = 0; i < 5; i++) {
      const bp = num(arr[9 + i * 2]);
      const bv = num(arr[10 + i * 2]);
      if (bp != null && bp > 0) bids.push({ p: bp, v: bv || 0 });
      const ap = num(arr[19 + i * 2]);
      const av = num(arr[20 + i * 2]);
      if (ap != null && ap > 0) asks.push({ p: ap, v: av || 0 });
    }

    const rawName = String(arr[1] || '').replace(/\s+/g, '');
    const name = (item.name && item.name !== item.code) ? item.name : (rawName || item.code);

    return {
      key: item.key,
      code: item.code,
      name,
      market: item.market,
      isCn,
      dec: decimalsOf(arr[3]),
      price,
      prev,
      open: num(arr[5]),
      high: num(arr[33]),
      low: num(arr[34]),
      chg,
      pct,
      amount,
      vol: volRaw,
      time: parseTxTime(arr[30]),
      turnover: num(arr[38]),
      pe: num(arr[39]),
      amplitude: num(arr[43]),
      fmcap: num(arr[44]),
      mcap: num(arr[45]),
      pb: isCn ? num(arr[46]) : null,
      limitUp: isCn ? num(arr[47]) : null,
      limitDown: isCn ? num(arr[48]) : null,
      avg,
      bids,
      asks,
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
  async function fetchTrend(item, force) {
    const cached = state.trends.get(item.key);
    if (!force && cached && Date.now() - cached.at < CFG.trendMinGap) return;

    let pts = [];
    let preClose = null;

    // 美股：腾讯分时接口只返回一个收盘点，改用新浪美股 1 分钟 K 线
    if (item.market === 'US') {
      try {
        const name = '__us' + Date.now().toString(36) + (++jsonpSeq);
        const url = 'https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var%20' + name +
          '=/US_MinKService.getMinK?symbol=' + encodeURIComponent(item.code) + '&type=1';
        await loadScript(url, null, 9000);
        const arr = window[name];
        try { delete window[name]; } catch (e) { window[name] = undefined; }

        if (Array.isArray(arr) && arr.length > 1) {
          // 接口返回最近三个交易日，只取最后一个交易日的 390 根 1 分钟 K
          const lastDate = String(arr[arr.length - 1].d || '').slice(0, 10);
          const acc = [];
          arr.forEach((bar) => {
            if (String(bar.d || '').slice(0, 10) !== lastDate) return;
            const p = num(bar.c);
            const t = String(bar.d).slice(11, 16).replace(':', '');
            if (p == null || t < '0930' || t > '1600') return;
            acc.push({ t, p, v: num(bar.v) || 0 });   // 新浪的 v 已是每分钟增量
          });
          if (acc.length > 1) {
            pts = acc;
            const q = state.quotes.get(item.key);
            preClose = q && q.prev != null ? q.prev : null;
          }
        }
      } catch (e) { /* 新浪不可用则继续尝试腾讯 / 东财 */ }
    }

    const sym = txSymbol(item);
    const endT = (item.market === 'HK' || item.market === 'US') ? '1600' : '1500';
    const hosts = [
      'https://proxy.finance.qq.com/ifzqgtimg/appstock/app/minute/query?code=',
      'https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=',
    ];

    for (let h = 0; h < hosts.length && pts.length < 2; h++) {
      try {
        const res = await jsonp(hosts[h] + encodeURIComponent(sym), 8000, '_callback');
        const node = res && res.data && res.data[sym];
        const raw = node && node.data && node.data.data;
        if (Array.isArray(raw) && raw.length > 1) {
          const acc = [];
          let prevCum = 0;
          raw.forEach((line) => {
            const parts = String(line).split(' ');
            const p = parseFloat(parts[1]);
            const cum = parseFloat(parts[2]) || 0;
            const v = Math.max(0, cum - prevCum);   // 接口给的是累计量，这里转成每分钟增量
            prevCum = cum;
            // 只保留连续交易时段，剔除盘后与收盘后的冗余记录
            if (!Number.isFinite(p) || parts[0] < '0930' || parts[0] > endT) return;
            acc.push({ t: parts[0], p, v });
          });
          if (acc.length > 1) {
            pts = acc;
            if (node.qt && node.qt[sym]) preClose = num(node.qt[sym][4]);
          }
        }
      } catch (e) { /* 换下一个域名 */ }
    }

    if (pts.length < 2) {
      try {
        const ids = emSecids(item);
        for (let i = 0; i < ids.length && pts.length < 2; i++) {
          const res = await jsonp('https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=' +
            encodeURIComponent(ids[i]) + '&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f53,f56,f58&iscr=0&ndays=1', 8000);
          const d = res && res.data;
          if (d && Array.isArray(d.trends) && d.trends.length > 1) {
            d.trends.forEach((line) => {
              const f = String(line).split(',');
              const p = parseFloat(f[1]);
              if (Number.isFinite(p)) {
                pts.push({ t: String(f[0]).slice(11).replace(':', ''), p, v: parseFloat(f[2]) || 0 });
              }
            });
            preClose = num(d.preClose);
          }
        }
      } catch (e) { /* 无分时数据 */ }
    }

    state.trends.set(item.key, { pts, preClose, at: Date.now() });
    paintSparkByKey(item.key);
    if (state.sheetKey === item.key) renderSheetChart();
  }

  async function refreshTrends(list, force) {
    if (state.trendBusy) return;
    state.trendBusy = true;
    const queue = list.slice();
    try {
      // 3 路并发，避免十几只股票串行等待过久
      const workers = [0, 1].map(async () => {
        while (queue.length) {
          const it = queue.shift();
          if (!it) break;
          if (force) state.trends.delete(it.key);
          await fetchTrend(it, force);
          await sleep(200);
        }
      });
      await Promise.all(workers);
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
      if (state.sheetKey) {
        const cur = findItem(state.sheetKey);
        const c = cur && state.trends.get(cur.key);
        if (cur && (!c || Date.now() - c.at > 12000)) fetchTrend(cur, true);
      }
      if (state.tick % CFG.trendEveryTicks === 0) {
        refreshTrends(state.items.slice(0, 20), true);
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
    if (state.sheetKey) renderSheet();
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
    const vals = pts.map((o) => (typeof o === 'number' ? o : o.p));
    const ref = preClose != null ? preClose : vals[0];
    let min = Math.min.apply(null, vals.concat([ref]));
    let max = Math.max.apply(null, vals.concat([ref]));
    if (!(max > min)) max = min + Math.max(Math.abs(min) * 0.001, 0.01);
    const pad = (max - min) * 0.16;
    min -= pad;
    max += pad;

    const n = vals.length;
    const X = (i) => (i / (n - 1)) * W;
    const Y = (v) => H - ((v - min) / (max - min)) * H;

    let d = '';
    for (let i = 0; i < n; i++) {
      d += (i === 0 ? 'M' : 'L') + X(i).toFixed(2) + ' ' + Y(vals[i]).toFixed(2);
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

  /* ---------------------------- 详情面板 ---------------------------- */
  function findItem(key) {
    return state.items.find((x) => x.key === key) || INDICES.find((x) => x.key === key) || null;
  }

  function fmtVolHand(v, isCn) {
    if (v == null) return '—';
    const unit = isCn ? '手' : '股';
    if (v >= 1e8) return (v / 1e8).toFixed(2) + '亿' + unit;
    if (v >= 1e4) return (v / 1e4).toFixed(2) + '万' + unit;
    return v.toFixed(0) + unit;
  }

  function fmtCap(yi) {
    if (yi == null) return '—';
    if (yi >= 1e4) return (yi / 1e4).toFixed(2) + '万亿';
    return yi.toFixed(2) + '亿';
  }

  function fmtPct(v) {
    return v == null ? '—' : v.toFixed(2) + '%';
  }

  function openSheet(key) {
    const item = findItem(key);
    if (!item) return;
    state.sheetKey = key;
    els.sheet.hidden = false;
    document.body.classList.add('sheet-open');
    renderSheet();
    requestAnimationFrame(() => els.sheet.classList.add('is-open'));
    if (els.sheetClose) els.sheetClose.focus({ preventScroll: true });
    fetchTrend(item, true);
  }

  function closeSheet() {
    if (!state.sheetKey) return;
    state.sheetKey = null;
    hideCross();
    chartGeom = null;
    els.sheet.classList.remove('is-open');
    document.body.classList.remove('sheet-open');
    setTimeout(() => {
      if (!state.sheetKey) els.sheet.hidden = true;
    }, 300);
  }

  function bookHTML(q) {
    if (!q.asks.length && !q.bids.length) return '';
    let max = 1;
    q.asks.concat(q.bids).forEach((x) => { if (x.v > max) max = x.v; });

    const row = (label, p, v) => {
      const dir = q.prev == null ? 'flat' : p > q.prev ? 'up' : p < q.prev ? 'down' : 'flat';
      const w = Math.max(2, Math.min(100, (v / max) * 100));
      return '<div class="book-row ' + dir + '">' +
        '<span class="book-bar" style="width:' + w.toFixed(1) + '%"></span>' +
        '<span class="book-label">' + label + '</span>' +
        '<span class="book-price">' + fmtPrice(p, q.dec) + '</span>' +
        '<span class="book-vol">' + (v ? fmtVolHand(v, q.isCn) : '—') + '</span>' +
      '</div>';
    };

    const asks = q.asks.map((x, i) => row('卖' + (i + 1), x.p, x.v)).reverse().join('');
    const bids = q.bids.map((x, i) => row('买' + (i + 1), x.p, x.v)).join('');
    return asks + '<div class="book-split"></div>' + bids;
  }

  function renderSheet() {
    const key = state.sheetKey;
    if (!key || !els.sheet || els.sheet.hidden) return;
    const item = findItem(key);
    if (!item) return;
    const q = state.quotes.get(key);

    els.sheetName.textContent = (q && q.name) || item.name;
    els.sheetCode.textContent = item.code + ' · ' + tagOf(item);

    if (!q) {
      els.sheetPrice.textContent = '—';
      els.sheetChg.textContent = '';
      els.sheetTime.textContent = '';
      els.sheetKv.innerHTML = '<div class="kv-empty">暂无数据</div>';
      els.sheetBookSec.hidden = true;
      return;
    }

    els.sheetPrice.textContent = fmtPrice(q.price, q.dec);
    const dir = q.pct == null ? 'flat' : q.pct > 0 ? 'up' : q.pct < 0 ? 'down' : 'flat';
    els.sheetQuote.setAttribute('data-dir', dir);
    els.sheetChg.innerHTML =
      '<span>' + fmtSigned(q.chg, q.dec) + '</span>' +
      '<span>' + fmtSigned(q.pct, 2) + '%</span>';
    els.sheetTime.textContent = q.time ? '数据 ' + fmtClock(q.time) : '';

    const kv = [
      ['今开', fmtPrice(q.open, q.dec)],
      ['昨收', fmtPrice(q.prev, q.dec)],
      ['最高', fmtPrice(q.high, q.dec)],
      ['最低', fmtPrice(q.low, q.dec)],
      ['成交量', fmtVolHand(q.vol, q.isCn)],
      ['成交额', fmtAmount(q.amount)],
      ['换手率', q.turnover ? fmtPct(q.turnover) : '—'],
      ['振幅', q.amplitude ? fmtPct(q.amplitude) : '—'],
      ['市盈率', q.pe ? q.pe.toFixed(2) : '—'],
      ['市净率', q.pb ? q.pb.toFixed(2) : '—'],
      ['总市值', fmtCap(q.mcap)],
      ['流通市值', fmtCap(q.fmcap)],
      ['均价', fmtPrice(q.avg, q.dec)],
      ['涨停', q.limitUp && q.limitUp > 0 ? fmtPrice(q.limitUp, q.dec) : '—'],
      ['跌停', q.limitDown && q.limitDown > 0 ? fmtPrice(q.limitDown, q.dec) : '—'],
    ];
    els.sheetKv.innerHTML = kv.map(([k, v]) =>
      '<div><dt>' + k + '</dt><dd>' + v + '</dd></div>'
    ).join('');

    const book = bookHTML(q);
    els.sheetBookSec.hidden = !book;
    els.sheetBook.innerHTML = book;
    els.sheetBody.classList.toggle('no-book', !book);

    const removable = state.items.some((x) => x.key === key);
    els.sheetRemove.hidden = !removable;

    renderSheetChart();
  }

  function renderSheetChart() {
    const box = els.sheetChart;
    if (!box || !state.sheetKey) return;
    const key = state.sheetKey;
    const t = state.trends.get(key);
    const q = state.quotes.get(key);
    const pts = (t && t.pts) || [];

    if (pts.length < 2) {
      // 美股等暂无分时数据的市场，直接收起图表区域
      box.hidden = true;
      els.chartLayer.innerHTML = '';
      hideCross();
      chartGeom = null;
      return;
    }
    box.hidden = false;

    const prev = (t.preClose != null ? t.preClose : (q && q.prev)) || pts[0].p;
    const rect = box.getBoundingClientRect();
    const W = Math.max(260, Math.round(rect.width));
    const H = Math.max(140, Math.round(rect.height) || 232);

    const padL = 56, padR = 8, padT = 14, padB = 20;
    const plotL = padL, plotR = W - padR;
    const volH = Math.min(46, (H - padT - padB) * 0.22);
    const volBottom = H - padB;
    const volTop = volBottom - volH;
    const priceBottom = volTop - 10;
    const priceTop = padT;

    let dev = 0;
    pts.forEach((o) => { const d = Math.abs(o.p - prev); if (d > dev) dev = d; });
    if (!dev) dev = Math.max(prev * 0.0015, 0.01);
    const span = dev * 1.12;
    const yMax = prev + span;
    const yMin = prev - span;
    const Y = (v) => priceBottom - ((v - yMin) / (yMax - yMin)) * (priceBottom - priceTop);
    const X = (i) => plotL + (i / (pts.length - 1)) * (plotR - plotL);

    const dec = q && q.dec != null ? q.dec : 2;
    const ticks = [yMax, prev + span / 2, prev, prev - span / 2, yMin];
    let grid = '';
    let yLabels = '';
    ticks.forEach((v, i) => {
      const y = Y(v);
      const mid = i === 2;
      grid += '<line x1="' + plotL + '" y1="' + y.toFixed(1) + '" x2="' + plotR + '" y2="' + y.toFixed(1) +
        '" stroke="' + (mid ? 'var(--line-2)' : 'var(--line)') + '" stroke-width="' + (mid ? 1 : 0.6) +
        '" stroke-dasharray="' + (mid ? '3 3' : '2 4') + '"' + (mid ? '' : ' opacity=".7"') + '/>';
      yLabels += '<text x="' + (plotL - 8) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" class="ax' +
        (mid ? ' ax-mid' : '') + '">' + v.toFixed(dec) + '</text>';
    });

    let d = '';
    for (let i = 0; i < pts.length; i++) {
      d += (i === 0 ? 'M' : 'L') + X(i).toFixed(2) + ' ' + Y(pts[i].p).toFixed(2);
    }
    const area = d + 'L' + plotR.toFixed(1) + ' ' + priceBottom + 'L' + plotL + ' ' + priceBottom + 'Z';

    let vMax = 1;
    pts.forEach((o) => { if (o.v > vMax) vMax = o.v; });
    const bw = (plotR - plotL) / pts.length;
    let bars = '';
    for (let i = 0; i < pts.length; i++) {
      const h = Math.max(0.5, (pts[i].v / vMax) * volH);
      bars += '<rect x="' + (plotL + i * bw).toFixed(1) + '" y="' + (volBottom - h).toFixed(1) +
        '" width="' + Math.max(0.6, bw - 0.5).toFixed(1) + '" height="' + h.toFixed(1) +
        '" fill="currentColor" opacity=".28"/>';
    }

    const idxs = [0, Math.floor((pts.length - 1) / 2), pts.length - 1];
    const fmtT = (s) => (s && String(s).length >= 4 ? String(s).slice(0, 2) + ':' + String(s).slice(2, 4) : '');
    let tLabels = '';
    idxs.forEach((i, k) => {
      const anchor = k === 0 ? 'start' : k === idxs.length - 1 ? 'end' : 'middle';
      tLabels += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="' + anchor + '" class="ax">' +
        fmtT(pts[i].t) + '</text>';
    });

    const color = dirColor(q);
    els.chartLayer.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" style="color:' + color + '">' +
        grid + yLabels +
        '<path d="' + area + '" fill="' + color + '" opacity=".055"/>' +
        '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/>' +
        bars + tLabels +
      '</svg>';

    chartGeom = {
      W, H, plotL, plotR, priceTop, priceBottom, volTop, volBottom,
      pts, prev, dec, color,
      isCn: q ? q.isCn : true,
      X, Y,
    };

    // 数据刷新后若仍停留在图上，按原位置重新定位
    if (state.cross.active) updateCross(state.cross.x);
  }

  /* ---------------------------- 十字光标 ---------------------------- */
  function fmtPtTime(t) {
    const s = String(t || '');
    return s.length >= 4 ? s.slice(0, 2) + ':' + s.slice(2, 4) : '';
  }

  function hideCross() {
    state.cross.active = false;
    if (els.chartCross) {
      els.chartCross.classList.remove('on');
      els.chartCross.hidden = true;
    }
  }

  let crossRaf = 0;
  let crossPending = null;

  function scheduleCross(clientX) {
    crossPending = clientX;
    if (crossRaf) return;
    crossRaf = requestAnimationFrame(() => {
      crossRaf = 0;
      if (crossPending != null) updateCross(crossPending);
    });
  }

  function updateCross(clientX) {
    const g = chartGeom;
    const box = els.sheetChart;
    if (!g || !box || box.hidden) return;

    const rect = box.getBoundingClientRect();
    const x = clientX - rect.left;
    if (x < g.plotL - 10 || x > g.plotR + 10) { hideCross(); return; }

    const ratio = (x - g.plotL) / (g.plotR - g.plotL);
    let i = Math.round(ratio * (g.pts.length - 1));
    i = Math.max(0, Math.min(g.pts.length - 1, i));

    const pt = g.pts[i];
    const px = g.X(i);
    const py = g.Y(pt.p);

    state.cross.active = true;
    state.cross.x = clientX;

    els.chartCross.hidden = false;
    els.chartCross.classList.add('on');

    // 十字线
    els.crossSvg.setAttribute('viewBox', '0 0 ' + g.W + ' ' + g.H);
    els.crossSvg.innerHTML =
      '<line x1="' + px.toFixed(1) + '" y1="' + g.priceTop + '" x2="' + px.toFixed(1) + '" y2="' + g.volBottom +
        '" stroke="var(--ink-3)" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>' +
      '<line x1="' + g.plotL + '" y1="' + py.toFixed(1) + '" x2="' + g.plotR + '" y2="' + py.toFixed(1) +
        '" stroke="var(--ink-3)" stroke-width="1" stroke-dasharray="3 3" opacity=".7"/>' +
      '<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="2.8" fill="' + g.color +
        '" stroke="var(--surface)" stroke-width="1.4"/>';

    // 左侧价格轴标签
    els.crossAxis.textContent = pt.p.toFixed(g.dec);
    const axisH = els.crossAxis.offsetHeight || 16;
    let ay = py - axisH / 2;
    ay = Math.max(0, Math.min(g.H - axisH, ay));
    els.crossAxis.style.transform = 'translateY(' + ay.toFixed(1) + 'px)';

    // 浮层
    const chg = pt.p - g.prev;
    const pct = g.prev ? (chg / g.prev) * 100 : 0;
    const dir = chg > 0 ? 'up' : chg < 0 ? 'down' : 'flat';

    els.crossTip.setAttribute('data-dir', dir);
    els.crossTip.querySelector('[data-t="time"]').textContent = fmtPtTime(pt.t);
    els.crossTip.querySelector('[data-t="price"]').textContent = pt.p.toFixed(g.dec);
    els.crossTip.querySelector('[data-t="chg"]').textContent =
      (chg > 0 ? '+' : '') + chg.toFixed(g.dec) + '  ' + (pct > 0 ? '+' : '') + pct.toFixed(2) + '%';
    els.crossTip.querySelector('[data-t="vol"]').textContent = '成交 ' + fmtVolHand(pt.v, g.isCn);

    const tw = els.crossTip.offsetWidth;
    const th = els.crossTip.offsetHeight;
    let tx = px + 16;
    if (tx + tw > g.W - 6) tx = px - 16 - tw;
    tx = Math.max(4, tx);
    let ty = py - th / 2;
    ty = Math.max(2, Math.min(g.H - th - 2, ty));
    els.crossTip.style.transform = 'translate(' + tx.toFixed(1) + 'px, ' + ty.toFixed(1) + 'px)';
  }

  function dirColor(q) {
    if (!q || q.pct == null) return 'var(--ink-3)';
    return q.pct > 0 ? 'var(--up)' : q.pct < 0 ? 'var(--down)' : 'var(--ink-3)';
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
    els.sheet = $('#sheet');
    els.sheetPanel = $('.sheet-panel');
    els.sheetName = $('#sheetName');
    els.sheetCode = $('#sheetCode');
    els.sheetPrice = $('#sheetPrice');
    els.sheetChg = $('#sheetChg');
    els.sheetTime = $('#sheetTime');
    els.sheetChart = $('#sheetChart');
    els.sheetKv = $('#sheetKv');
    els.sheetBook = $('#sheetBook');
    els.sheetBookSec = $('#sheetBookSec');
    els.sheetRemove = $('#sheetRemove');
    els.sheetClose = $('#sheetClose');
    els.sheetQuote = $('#sheetQuote');
    els.sheetBody = $('.sheet-body');
    els.chartLayer = $('#chartLayer');
    els.chartCross = $('#chartCross');
    els.crossSvg = $('#crossSvg');
    els.crossAxis = $('#crossAxis');
    els.crossTip = $('#crossTip');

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
      if (btn) {
        e.stopPropagation();
        const host = btn.closest('[data-key]');
        if (host) removeItem(host.getAttribute('data-key'));
        return;
      }
      const host = e.target.closest('[data-key]');
      if (host) openSheet(host.getAttribute('data-key'));
    });

    // 指数条也可点开
    els.indexStrip.addEventListener('click', (e) => {
      const host = e.target.closest('[data-key]');
      if (host) openSheet(host.getAttribute('data-key'));
    });

    // 关闭详情
    els.sheet.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) closeSheet();
    });

    els.sheetRemove.addEventListener('click', () => {
      const key = state.sheetKey;
      closeSheet();
      setTimeout(() => { if (key) removeItem(key); }, 180);
    });

    // 图表十字光标
    els.sheetChart.addEventListener('mousemove', (e) => scheduleCross(e.clientX));
    els.sheetChart.addEventListener('mouseleave', hideCross);
    els.sheetChart.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches[0]) scheduleCross(e.touches[0].clientX);
    }, { passive: true });
    els.sheetChart.addEventListener('touchmove', (e) => {
      if (e.touches && e.touches[0]) scheduleCross(e.touches[0].clientX);
    }, { passive: true });
    els.sheetChart.addEventListener('touchend', hideCross);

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
      if (e.key === 'Escape' && state.sheetKey) {
        closeSheet();
        return;
      }
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && !state.sheetKey) {
        e.preventDefault();
        els.input.focus();
      }
    });

    // 窗口尺寸变化时重绘分时图
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (state.sheetKey) renderSheetChart();
      }, 160);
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
    refreshTrends(state.items.slice(0, 20), false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
