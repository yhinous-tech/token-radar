// Token Radar's dashboard. It reads window.RADAR, written beside dashboard/ by main.ts, and renders
// the ranked board, a filterable table, and a detail panel that shows the model's arithmetic and
// the protocol's farm plan. No network: every byte it shows is in data.js.
//
// The page can open on a chosen state, which is how the screenshots are taken:
//   index.html#detail=<slug>&category=<name>&q=<text>&sort=<key>&only=1
(function () {
  'use strict';

  var D = window.RADAR;
  if (!D) { document.getElementById('sub').textContent = 'No data.js beside the page.'; return; }

  var M = D.model;
  var rows = D.rows;
  var state = { q: '', category: 'all', sort: 'implied', only: false, detail: null };
  var selected = null;

  // ---------- formatting ----------
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function exact(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function age(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }
  function mult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(3) + 'x'; }

  // ---------- the model, in the page ----------
  // The same three multipliers the model states, recomputed from the row's own figures, so the page
  // and board.json are visibly one arithmetic: implied = base x growth x maturity.
  function recompute(row) {
    var growth = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    growth = Math.min(M.growth_cap, Math.max(M.growth_floor, growth));
    var growthMult = 1 + (growth / 100) * M.growth_weight;
    var days = row.age_days === null || row.age_days === undefined ? M.unknown_age_days : row.age_days;
    var maturity = M.maturity_floor + (Math.min(Math.max(days, 0), M.maturity_days) / M.maturity_days) * M.maturity_range;
    var base = row.tvl_usd * row.peer_multiple;
    return { base: base, growth: growth, growthMult: growthMult, maturity: maturity, implied: Math.max(1, Math.min(M.implied_cap, Math.round(base * growthMult * maturity))) };
  }

  // ---------- dom ----------
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  // ---------- header ----------
  document.getElementById('ver').textContent = D.model_version;
  document.getElementById('sub').textContent =
    'Snapshot as of ' + D.as_of + ' · floor ' + usd(D.floor_usd) + ' TVL · ' + D.board_size +
    ' ranked protocols (' + D.watchlist_size + ' on the watchlist, ' + D.early_size + ' early finds below the floor) · ' +
    D.live_size + ' live-token protocols set aside · source: ' + D.source;

  // ---------- kpis ----------
  (function () {
    var box = document.getElementById('kpis');
    var top = rows[0];
    var median = function (list) {
      if (!list.length) return 0;
      var s = list.slice().sort(function (a, b) { return a - b; });
      var m = s.length >> 1;
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    };
    var implied = rows.map(function (r) { return r.implied_value_usd; });
    var cards = [
      ['Ranked protocols', String(D.board_size), 'pre-token'],
      ['Watchlist covered', String(D.watchlist_size), 'of ' + D.watchlist_size],
      ['Largest implied value', usd(top ? top.implied_value_usd : 0), top ? top.name : ''],
      ['Median implied value', usd(median(implied)), 'across the board'],
      ['Median peer multiple', M ? mult(D.overall_multiple) : 'n/a', 'live tokens, MC/TVL']
    ];
    cards.forEach(function (c) {
      var k = el('div', 'kpi');
      k.appendChild(el('div', 'k', c[0]));
      var v = el('div', 'v', c[1] + ' ');
      v.appendChild(el('small', null, c[2]));
      k.appendChild(v);
      box.appendChild(k);
    });
  })();

  // ---------- controls ----------
  var qInput = document.getElementById('q');
  var catSel = document.getElementById('category');
  var sortSel = document.getElementById('sort');
  var onlyBox = document.getElementById('wonly');
  var countEl = document.getElementById('count');
  var rowsBody = document.getElementById('rows');
  var caption = document.getElementById('caption');
  var detail = document.getElementById('detail');

  var cats = [];
  rows.forEach(function (r) { var c = r.category || 'Uncategorised'; if (cats.indexOf(c) < 0) cats.push(c); });
  cats.sort();
  var all = el('option', null, 'All categories'); all.value = 'all'; catSel.appendChild(all);
  cats.forEach(function (c) { var o = el('option', null, c); o.value = c; catSel.appendChild(o); });

  qInput.addEventListener('input', function () { state.q = qInput.value; render(); });
  catSel.addEventListener('change', function () { state.category = catSel.value; render(); });
  sortSel.addEventListener('change', function () { state.sort = sortSel.value; render(); });
  onlyBox.addEventListener('change', function () { state.only = onlyBox.checked; render(); });
  document.getElementById('reset').addEventListener('click', function () {
    state = { q: '', category: 'all', sort: 'implied', only: false, detail: null };
    selected = null;
    qInput.value = ''; catSel.value = 'all'; sortSel.value = 'implied'; onlyBox.checked = false;
    writeHash();
    render();
    renderDetail();
  });

  // ---------- state <-> hash ----------
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    if (!h) return;
    h.split('&').forEach(function (pair) {
      var at = pair.indexOf('=');
      if (at < 0) return;
      var k = pair.slice(0, at);
      var v = decodeURIComponent(pair.slice(at + 1));
      if (k === 'q') state.q = v;
      else if (k === 'category') state.category = v;
      else if (k === 'sort') state.sort = v;
      else if (k === 'only') state.only = v === '1';
      else if (k === 'detail') state.detail = v;
    });
    qInput.value = state.q;
    catSel.value = cats.indexOf(state.category) >= 0 || state.category === 'all' ? state.category : 'all';
    state.category = catSel.value;
    sortSel.value = state.sort;
    onlyBox.checked = state.only;
  }
  function writeHash() {
    var parts = [];
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.category && state.category !== 'all') parts.push('category=' + encodeURIComponent(state.category));
    if (state.sort && state.sort !== 'implied') parts.push('sort=' + encodeURIComponent(state.sort));
    if (state.only) parts.push('only=1');
    if (selected) parts.push('detail=' + encodeURIComponent(selected.slug));
    try { history.replaceState(null, '', '#' + parts.join('&')); } catch (e) { /* file:// may refuse */ }
  }

  // ---------- board ----------
  function visible() {
    var q = state.q.trim().toLowerCase();
    var out = rows.filter(function (r) {
      if (state.only && !r.watch) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (!q) return true;
      var hay = (r.name + ' ' + (r.category || '') + ' ' + (r.chains || []).join(' ')).toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var key = state.sort;
    out.sort(function (a, b) {
      if (key === 'name') return a.name.localeCompare(b.name);
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'change') return (b.change_7d || 0) - (a.change_7d || 0);
      if (key === 'age') return (b.age_days || 0) - (a.age_days || 0);
      if (key === 'multiple') return b.peer_multiple - a.peer_multiple;
      return b.implied_value_usd - a.implied_value_usd;
    });
    return out;
  }

  function rowNode(r) {
    var tr = el('tr');
    tr.setAttribute('tabindex', '0');
    if (selected && selected.slug === r.slug) tr.className = 'sel';
    var cells = [
      [String(r.rank), 'num'],
      [r.name, 'name'],
      [r.category || 'Uncategorised', 'mut'],
      [(r.chains || []).slice(0, 2).join(', '), 'mut'],
      [usd(r.tvl_usd), 'num'],
      [pct(r.change_7d), 'num ' + (r.change_7d === null ? 'mut' : r.change_7d >= 0 ? 'up' : 'down')],
      [age(r.age_days), 'num'],
      [mult(r.peer_multiple), 'num'],
      [exact(r.implied_value_usd), 'num']
    ];
    cells.forEach(function (c) {
      var td = el('td', c[1], c[0]);
      tr.appendChild(td);
    });
    if (r.watch) {
      var tag = el('span', 'tag wl', 'watchlist');
      tr.children[1].appendChild(tag);
    }
    tr.addEventListener('click', function () { select(r); });
    tr.addEventListener('keydown', function (e) { if (e.key === 'Enter') select(r); });
    return tr;
  }

  function render() {
    var list = visible();
    rowsBody.textContent = '';
    var frag = document.createDocumentFragment();
    list.forEach(function (r) { frag.appendChild(rowNode(r)); });
    rowsBody.appendChild(frag);
    caption.textContent = list.length + ' of ' + rows.length + ' ranked protocols' +
      (state.q ? ' matching "' + state.q + '"' : '') +
      (state.category !== 'all' ? ' in ' + state.category : '') +
      (state.only ? ', watchlist only' : '');
    countEl.textContent = list.length + ' shown';
  }

  // ---------- detail ----------
  function select(r) {
    selected = r;
    state.detail = r.slug;
    writeHash();
    render();
    renderDetail();
  }

  function splitStep(s) {
    var m = /^(.*?)\sCost:\s(.*?)\.\sTime:\s(.*?)\.?$/.exec(s);
    if (!m) return { text: s, cost: '', time: '' };
    return { text: m[1], cost: m[2], time: m[3] };
  }

  function renderDetail() {
    detail.textContent = '';
    var r = selected;
    if (!r) {
      var top = rows[0];
      detail.appendChild(el('h2', null, 'How the board is scored'));
      detail.appendChild(el('p', 'sub2', 'Every protocol gets the same three multipliers. Nothing is special-cased by name.'));
      var box = el('div', 'math');
      [['1. Peer multiple', 'median market cap / TVL of the live-token protocols in the same category, or in the same TVL band when the category has fewer than three'],
       ['2. Growth multiplier', '1 + clamp(7-day TVL change, ' + M.growth_floor + '%, ' + M.growth_cap + '%) / 100 x ' + M.growth_weight],
       ['3. Maturity multiplier', M.maturity_floor + ' + min(days without a token, ' + M.maturity_days + ') / ' + M.maturity_days + ' x ' + M.maturity_range],
       ['Implied value', 'TVL x peer multiple x growth x maturity']
      ].forEach(function (p, i, arr) {
        var line = el('div', i === arr.length - 1 ? 'tot' : null);
        line.style.display = 'block';
        line.appendChild(el('span', 'lbl', p[0]));
        var v = el('span', null, p[1]);
        v.style.display = 'block';
        v.style.color = i === arr.length - 1 ? 'inherit' : '#d7e3dc';
        line.appendChild(v);
        box.appendChild(line);
      });
      detail.appendChild(box);
      detailsOf(top);
      return;
    }
    var h2 = el('h2', null, r.name);
    detail.appendChild(h2);
    detail.appendChild(el('p', 'sub2', (r.category || 'Uncategorised') + ' · ' + (r.chains || []).join(', ') +
      ' · rank ' + r.rank + ' of ' + rows.length + (r.watch ? ' · on the watchlist' : ' · early find')));

    detail.appendChild(el('p', 'basis', 'Peer multiple: ' + r.peer_basis + '.'));
    var math = el('div', 'math');
    var m = recompute(r);
    [['TVL', usd(r.tvl_usd)],
     ['Peer multiple', mult(r.peer_multiple)],
     ['Base value', exact(m.base)],
     ['Growth (' + pct(r.change_7d) + ')', mult(m.growthMult)],
     ['Maturity (' + age(r.age_days) + ' no token)', mult(m.maturity)],
     ['Implied value', exact(r.implied_value_usd)]
    ].forEach(function (p, i, arr) {
      var line = el('div', i === arr.length - 1 ? 'tot' : null);
      line.appendChild(el('span', 'lbl', p[0]));
      line.appendChild(el('span', null, p[1]));
      math.appendChild(line);
    });
    detail.appendChild(math);
    var check = el('p', 'basis', m.implied === r.implied_value_usd
      ? 'Checked: the page recomputes ' + exact(m.implied) + ', the same as board.json.'
      : 'Mismatch: the page computes ' + exact(m.implied) + '.');
    detail.appendChild(check);

    detail.appendChild(el('h3', null, 'Farm plan'));
    var ol = el('ol', 'plan');
    (r.farm_steps || []).forEach(function (s) {
      var p = splitStep(s);
      var li = el('li', null, p.text + ' ');
      if (p.cost) li.appendChild(el('b', null, 'Cost: ' + p.cost + '. '));
      if (p.time) li.appendChild(el('b', null, 'Time: ' + p.time + '.'));
      ol.appendChild(li);
    });
    detail.appendChild(ol);
  }

  // ---------- peer and live panels ----------
  (function () {
    var body = document.querySelector('#peers tbody');
    D.peers.slice().sort(function (a, b) { return b.multiple - a.multiple; }).forEach(function (p) {
      var tr = el('tr');
      tr.appendChild(el('td', null, p.category || 'Uncategorised'));
      tr.appendChild(el('td', 'num', String(p.peers)));
      tr.appendChild(el('td', 'num', mult(p.multiple)));
      tr.style.cursor = 'default';
      body.appendChild(tr);
    });
    // The size bands, which the model uses when a category has too few live peers.
    var bandWrap = el('div', 'tablewrap short');
    var bt = el('table');
    bt.innerHTML = '<thead><tr><th scope="col">TVL band</th><th scope="col" class="num">Live peers</th><th scope="col" class="num">Median multiple</th></tr></thead>';
    var bb = el('tbody');
    (D.bands || []).forEach(function (b) {
      var tr = el('tr');
      tr.style.cursor = 'default';
      tr.appendChild(el('td', null, b.label));
      tr.appendChild(el('td', 'num', String(b.peers)));
      tr.appendChild(el('td', 'num', mult(b.multiple)));
      bb.appendChild(tr);
    });
    bt.appendChild(bb);
    bandWrap.appendChild(bt);
    document.querySelector('#peers').parentNode.parentNode.appendChild(bandWrap);
    var lbody = document.querySelector('#live tbody');
    D.live.forEach(function (p) {
      var tr = el('tr');
      tr.style.cursor = 'default';
      tr.appendChild(el('td', 'name', p.name));
      tr.appendChild(el('td', 'mut', p.category || 'Uncategorised'));
      tr.appendChild(el('td', 'num', usd(p.mcap_usd)));
      tr.appendChild(el('td', 'num', usd(p.tvl_usd)));
      tr.appendChild(el('td', 'num', mult(p.multiple)));
      lbody.appendChild(tr);
    });
    document.getElementById('method').textContent =
      'Model ' + D.model_version + ': implied = TVL x category peer multiple (median MC/TVL of live-token peers) x ' +
      '(1 + clamp(7d change, ' + M.growth_floor + '%, ' + M.growth_cap + '%) / 100 x ' + M.growth_weight + ') x ' +
      '(' + M.maturity_floor + ' + min(days without a token, ' + M.maturity_days + ') / ' + M.maturity_days + ' x ' + M.maturity_range + '). ' +
      'A multiple, not a promise: the board is the radar\'s own claim, and it does not say whether or when a token is issued.';
  })();

  /** The snapshot figures of one row, as a small list, for the empty detail panel. */
  function detailsOf(r) {
    if (!r) return;
    detail.appendChild(el('p', 'basis', 'Largest implied value: ' + r.name + ' at ' + exact(r.implied_value_usd) + ', from ' + usd(r.tvl_usd) + ' TVL and a ' + mult(r.peer_multiple) + ' peer multiple.'));
  }

  // ---------- boot ----------
  readHash();
  render();
  if (state.detail) {
    var hit = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === state.detail) { hit = rows[i]; break; }
    if (hit) { selected = hit; render(); }
  }
  renderDetail();
  writeHash();
})();
