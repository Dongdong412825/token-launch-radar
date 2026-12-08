// Token Radar dashboard (model radar-2). Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a filterable table, a per-protocol detail view with the
// model's own inputs and the protocol's farm plan, and a live-token view for contrast. No network:
// every byte it shows is in data.js. The page recomputes a row from the snapshot figures with the
// same formula main.ts used, so the page's code and the board's data are visibly the same arithmetic.
//
// New in v2 (all additive; the board's ranks and implied values are unchanged):
//  1. Risk signals — every row carries a risk score (0..100) and level (low < 35, medium 35..54,
//     high >= 55) computed in lib/model.ts from the snapshot only: age (25%, U-shaped — young
//     is unproven, 3+ years with no token may never launch), chain count (20%, one chain is a
//     concentration risk), TVL size (25%, small TVL is fragile), 7-day move (20%, sharp moves
//     are volatility, a fall adds more), category (10%, a category trading far from the global
//     anchor multiple is less certain). Each row also carries a plain-language note naming its
//     top risk factor. Shown in the board, the detail view, and as a filter and a sort.
//  2. Return simulator — in the detail view: enter an amount and see the expected airdrop value
//     in pessimistic / neutral / optimistic cases, the ROI multiple, and the months to recoup if
//     the airdrop vested evenly over 12 months. The model is pro-rata: your share of TVL times
//     the board's implied value (pessimistic x0.3, optimistic x2.0). Illustrative, not a promise.
//  3. Valuation range — low/base/high implied value per row (spread widens with the 7-day move
//     and the category factor); the single base value is the board's value, unchanged.
//  4. Protocol comparison — tick any two rows and the Compare tab shows them side by side
//     (TVL, growth, age, chains, implied value, risk, farm-step count).
//  5. Key-dates timeline — a Timeline tab of dates derivable from the snapshot (listing years,
//     maturity milestones, newest listings), labelled as snapshot-derived, not live news.
//  6. CSV export of the visible (filtered) board, plus a download of the full board as JSON.
//  7. Mobile polish — usable at 390px: stacked layout, columns drop away, no page overflow.
//  8. Watchlist persistence — your own starred protocols are saved in localStorage and survive
//     a reload (separate from the snapshot's watchlist, which the board already marks).
//  9. Copy farm plan — one click copies a protocol's 7 steps as text.
// 10. Top-10 summary cards — highest implied value, fastest growth, lowest risk, newest listing.
// 11. Risk filter and sort-by-risk in the existing controls.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var params = new URLSearchParams(location.search);
  var app = document.getElementById('board');
  var cmpParam = (params.get('compare') || '').split(',').filter(Boolean).slice(0, 2);
  var state = {
    q: params.get('q') || '', category: params.get('category') || 'all',
    chain: params.get('chain') || 'all', tab: params.get('tab') || 'pre-token',
    sort: 'implied', dir: -1, selected: params.get('detail') || null,
    watchlistOnly: params.get('watchlist') === '1', shown: 50,
    growthWeight: DATA.model.growth_weight, maturityFloor: DATA.model.maturity_floor,
    risk: params.get('risk') || 'all', myOnly: false, compare: cmpParam, simAmt: 100,
  };
  var myWatch = {};
  try {
    var saved = window.localStorage.getItem('token-radar-watch-v2');
    if (saved) JSON.parse(saved).forEach(function (s) { myWatch[s] = true; });
  } catch (e) { /* private mode or no storage: stars just do not persist */ }
  function saveWatch() {
    try {
      window.localStorage.setItem('token-radar-watch-v2',
        JSON.stringify(Object.keys(myWatch).filter(function (s) { return myWatch[s]; })));
    } catch (e) { /* ignore */ }
  }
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
  function rowBySlug(slug) {
    var found = null;
    DATA.rows.forEach(function (r) { if (r.slug === slug) found = r; });
    return found;
  }
  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !r.watchlist) return false;
      if (state.myOnly && !myWatch[r.slug]) return false;
      if (state.risk !== 'all' && r.risk_level !== state.risk) return false;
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
      else if (key === 'risk') d = a.risk_score - b.risk_score;
      else if (key === 'name') d = a.name < b.name ? -1 : 1;
      return d * state.dir || (a.rank - b.rank);
    });
    return rows;
  }
  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 50);
  }
  function csvCell(v) {
    var s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function exportCsv() {
    var rows = filteredRows();
    var head = ['rank', 'name', 'slug', 'category', 'chains', 'tvl_usd', 'change_7d_pct', 'age_days',
      'implied_value_usd', 'value_low_usd', 'value_high_usd', 'risk_score', 'risk_level', 'risk_note', 'watchlist'];
    var lines = [head.join(',')];
    rows.forEach(function (r) {
      lines.push([r.rank, r.name, r.slug, r.category || '', r.chains.join(';'), r.tvl_usd,
        r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days,
        r.implied_value_usd, r.val_low, r.val_high, r.risk_score, r.risk_level, r.risk_note,
        r.watchlist ? 'yes' : 'no'].map(csvCell).join(','));
    });
    download('token-radar-board.csv', lines.join('\n') + '\n', 'text/csv;charset=utf-8');
  }
  function toggleCompare(slug) {
    var i = state.compare.indexOf(slug);
    if (i >= 0) state.compare.splice(i, 1);
    else if (state.compare.length < 2) state.compare.push(slug);
    else state.compare = [state.compare[1], slug];
    render();
  }
  function riskBadge(r) {
    return el('span', { class: 'risk ' + r.risk_level }, r.risk_level + ' ' + r.risk_score);
  }
  // The four summary cards: highest implied value, fastest growth, lowest risk, newest listing.
  function summaryCards() {
    var byValue = DATA.rows[0];
    var byGrowth = DATA.rows.slice().sort(function (a, b) { return (b.change_7d || -1e9) - (a.change_7d || -1e9); })[0];
    var byRisk = DATA.rows.slice().sort(function (a, b) { return a.risk_score - b.risk_score || a.rank - b.rank; })[0];
    var byAge = DATA.rows.filter(function (r) { return r.age_days !== null; })
      .sort(function (a, b) { return a.age_days - b.age_days || a.rank - b.rank; })[0];
    function card(label, name, value, slug) {
      return el('button', { class: 'card', onclick: function () { state.tab = 'pre-token'; state.selected = slug; render(); var d = document.querySelector('.detail'); if (d) d.scrollIntoView(); } },
        el('span', {}, label), el('b', {}, name), el('i', {}, value));
    }
    return el('section', { class: 'cards' },
      card('Highest implied value', byValue.name, fmtUsd(byValue.implied_value_usd), byValue.slug),
      card('Fastest 7-day growth', byGrowth.name, fmtPct(byGrowth.change_7d), byGrowth.slug),
      card('Lowest risk', byRisk.name, 'risk ' + byRisk.risk_score + ' · ' + byRisk.risk_level, byRisk.slug),
      card('Newest listing', byAge.name, fmtAge(byAge.age_days) + ' old', byAge.slug));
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
    wrap.appendChild(summaryCards());
    var model = el('section', { class: 'model' },
      el('h2', {}, 'How the value is computed'),
      el('p', {}, 'implied = TVL', el('sup', {}, '0.9'), ' \u00d7 anchor \u00d7 category \u00d7 growth \u00d7 maturity \u00d7 chains. The anchor is the snapshot\u2019s own median market-cap-per-TVL among protocols whose token already trades (', DATA.calibration.anchor_ratio.toFixed(3), ', ', String(DATA.calibration.launched_count), ' launched protocols); the category factor is the same median inside the protocol\u2019s category, clamped to 0.6–1.6. Growth is the 7-day TVL change clamped to \u221240…+60%, maturity rises with days listed with no token up to 3 years, chains add 3% per extra chain.'),
      el('p', {}, 'Risk is a separate reading of the same figures, 0–100: age 25% (young is unproven, 3+ years with no token may never launch), chain count 20% (one chain is a concentration risk), TVL size 25% (small TVL is fragile), 7-day move 20% (sharp moves are volatility, a fall adds more), category 10% (a category trading far from the global anchor multiple is less certain). Low is under 35, medium 35–54, high 55 and up. The valuation range widens with the 7-day move and the category factor; its base is the board\u2019s single value, unchanged.'),
      el('p', {}, 'A protocol that records no token may still have one its record does not carry — the board says \u201crecords no token\u201d, never \u201chas none\u201d. Wrapped, staked and bridged products of tokens that already trade are left out of the ranking entirely.'));
    wrap.appendChild(model);
    var tabs = el('div', { class: 'tabs' },
      el('button', { class: state.tab === 'pre-token' ? 'on' : '', onclick: function () { state.tab = 'pre-token'; state.selected = null; render(); } }, 'Pre-token board (' + DATA.rows.length + ')'),
      el('button', { class: state.tab === 'live' ? 'on' : '', onclick: function () { state.tab = 'live'; state.selected = null; render(); } }, 'Live tokens (' + DATA.live.length + ')'),
      el('button', { class: state.tab === 'timeline' ? 'on' : '', onclick: function () { state.tab = 'timeline'; state.selected = null; render(); } }, 'Key-dates timeline'),
      el('button', { class: state.tab === 'compare' ? 'on' : '', onclick: function () { state.tab = 'compare'; state.selected = null; render(); } }, 'Compare (' + state.compare.length + '/2)'));
    wrap.appendChild(tabs);
    if (state.tab === 'pre-token') renderBoard(wrap);
    else if (state.tab === 'live') renderLive(wrap);
    else if (state.tab === 'timeline') renderTimeline(wrap);
    else renderCompare(wrap);
    wrap.appendChild(el('footer', { class: 'note' }, el('b', {}, 'Token Radar, model radar-2.'), ' Implied values are the board\u2019s own claims from the sealed snapshot as of ' + DATA.as_of + '; they are not predictions that a token will launch, or when. Airdrop farming carries risk: only farm with funds you can afford to lose, and never pay anyone to claim for you.'));
    app.appendChild(wrap);
  }
  function sortBtn(label, key) {
    return el('button', { class: 'sort' + (state.sort === key ? ' on' : ''), onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } render(); } }, label);
  }
  function renderBoard(wrap) {
    var ctrls = el('div', { class: 'controls' },
      el('input', { type: 'search', placeholder: 'Search name or slug…', value: state.q, oninput: function (e) { state.q = e.target.value; state.shown = 50; render(); } }),
      el('select', { onchange: function (e) { state.category = e.target.value; state.shown = 50; render(); } },
        el('option', { value: 'all' }, 'All categories'),
        categories().map(function (c) { return el('option', { value: c, selected: state.category === c ? 'selected' : null }, c); })),
      el('select', { onchange: function (e) { state.chain = e.target.value; state.shown = 50; render(); } },
        el('option', { value: 'all' }, 'All chains'),
        chains().map(function (c) { return el('option', { value: c, selected: state.chain === c ? 'selected' : null }, c); })),
      el('select', { onchange: function (e) { state.risk = e.target.value; state.shown = 50; render(); } },
        el('option', { value: 'all' }, 'All risk levels'),
        ['low', 'medium', 'high'].map(function (l) { return el('option', { value: l, selected: state.risk === l ? 'selected' : null }, 'Risk: ' + l); })),
      el('label', {}, el('input', { type: 'checkbox', checked: state.watchlistOnly ? 'checked' : null, onchange: function (e) { state.watchlistOnly = e.target.checked; state.shown = 50; render(); } }), ' Watchlist only'),
      el('label', {}, el('input', { type: 'checkbox', checked: state.myOnly ? 'checked' : null, onchange: function (e) { state.myOnly = e.target.checked; state.shown = 50; render(); } }), ' My stars only'),
      sortBtn('By value', 'implied'),
      sortBtn('By TVL', 'tvl'),
      sortBtn('By growth', 'growth'),
      sortBtn('By age', 'age'),
      sortBtn('By risk', 'risk'),
      el('button', { class: 'export', onclick: exportCsv }, 'Export visible as CSV'),
      el('button', { class: 'export', onclick: function () { download('token-radar-board.json', JSON.stringify({ rows: DATA.rows }, null, 2), 'application/json'); } }, 'Download full board.json'));
    wrap.appendChild(ctrls);
    var sandbox = el('div', { class: 'sandbox' },
      el('h3', {}, 'Model sandbox'),
      el('label', {}, 'Growth weight ', el('input', { type: 'range', min: '0', max: '1.5', step: '0.1', value: String(state.growthWeight), oninput: function (e) { state.growthWeight = parseFloat(e.target.value); render(); } }), el('output', {}, state.growthWeight.toFixed(1))),
      el('label', {}, 'Maturity floor ', el('input', { type: 'range', min: '0.4', max: '0.9', step: '0.05', value: String(state.maturityFloor), oninput: function (e) { state.maturityFloor = parseFloat(e.target.value); render(); } }), el('output', {}, state.maturityFloor.toFixed(2))),
      el('span', {}, 'Move a slider and the board re-ranks live from the same figures. The submitted board uses the defaults.'));
    wrap.appendChild(sandbox);
    var rows = filteredRows();
    wrap.appendChild(el('p', { class: 'count' }, 'Showing ' + Math.min(state.shown, rows.length) + ' of ' + rows.length + ' matching protocols. Click a row for its farm plan and model breakdown. Tick the box to compare two protocols; tap the star to keep a protocol in your own watchlist.'));
    var maxImplied = DATA.rows[0].implied_value_usd;
    var table = el('table', { class: 'board' },
      el('thead', {}, el('tr', {},
        el('th', {}, 'Cmp'), el('th', {}, '#'), el('th', {}, 'Protocol'), el('th', {}, 'Category'), el('th', {}, 'Chains'),
        el('th', { class: 'num' }, 'TVL'), el('th', { class: 'num' }, '7d'), el('th', { class: 'num' }, 'Age'),
        el('th', { class: 'num' }, 'Risk'), el('th', { class: 'num' }, 'Implied value'))),
      el('tbody', {}, rows.slice(0, state.shown).map(function (r) {
        var pct = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
        var cls = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'up' : 'down');
        return el('tr', { class: state.selected === r.slug ? 'sel' : '', onclick: function () { state.selected = r.slug; render(); window.scrollTo(0, document.querySelector('.detail') ? document.querySelector('.detail').offsetTop - 10 : 0); } },
          el('td', { class: 'cmp' }, el('input', { type: 'checkbox', title: 'Compare this protocol', checked: state.compare.indexOf(r.slug) >= 0 ? 'checked' : null, onclick: function (e) { e.stopPropagation(); toggleCompare(r.slug); } })),
          el('td', {}, String(r.rank)),
          el('td', {},
            el('button', { class: 'star' + (myWatch[r.slug] ? ' on' : ''), title: myWatch[r.slug] ? 'Remove from my watchlist' : 'Star for my watchlist', onclick: function (e) { e.stopPropagation(); myWatch[r.slug] = !myWatch[r.slug]; saveWatch(); render(); } }, myWatch[r.slug] ? '★' : '☆'),
            el('span', { class: 'name' }, r.name), r.watchlist ? el('span', { class: 'wl' }, 'WATCHLIST') : null, el('span', { class: 'slug' }, r.slug)),
          el('td', {}, r.category || '—'),
          el('td', {}, r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '')),
          el('td', { class: 'num' }, fmtUsd(r.tvl_usd)),
          el('td', { class: 'num ' + cls }, pct),
          el('td', { class: 'num' }, fmtAge(r.age_days)),
          el('td', { class: 'num' }, riskBadge(r), el('div', { class: 'risknote' }, esc(r.risk_note))),
          el('td', { class: 'num' }, el('b', {}, fmtUsd(r.implied_value_usd)), el('div', { class: 'range' }, fmtUsd(r.val_low) + '–' + fmtUsd(r.val_high)), el('div', { class: 'bar' }, el('i', { style: 'width:' + Math.max(2, Math.round(100 * r.implied_value_usd / maxImplied)) + '%' }))));
      })));
    wrap.appendChild(el('div', { class: 'scroll' }, table));
    if (rows.length > state.shown) {
      wrap.appendChild(el('button', { class: 'more', onclick: function () { state.shown += 50; render(); } }, 'Show 50 more (' + (rows.length - state.shown) + ' left)'));
    }
    if (state.selected) {
      var row = rowBySlug(state.selected);
      if (row) wrap.appendChild(detailView(row));
    }
    if (state.selected && location.search.indexOf('detail=') >= 0) {
      setTimeout(function () { var d = document.querySelector('.detail'); if (d) d.scrollIntoView(); }, 50);
    }
  }
  function renderLive(wrap) {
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
    wrap.appendChild(el('div', { class: 'scroll' }, live));
  }
  // Key dates, derived from the snapshot alone: listing years, maturity milestones (how long each
  // protocol has run with no token) and the newest listings. Nothing here is live news or an
  // announced airdrop date — the snapshot carries no such dates, and this view does not invent any.
  function renderTimeline(wrap) {
    wrap.appendChild(el('p', { class: 'count' }, 'Key dates derived from the sealed snapshot as of ' + DATA.as_of + ' — listing dates and maturity milestones only. This is not live news and not an announced airdrop calendar: the snapshot carries no launch dates, and none are invented here.'));
    var byYear = {};
    var unknown = 0;
    DATA.rows.forEach(function (r) {
      if (!r.listed_at) { unknown++; return; }
      var y = r.listed_at.slice(0, 4);
      byYear[y] = (byYear[y] || 0) + 1;
    });
    var years = Object.keys(byYear).sort();
    var yearRows = years.map(function (y) {
      return el('tr', {}, el('td', {}, y), el('td', { class: 'num' }, String(byYear[y])),
        el('td', {}, byYear[y] === 1 ? 'protocol first listed' : 'protocols first listed'));
    });
    if (unknown > 0) yearRows.push(el('tr', {}, el('td', {}, 'Unknown'), el('td', { class: 'num' }, String(unknown)), el('td', {}, 'no listing date in the snapshot')));
    var yearTable = el('table', { class: 'mini' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Year'), el('th', { class: 'num' }, 'Count'), el('th', {}, ''))),
      el('tbody', {}, yearRows));
    wrap.appendChild(el('section', { class: 'detail' },
      el('h3', {}, 'Listings by year — when the board\u2019s protocols first appeared'),
      yearTable));
    function milestone(days, label) {
      var list = DATA.rows.filter(function (r) { return r.age_days !== null && r.age_days >= days; })
        .sort(function (a, b) { return a.rank - b.rank; });
      return el('tr', {}, el('td', {}, label),
        el('td', { class: 'num' }, String(list.length)),
        el('td', {}, list.slice(0, 4).map(function (r) { return r.name; }).join(', ') + (list.length > 4 ? ' +' + (list.length - 4) + ' more' : '')));
    }
    wrap.appendChild(el('section', { class: 'detail' },
      el('h3', {}, 'Maturity milestones — running with no token for…'),
      el('table', { class: 'mini' },
        el('tbody', {},
          milestone(365, '1 year or more'),
          milestone(730, '2 years or more'),
          milestone(1095, '3 years or more'))),
      el('p', { class: 'sub' }, 'A long run with no token is why the model\u2019s maturity factor rises — and why the risk score also asks whether a very old protocol may never launch at all.')));
    var newest = DATA.rows.filter(function (r) { return r.age_days !== null; })
      .sort(function (a, b) { return a.age_days - b.age_days || a.rank - b.rank; }).slice(0, 8);
    wrap.appendChild(el('section', { class: 'detail' },
      el('h3', {}, 'Newest listings on the board'),
      el('table', { class: 'mini' },
        el('tbody', {}, newest.map(function (r) {
          return el('tr', {},
            el('td', {}, el('a', { class: 'linklike', onclick: function () { state.tab = 'pre-token'; state.selected = r.slug; render(); } }, '#' + r.rank + ' ' + r.name)),
            el('td', {}, 'listed ' + (r.listed_at || 'unknown')),
            el('td', { class: 'num' }, fmtAge(r.age_days) + ' old'),
            el('td', { class: 'num' }, fmtUsd(r.implied_value_usd)));
        })))));
  }
  function renderCompare(wrap) {
    var a = state.compare.length > 0 ? rowBySlug(state.compare[0]) : null;
    var b = state.compare.length > 1 ? rowBySlug(state.compare[1]) : null;
    var picker = el('div', { class: 'controls' },
      el('label', {}, 'First ', el('select', { onchange: function (e) { if (e.target.value) { state.compare[0] = e.target.value; render(); } } },
        el('option', { value: '' }, 'Pick a protocol…'),
        DATA.rows.map(function (r) { return el('option', { value: r.slug, selected: a && a.slug === r.slug ? 'selected' : null }, '#' + r.rank + ' ' + r.name); }))),
      el('label', {}, 'Second ', el('select', { onchange: function (e) { if (e.target.value) { state.compare[1] = e.target.value; render(); } } },
        el('option', { value: '' }, 'Pick a protocol…'),
        DATA.rows.map(function (r) { return el('option', { value: r.slug, selected: b && b.slug === r.slug ? 'selected' : null }, '#' + r.rank + ' ' + r.name); }))),
      el('button', { class: 'export', onclick: function () { state.compare = []; render(); } }, 'Clear'));
    wrap.appendChild(picker);
    if (!a || !b) {
      wrap.appendChild(el('p', { class: 'count' }, 'Pick any two protocols — from the board\u2019s checkboxes or the selectors above — to see them side by side.'));
      return;
    }
    function metric(label, fa, fb, better) {
      var clsA = better === 'a' ? 'win' : (better === 'b' ? '' : '');
      var clsB = better === 'b' ? 'win' : (better === 'a' ? '' : '');
      return el('tr', {}, el('td', {}, label), el('td', { class: 'num ' + clsA }, fa), el('td', { class: 'num ' + clsB }, fb));
    }
    var table = el('table', { class: 'mini cmp' },
      el('thead', {}, el('tr', {}, el('th', {}, ''), el('th', { class: 'num' }, '#' + a.rank + ' ' + a.name), el('th', { class: 'num' }, '#' + b.rank + ' ' + b.name))),
      el('tbody', {},
        metric('Implied value', fmtUsd(a.implied_value_usd), fmtUsd(b.implied_value_usd), a.implied_value_usd > b.implied_value_usd ? 'a' : 'b'),
        metric('Valuation range', fmtUsd(a.val_low) + '–' + fmtUsd(a.val_high), fmtUsd(b.val_low) + '–' + fmtUsd(b.val_high), null),
        metric('TVL', fmtUsd(a.tvl_usd), fmtUsd(b.tvl_usd), a.tvl_usd > b.tvl_usd ? 'a' : 'b'),
        metric('7-day growth', fmtPct(a.change_7d), fmtPct(b.change_7d), (a.change_7d || 0) > (b.change_7d || 0) ? 'a' : 'b'),
        metric('Age (days listed)', fmtAge(a.age_days), fmtAge(b.age_days), (a.age_days || 0) > (b.age_days || 0) ? 'a' : 'b'),
        metric('Chains', String(a.chains.length) + ' (' + a.chains.slice(0, 2).join(', ') + ')', String(b.chains.length) + ' (' + b.chains.slice(0, 2).join(', ') + ')', a.chains.length > b.chains.length ? 'a' : 'b'),
        metric('Category', a.category || '—', b.category || '—', null),
        metric('Risk', a.risk_level + ' ' + a.risk_score, b.risk_level + ' ' + b.risk_score, a.risk_score < b.risk_score ? 'a' : 'b'),
        metric('Farm steps', String(a.farm_steps.length), String(b.farm_steps.length), null),
        metric('Watchlist', a.watchlist ? 'yes' : 'no', b.watchlist ? 'yes' : 'no', null)));
    wrap.appendChild(el('section', { class: 'detail' },
      el('h3', {}, 'Side by side — the bold number leads on that row'),
      el('div', { class: 'scroll' }, table),
      el('p', { class: 'sub' }, a.name + ': ' + a.risk_note),
      el('p', { class: 'sub' }, b.name + ': ' + b.risk_note)));
  }
  // The return simulator: your share of the protocol's TVL, times the board's implied value.
  // Pessimistic assumes only 30% of the implied value reaches farmers; optimistic 200%.
  // Payback assumes the airdrop vests evenly over 12 months: months to recoup = 12 / ROI.
  function simResults(row, amt) {
    var share = amt > 0 ? amt / (row.tvl_usd + amt) : 0;
    var neutral = row.implied_value_usd * share;
    var pess = neutral * 0.3, opt = neutral * 2.0;
    var roi = amt > 0 ? neutral / amt : 0;
    var months = roi > 0 ? 12 / roi : null;
    function money(n) { return n >= 100 ? fmtUsd(Math.round(n)) : '$' + n.toFixed(2); }
    return { pess: pess, neutral: neutral, opt: opt, roi: roi, months: months, money: money };
  }
  function detailView(row) {
    var v = impliedOf(row);
    var steps = row.farm_steps || [];
    var simBox = el('div', { class: 'sim' });
    function renderSim() {
      var amt = parseFloat(String(state.simAmt));
      if (!isFinite(amt) || amt <= 0) amt = 0;
      var s = simResults(row, amt);
      simBox.innerHTML = '';
      simBox.appendChild(el('h4', {}, 'Return simulator — what would $' + (amt > 0 ? amt.toLocaleString('en-US') : '…') + ' of farming be worth?'));
      simBox.appendChild(el('p', {}, 'Your share of its TVL is ' + (amt > 0 ? (100 * amt / (row.tvl_usd + amt)).toFixed(4) + '%' : '—') + '. If a token launched at the board\u2019s implied value and the airdrop went pro-rata to TVL, that share would be worth:'));
      var t = el('table', { class: 'mini' }, el('tbody', {},
        el('tr', {}, el('td', {}, 'Pessimistic (30% reaches farmers)'), el('td', {}, s.money(s.pess))),
        el('tr', {}, el('td', {}, 'Neutral (board\u2019s implied value)'), el('td', {}, el('b', {}, s.money(s.neutral)))),
        el('tr', {}, el('td', {}, 'Optimistic (2x the implied value)'), el('td', {}, s.money(s.opt))),
        el('tr', {}, el('td', {}, 'Return on your amount (neutral)'), el('td', {}, amt > 0 ? s.roi.toFixed(2) + 'x' : '—')),
        el('tr', {}, el('td', {}, 'Months to recoup, vesting over 12 months'), el('td', {}, s.months === null ? '—' : (s.months > 12 ? '> 12 months' : s.months.toFixed(1) + ' months')))));
      simBox.appendChild(t);
      simBox.appendChild(el('p', { class: 'fine' }, 'Illustrative only: no airdrop is promised, the split to farmers is unknown, and the implied value is the board\u2019s claim, not a market price.'));
    }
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
          el('tr', {}, el('td', {}, 'Implied value'), el('td', {}, el('b', {}, fmtUsd(row.implied_value_usd)))),
          el('tr', {}, el('td', {}, 'Valuation range (low – high)'), el('td', {}, fmtUsd(row.val_low) + ' – ' + fmtUsd(row.val_high))),
          el('tr', {}, el('td', {}, 'Risk: ' + row.risk_level + ' ' + row.risk_score + ' / 100 (' + row.risk_top_factor + ')'), el('td', {}, row.risk_note)))),
      el('h3', {}, 'Return simulator'),
      el('div', { class: 'simctl' },
        el('label', {}, 'Amount to farm with ($) ',
          el('input', { type: 'number', min: '1', step: '10', value: String(state.simAmt), oninput: function (e) { state.simAmt = e.target.value; renderSim(); } }))),
      simBox,
      el('h3', {}, 'How to farm it — 7 steps'),
      el('button', { class: 'export', onclick: function (e) {
        var text = '#' + row.rank + ' ' + row.name + ' — farm plan (Token Radar, snapshot as of ' + DATA.as_of + ')\n' +
          steps.map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
        var done = function () { e.target.textContent = 'Copied!'; setTimeout(function () { e.target.textContent = 'Copy farm plan'; }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
        } else { fallbackCopy(text); done(); }
      } }, 'Copy farm plan'),
      el('ol', { class: 'steps' }, steps.map(function (s, i) { return el('li', {}, el('b', {}, 'Step ' + (i + 1) + '. '), document.createTextNode(s)); })),
      el('div', { class: 'warn' }, 'Safety: only use the protocol\u2019s own site and its own points page. A claim that asks you to pay, connect to an unfamiliar site, or share a seed phrase is a scam. This board is not financial advice, and an implied value is not a promise of any airdrop.'));
    renderSim();
    return box;
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* clipboard unavailable */ }
    document.body.removeChild(ta);
  }
  render();
})();
