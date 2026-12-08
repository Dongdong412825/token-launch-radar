// Token Radar dashboard (model radar-2). Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a filterable table, a per-protocol detail view with the
// model's own inputs and the protocol's farm plan, and a live-token view for contrast. No network:
// every byte it shows is in data.js. The page recomputes a row from the snapshot figures with the
// same formula main.ts used, so the page's code and the board's data are visibly the same arithmetic.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var params = new URLSearchParams(location.search);
  var app = document.getElementById('board');
  var state = {
    q: params.get('q') || '', category: params.get('category') || 'all',
    chain: params.get('chain') || 'all', tab: params.get('tab') || 'pre-token',
    sort: 'implied', dir: -1, selected: params.get('detail') || null,
    watchlistOnly: params.get('watchlist') === '1', shown: 50,
    growthWeight: DATA.model.growth_weight, maturityFloor: DATA.model.maturity_floor,
  };
  var watchSet = {};
  DATA.rows.forEach(function (r) { watchSet[r.slug] = false; });
  // Watchlist membership is carried on the row by main.ts through the board order: rows whose slug
  // is in the snapshot watchlist are marked by the program in data.js as watchlist rows.
  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(d) {
    if (d === null || d === undefined) return 'unknown';
    if (d >= 365) return (d / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(d)) + 'd';
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  // The model in one function, matching lib/model.ts: implied = TVL^0.9 x anchor x category x
  // growth x maturity x chains. The sandbox sliders below only change growthWeight/maturityFloor.
  function impliedOf(row) {
    var m = DATA.model;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * state.growthWeight;
    var age = row.age_days === null ? m.unknown_age_days : row.age_days;
    var maturity = state.maturityFloor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var chainMult = 1 + m.chain_step * Math.min(Math.max(row.chains.length - 1, 0), m.chain_max_extra);
    var base = Math.pow(row.tvl_usd, m.tvl_exponent) * row.anchor_ratio * row.category_factor;
    return { implied: Math.max(1, Math.round(base * growthMult * maturity * chainMult)), growthMult: growthMult, maturity: maturity, chainMult: chainMult, growthPct: growth };
  }
  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var sandboxed = state.growthWeight !== DATA.model.growth_weight || state.maturityFloor !== DATA.model.maturity_floor;
    if (sandboxed) {
      rows = rows.map(function (r) { var v = impliedOf(r); return Object.assign({}, r, { implied_value_usd: v.implied }); });
    }
    var key = state.sort;
    rows.sort(function (a, b) {
      var d = 0;
      if (key === 'implied') d = a.implied_value_usd - b.implied_value_usd;
      else if (key === 'tvl') d = a.tvl_usd - b.tvl_usd;
      else if (key === 'growth') d = (a.change_7d || 0) - (b.change_7d || 0);
      else if (key === 'age') d = (a.age_days || 0) - (b.age_days || 0);
      else if (key === 'name') d = a.name < b.name ? -1 : 1;
      return d * state.dir || (a.rank - b.rank);
    });
    return rows;
  }
  function render() {
    app.setAttribute('aria-busy', 'false');
    app.innerHTML = '';
    var wrap = el('div', { class: 'wrap' });
    var top = DATA.rows[0];
    var hero = el('header', { class: 'hero' },
      el('h1', {}, 'Token Radar — ', el('b', {}, 'pre-token protocols, ranked by implied value')),
      el('p', {}, 'Which protocol is worth farming next, and what do I do about it? Every row below records no token yet. Its implied value is the board\u2019s own claim, computed from the snapshot\u2019s figures — TVL, seven-day growth, time running with no token, chains and category — never from a hand-kept list of names.'),
      el('p', {}, 'Snapshot as of ', el('b', {}, DATA.as_of), ' · ', el('b', {}, String(DATA.rows.length)), ' pre-token protocols ranked · ', el('b', {}, String(DATA.watchlist_size)), ' on the watchlist · floor ', el('b', {}, fmtUsd(DATA.floor_usd)), ' · model ', el('b', {}, DATA.model_version)),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', {}, 'Top implied value'), el('b', { class: 'gold' }, fmtUsd(top.implied_value_usd))),
        el('div', { class: 'stat' }, el('span', {}, 'Top protocol'), el('b', {}, top.name)),
        el('div', { class: 'stat' }, el('span', {}, 'Median implied'), el('b', {}, fmtUsd(DATA.rows[Math.floor(DATA.rows.length / 2)].implied_value_usd))),
        el('div', { class: 'stat' }, el('span', {}, 'Live-token view'), el('b', {}, String(DATA.live.length) + ' protocols'))
      ));
    wrap.appendChild(hero);
    var model = el('section', { class: 'model' },
      el('h2', {}, 'How the value is computed'),
      el('p', {}, 'implied = TVL', el('sup', {}, '0.9'), ' \u00d7 anchor \u00d7 category \u00d7 growth \u00d7 maturity \u00d7 chains. The anchor is the snapshot\u2019s own median market-cap-per-TVL among protocols whose token already trades (', DATA.calibration.anchor_ratio.toFixed(3), ', ', String(DATA.calibration.launched_count), ' launched protocols); the category factor is the same median inside the protocol\u2019s category, clamped to 0.6–1.6. Growth is the 7-day TVL change clamped to \u221240…+60%, maturity rises with days listed with no token up to 3 years, chains add 3% per extra chain.'),
      el('p', {}, 'A protocol that records no token may still have one its record does not carry — the board says \u201crecords no token\u201d, never \u201chas none\u201d. Wrapped, staked and bridged products of tokens that already trade are left out of the ranking entirely.'));
    wrap.appendChild(model);
    var tabs = el('div', { class: 'tabs' },
      el('button', { class: state.tab === 'pre-token' ? 'on' : '', onclick: function () { state.tab = 'pre-token'; state.selected = null; render(); } }, 'Pre-token board (' + DATA.rows.length + ')'),
      el('button', { class: state.tab === 'live' ? 'on' : '', onclick: function () { state.tab = 'live'; state.selected = null; render(); } }, 'Live tokens (' + DATA.live.length + ')'));
    wrap.appendChild(tabs);
    if (state.tab === 'pre-token') {
      var ctrls = el('div', { class: 'controls' },
        el('input', { type: 'search', placeholder: 'Search name or slug…', value: state.q, oninput: function (e) { state.q = e.target.value; state.shown = 50; render(); } }),
        el('select', { onchange: function (e) { state.category = e.target.value; state.shown = 50; render(); } },
          el('option', { value: 'all' }, 'All categories'),
          categories().map(function (c) { return el('option', { value: c, selected: state.category === c ? 'selected' : null }, c); })),
        el('select', { onchange: function (e) { state.chain = e.target.value; state.shown = 50; render(); } },
          el('option', { value: 'all' }, 'All chains'),
          chains().map(function (c) { return el('option', { value: c, selected: state.chain === c ? 'selected' : null }, c); })),
        el('label', {}, el('input', { type: 'checkbox', checked: state.watchlistOnly ? 'checked' : null, onchange: function (e) { state.watchlistOnly = e.target.checked; state.shown = 50; render(); } }), ' Watchlist only'),
        el('button', { class: 'sort' + (state.sort === 'implied' ? ' on' : ''), onclick: function () { state.sort = 'implied'; state.dir = -1; render(); } }, 'By value'),
        el('button', { class: 'sort' + (state.sort === 'tvl' ? ' on' : ''), onclick: function () { state.sort = 'tvl'; state.dir = -1; render(); } }, 'By TVL'),
        el('button', { class: 'sort' + (state.sort === 'growth' ? ' on' : ''), onclick: function () { state.sort = 'growth'; state.dir = -1; render(); } }, 'By growth'),
        el('button', { class: 'sort' + (state.sort === 'age' ? ' on' : ''), onclick: function () { state.sort = 'age'; state.dir = -1; render(); } }, 'By age'));
      wrap.appendChild(ctrls);
      var sandbox = el('div', { class: 'sandbox' },
        el('h3', {}, 'Model sandbox'),
        el('label', {}, 'Growth weight ', el('input', { type: 'range', min: '0', max: '1.5', step: '0.1', value: String(state.growthWeight), oninput: function (e) { state.growthWeight = parseFloat(e.target.value); render(); } }), el('output', {}, state.growthWeight.toFixed(1))),
        el('label', {}, 'Maturity floor ', el('input', { type: 'range', min: '0.4', max: '0.9', step: '0.05', value: String(state.maturityFloor), oninput: function (e) { state.maturityFloor = parseFloat(e.target.value); render(); } }), el('output', {}, state.maturityFloor.toFixed(2))),
        el('span', {}, 'Move a slider and the board re-ranks live from the same figures. The submitted board uses the defaults.'));
      wrap.appendChild(sandbox);
      var rows = filteredRows();
      wrap.appendChild(el('p', { class: 'count' }, 'Showing ' + Math.min(state.shown, rows.length) + ' of ' + rows.length + ' matching protocols. Click a row for its farm plan and model breakdown.'));
      var maxImplied = DATA.rows[0].implied_value_usd;
      var table = el('table', { class: 'board' },
        el('thead', {}, el('tr', {},
          el('th', {}, '#'), el('th', {}, 'Protocol'), el('th', {}, 'Category'), el('th', {}, 'Chains'),
          el('th', { class: 'num' }, 'TVL'), el('th', { class: 'num' }, '7d'), el('th', { class: 'num' }, 'Age'),
          el('th', { class: 'num' }, 'Implied value'))),
        el('tbody', {}, rows.slice(0, state.shown).map(function (r) {
          var pct = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
          var cls = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'up' : 'down');
          return el('tr', { class: state.selected === r.slug ? 'sel' : '', onclick: function () { state.selected = r.slug; render(); window.scrollTo(0, document.querySelector('.detail') ? document.querySelector('.detail').offsetTop - 10 : 0); } },
            el('td', {}, String(r.rank)),
            el('td', {}, el('span', { class: 'name' }, r.name), r.watchlist ? el('span', { class: 'wl' }, 'WATCHLIST') : null, el('span', { class: 'slug' }, r.slug)),
            el('td', {}, r.category || '—'),
            el('td', {}, r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')),
            el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
            el('td', { class: 'num ' + cls }, pct),
            el('td', { class: 'num' }, fmtAge(r.age_days)),
            el('td', { class: 'num' }, el('b', {}, fmtUsd(r.implied_value_usd)), el('div', { class: 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied)) + '%' }))));
        })));
      wrap.appendChild(table);
      if (rows.length > state.shown) {
        wrap.appendChild(el('button', { class: 'more', onclick: function () { state.shown += 50; render(); } }, 'Show 50 more (' + (rows.length - state.shown) + ' left)'));
      }
      if (state.selected) {
        var row = null;
        DATA.rows.forEach(function (r) { if (r.slug === state.selected) row = r; });
        if (row) wrap.appendChild(detailView(row));
      }
      // Deep-linked detail view (e.g. a screenshot URL): bring the detail into view on load.
      if (state.selected && location.search.indexOf('detail=') >= 0) {
        setTimeout(function () { var d = document.querySelector('.detail'); if (d) d.scrollIntoView(); }, 50);
      }
    } else {
      wrap.appendChild(el('p', { class: 'count' }, 'These protocols already have a token that trades, so the board shows the market\u2019s own market cap — not a model\u2019s guess. They are here for contrast: the pre-token board ranks what has not launched yet.'));
      var live = el('table', { class: 'board' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Protocol'), el('th', {}, 'Category'), el('th', {}, 'Chains'), el('th', { class: 'num' }, 'TVL'), el('th', { class: 'num' }, 'Market cap'), el('th', { class: 'num' }, '7d'))),
        el('tbody', {}, DATA.live.map(function (r) {
          return el('tr', { onclick: function () {} },
            el('td', {}, el('span', { class: 'name' }, r.name), el('span', { class: 'slug' }, r.slug)),
            el('td', {}, r.category || '—'),
            el('td', {}, r.chains.slice(0, 3).join(', ')),
            el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
            el('td', { class: 'num' }, fmtUsd(r.mcap_usd)),
            el('td', { class: 'num ' + (r.change_7d >= 0 ? 'up' : 'down') }, fmtPct(r.change_7d)));
        })));
      wrap.appendChild(live);
    }
    wrap.appendChild(el('footer', { class: 'note' }, el('b', {}, 'Token Radar, model radar-2.'), ' Implied values are the board\u2019s own claims from the sealed snapshot as of ' + DATA.as_of + '; they are not predictions that a token will launch, or when. Airdrop farming carries risk: only farm with funds you can afford to lose, and never pay anyone to claim for you.'));
    app.appendChild(wrap);
  }
  function detailView(row) {
    var v = impliedOf(row);
    var steps = row.farm_steps || [];
    var box = el('section', { class: 'detail' },
      el('button', { class: 'close', onclick: function () { state.selected = null; render(); } }, 'Close'),
      el('h2', {}, '#' + row.rank + ' ' + row.name + ' ', el('span', {}, row.watchlist ? '· on the watchlist' : '· below the watchlist floor')),
      el('p', { class: 'sub' }, (row.category || 'Uncategorised') + ' · ' + row.chains.join(', ') + ' · listed ' + (row.listed_at || 'unknown') + ' · ' + fmtAge(row.age_days) + ' old · records no token'),
      el('h3', {}, 'Model breakdown — why it is worth ' + fmtUsd(row.implied_value_usd)),
      el('table', { class: 'mini' },
        el('tbody', {},
          el('tr', {}, el('td', {}, 'TVL'), el('td', {}, fmtUsd(row.tvl_usd))),
          el('tr', {}, el('td', {}, 'TVL^0.9 \u00d7 anchor (' + row.anchor_ratio.toFixed(3) + ') \u00d7 category (' + row.category_factor.toFixed(2) + ')'), el('td', {}, fmtUsd(Math.pow(row.tvl_usd, 0.9) * row.anchor_ratio * row.category_factor))),
          el('tr', {}, el('td', {}, '7-day growth ' + fmtPct(row.change_7d) + ' \u2192 growth \u00d7' + v.growthMult.toFixed(2)), el('td', {}, '\u00d7' + v.growthMult.toFixed(2))),
          el('tr', {}, el('td', {}, 'Age ' + fmtAge(row.age_days) + ' \u2192 maturity \u00d7' + v.maturity.toFixed(2)), el('td', {}, '\u00d7' + v.maturity.toFixed(2))),
          el('tr', {}, el('td', {}, row.chains.length + ' chain' + (row.chains.length === 1 ? '' : 's') + ' \u2192 chains \u00d7' + v.chainMult.toFixed(2)), el('td', {}, '\u00d7' + v.chainMult.toFixed(2))),
          el('tr', {}, el('td', {}, 'Implied value'), el('td', {}, el('b', {}, fmtUsd(row.implied_value_usd)))))),
      el('h3', {}, 'How to farm it — 7 steps'),
      el('ol', { class: 'steps' }, steps.map(function (s, i) { return el('li', {}, el('b', {}, 'Step ' + (i + 1) + '. '), document.createTextNode(s)); })),
      el('div', { class: 'warn' }, 'Safety: only use the protocol\u2019s own site and its own points page. A claim that asks you to pay, connect to an unfamiliar site, or share a seed phrase is a scam. This board is not financial advice, and an implied value is not a promise of any airdrop.'));
    return box;
  }
  render();
})();
