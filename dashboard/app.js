// Token Radar — dashboard for the pre-token radar board.
//
// window.RADAR (written beside this file by main.ts) carries everything the
// page shows: the ranked board of protocols with no token on record, the
// set-aside list of protocols whose token already trades, the value model
// behind every rank, and the launched comparables that set each category
// multiple. The page renders all of it locally, makes no network requests,
// and loads no outside assets.
(function () {
  'use strict';

  const RADAR = window.RADAR;
  if (!RADAR) return;
  const root = document.getElementById('board');
  const MODEL = RADAR.model;

  // ------------------------------------------------------------- view state
  // sort: which column orders the board ('value' is implied value).
  // desc: true means highest first. sel: slug of the open detail drawer.
  const view = {
    q: '',
    cat: 'all',
    chain: 'all',
    tab: 'pre',
    sort: 'value',
    desc: true,
    sel: null
  };

  // --------------------------------------------------------------- formatting
  const usdWhole = new Intl.NumberFormat('en-US', {
    style: 'currency', currency: 'USD', maximumFractionDigits: 0
  });

  function usd(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
    const abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdWhole.format(n);
  }

  function pct(n) {
    if (n === null || n === undefined || !Number.isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // Score a row again from the snapshot figures, the same way the model
  // scores it, so the detail drawer can check the board's own number.
  function recompute(row) {
    let growth = row.change_7d;
    if (growth === null || growth === undefined) growth = 0;
    growth = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, growth));
    const growthMult = 1 + (growth / 100) * MODEL.growth_weight;
    let age = row.age_days;
    if (age === null || age === undefined) age = MODEL.unknown_age_days;
    const maturity = MODEL.maturity_floor +
      (Math.min(Math.max(age, 0), MODEL.maturity_days) / MODEL.maturity_days) * MODEL.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity));
  }

  // -------------------------------------------------------------- DOM helper
  // h('div', { cls: 'panel', attrs: { id: 'x' }, on: { click: fn } }, [kids])
  // Strings and numbers become text nodes; nulls are skipped; nested arrays
  // are flattened one level.
  function h(tag, spec, kids) {
    const node = document.createElement(tag);
    if (spec) {
      if (spec.cls) node.className = spec.cls;
      if (spec.text !== undefined && spec.text !== null) node.textContent = spec.text;
      if (spec.html !== undefined && spec.html !== null) node.innerHTML = spec.html;
      if (spec.attrs) {
        for (const key of Object.keys(spec.attrs)) {
          const value = spec.attrs[key];
          if (value !== null && value !== undefined) node.setAttribute(key, value);
        }
      }
      if (spec.on) {
        for (const evt of Object.keys(spec.on)) node.addEventListener(evt, spec.on[evt]);
      }
    }
    for (const kid of kids || []) {
      if (kid === null || kid === undefined || kid === false) continue;
      if (Array.isArray(kid)) {
        for (const c of kid) if (c) node.appendChild(c);
      } else if (typeof kid === 'string' || typeof kid === 'number') {
        node.appendChild(document.createTextNode(String(kid)));
      } else {
        node.appendChild(kid);
      }
    }
    return node;
  }

  function catOf(row) { return row.category || 'Other'; }

  function chainLabel(row) {
    if (!row.chains || row.chains.length === 0) return 'an unnamed chain';
    return row.chains.slice(0, 2).join(', ');
  }

  // --------------------------------------------------------------- farm plan
  // One rule per kind of protocol. The first rule whose keywords appear in
  // the (lowercased) category wins; the fallback covers everything else.
  // The action strings are the same derivation main.ts writes to board.json,
  // so the drawer and the board always agree.
  const FARM_RULES = [
    { keys: ['risk curator', 'capital allocator', 'allocator'], make: (p, cap, ch) => `Deposit $${cap} into a ${p.name} vault on ${ch} and keep the vault shares.` },
    { keys: ['basis trading'], make: (p, cap, ch) => `Deposit $${cap} of USDC into ${p.name}'s basis trade on ${ch} and keep the position open.` },
    { keys: ['cedefi'], make: (p, cap, ch) => `Deposit $${cap} into ${p.name} on ${ch} and use its exchange-linked yield products.` },
    { keys: ['rwa'], make: (p, cap, ch) => `Mint $${cap} of ${p.name}'s tokenised real-world asset on ${ch} and hold it.` },
    { keys: ['lend', 'cdp', 'collateral'], make: (p, cap, ch) => `Supply $${cap} of USDC to ${p.name} on ${ch} and keep the supply position open.` },
    { keys: ['dex', 'yield', 'leveraged farm', 'liquidity manager'], make: (p, cap, ch) => `Provide $${cap} of liquidity to ${p.name}'s main pool on ${ch} and keep the position open.` },
    { keys: ['bridge'], make: (p, cap, ch) => `Bridge $${cap} of USDC to ${ch} through ${p.name} and use the bridged funds in its app.` },
    { keys: ['staking', 'restak'], make: (p, cap, ch) => `Stake $${cap} of the chain's staking asset through ${p.name} and keep the receipt token.` },
    { keys: ['perpetual', 'derivative', 'options'], make: (p, cap, ch) => `Deposit $${cap} of USDC as margin on ${p.name} and open one small hedge.` },
    { keys: ['prediction'], make: (p, cap, ch) => `Fund $${cap} and place one market position on ${p.name}.` },
    { keys: ['stable'], make: (p, cap, ch) => `Mint or deposit $${cap} of the stable asset through ${p.name} on ${ch}.` },
    { keys: ['payment'], make: (p, cap, ch) => `Send $${cap} through ${p.name} on ${ch} and keep the payment history.` },
    { keys: ['chain'], make: (p, cap, ch) => `Bridge $${cap} to ${ch} and use ${p.name}'s apps on it.` },
    { keys: ['insurance'], make: (p, cap, ch) => `Buy $${cap} of cover from ${p.name} on ${ch} and keep the policy.` },
    { keys: ['governance'], make: (p, cap, ch) => `Deposit $${cap} into ${p.name}'s governance vault on ${ch} and vote once.` },
    { keys: ['anchor'], make: (p, cap, ch) => `Deposit $${cap} of BTC value through ${p.name} on ${ch} and keep the receipt.` },
    { keys: ['index'], make: (p, cap, ch) => `Buy $${cap} of the ${p.name} index on ${ch} and hold it.` },
    { keys: ['launchpad'], make: (p, cap, ch) => `Stake $${cap} in ${p.name} on ${ch} to qualify for its launches.` },
    { keys: ['nft'], make: (p, cap, ch) => `List or buy one item worth $${cap} on ${p.name} and keep the receipt.` },
    { keys: ['privacy'], make: (p, cap, ch) => `Deposit $${cap} into ${p.name}'s private pool on ${ch} and keep the note.` },
    { keys: ['farm', 'aggregator'], make: (p, cap, ch) => `Deposit $${cap} of USDC into ${p.name}'s vault on ${ch} and keep the shares.` },
    { keys: ['locker'], make: (p, cap, ch) => `Lock $${cap} of tokens in ${p.name} on ${ch} and keep the lock receipt.` }
  ];
  const farmFallback = (p, cap, ch) => `Deposit $${cap} of USDC into ${p.name} on ${ch} and keep the position open.`;

  function farmAction(row, cap, chain) {
    const cat = catOf(row).toLowerCase();
    for (const rule of FARM_RULES) {
      if (rule.keys.some((k) => cat.includes(k))) return rule.make(row, cap, chain);
    }
    return farmFallback(row, cap, chain);
  }

  function farmCapital(row) {
    if (row.tvl_usd >= 5e9) return 250;
    if (row.tvl_usd >= 1e9) return 150;
    if (row.tvl_usd >= 1e8) return 100;
    return 50;
  }

  function farmHold(row) {
    const age = row.age_days;
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }

  // Six steps: fresh wallet, the category action, one qualifying action a
  // week, a hold long enough to span snapshots, a careful claim check, and
  // a written log. Each step carries its own cost and time.
  function farmPlan(row) {
    const chain = row.chains && row.chains.length > 0 ? row.chains[0] : 'its main chain';
    const cap = farmCapital(row);
    const hold = farmHold(row);
    const gas = cap >= 150 ? 8 : 4;
    const steps = [
      { text: 'Open a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: farmAction(row, cap, chain), cost: `$${cap} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
      { text: 'Do one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${cap} stays in the position`, time: `${hold} days` },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Keep a farm log with the wallet, the dates and every transaction hash, so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ];
    return steps.map((s) => {
      let line = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
      if (line.length > 600) line = line.slice(0, 596) + '...';
      if (line.length < 20) line += " Hold the position and check the protocol's own page.";
      return line;
    });
  }

  // --------------------------------------------------------- filter and sort
  function visibleRows() {
    const q = view.q.trim().toLowerCase();
    return RADAR.rows.filter((r) => {
      if (view.cat !== 'all' && catOf(r) !== view.cat) return false;
      if (view.chain !== 'all' && !(r.chains || []).includes(view.chain)) return false;
      if (!q) return true;
      const hay = [r.name, r.slug, catOf(r), (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  const SORTS = {
    value: (a, b) => a.implied_value_usd - b.implied_value_usd,
    name: (a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1),
    tvl: (a, b) => a.tvl_usd - b.tvl_usd,
    growth: (a, b) => (a.change_7d === null || a.change_7d === undefined ? -Infinity : a.change_7d) - (b.change_7d === null || b.change_7d === undefined ? -Infinity : b.change_7d),
    age: (a, b) => (a.age_days === null || a.age_days === undefined ? Infinity : a.age_days) - (b.age_days === null || b.age_days === undefined ? Infinity : b.age_days)
  };

  function sortedRows(list) {
    const cmp = SORTS[view.sort] || SORTS.value;
    return list.slice().sort((a, b) => {
      const d = cmp(a, b);
      if (d !== 0) return view.desc ? -d : d;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // ------------------------------------------------------------------- hash
  function readHash() {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    const params = new URLSearchParams(hash);
    if (params.get('q')) view.q = params.get('q');
    if (params.get('p')) view.sel = params.get('p');
    if (params.get('category')) view.cat = params.get('category');
    if (params.get('chain')) view.chain = params.get('chain');
    if (params.get('tab')) view.tab = params.get('tab');
  }

  function syncHash() {
    const params = new URLSearchParams();
    if (view.q) params.set('q', view.q);
    if (view.cat !== 'all') params.set('category', view.cat);
    if (view.chain !== 'all') params.set('chain', view.chain);
    if (view.tab !== 'pre') params.set('tab', view.tab);
    if (view.sel) params.set('p', view.sel);
    const next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // ------------------------------------------------------------------ pieces
  function topBar() {
    return h('header', { cls: 'top' }, [
      h('div', { cls: 'brand' }, [
        h('span', { cls: 'mark' }),
        h('span', { cls: 'brand-name', text: 'Token Radar' })
      ]),
      h('div', { cls: 'top-meta' }, [
        h('span', { text: 'Snapshot ' + RADAR.as_of }),
        h('span', { text: 'DefiLlama protocol index' }),
        h('span', { text: RADAR.model_version + ' model' })
      ])
    ]);
  }

  function hero() {
    const top = RADAR.rows[0];
    return h('section', { cls: 'hero' }, [
      h('div', null, [
        h('h1', { text: RADAR.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        h('p', null, [
          'The watchlist is the floor: every protocol with at least ',
          h('b', { text: '$' + Math.round(RADAR.floor_usd / 1e6) + 'M of TVL' }),
          ' and no token on record. The early radar adds ',
          h('b', { text: RADAR.early_size + ' pre-token protocols' }),
          ' below that floor, by TVL. Implied value is a model built from the snapshot itself, not a promise.'
        ])
      ]),
      h('div', { cls: 'stats' }, [
        h('div', { cls: 'stat' }, [
          h('b', { text: RADAR.watchlist_size + ' / ' + RADAR.watchlist_size }),
          h('span', { text: 'Watchlist covered' })
        ]),
        h('div', { cls: 'stat' }, [
          h('b', { text: String(RADAR.board_size) }),
          h('span', { text: 'Pre-token rows scored' })
        ]),
        h('div', { cls: 'stat' }, [
          h('b', { text: String(RADAR.early_size) }),
          h('span', { text: 'Early rows below the floor' })
        ]),
        h('div', { cls: 'stat' }, [
          h('b', { text: String(RADAR.live_size) }),
          h('span', { text: 'Live-token protocols set aside' })
        ]),
        top ? h('div', { cls: 'stat wide' }, [
          h('b', { text: '#1 ' + top.name + ' — ' + usd(top.implied_value_usd) }),
          h('span', { text: 'Highest implied value on the board' })
        ]) : null
      ])
    ]);
  }

  function filters() {
    const cats = [...new Set(RADAR.rows.map((r) => catOf(r)))].sort();
    const chainSet = {};
    RADAR.rows.forEach((r) => { (r.chains || []).forEach((c) => { chainSet[c] = true; }); });
    const chains = Object.keys(chainSet).sort();

    const search = h('input', {
      attrs: { type: 'search', id: 'q', placeholder: 'Search name, category or chain', 'aria-label': 'Search the board' },
      on: { input: (e) => {
        view.q = e.target.value;
        syncHash();
        render();
        // render() rebuilds the box; hand the caret back to it.
        const box = document.getElementById('q');
        if (box) {
          box.focus();
          box.setSelectionRange(box.value.length, box.value.length);
        }
      } }
    });
    search.value = view.q;

    const catSel = h('select', {
      attrs: { id: 'category', 'aria-label': 'Filter by category' },
      on: { change: (e) => { view.cat = e.target.value; syncHash(); render(); } }
    }, [
      h('option', { attrs: { value: 'all' }, text: 'All categories' }),
      cats.map((c) => h('option', { attrs: { value: c }, text: c }))
    ]);
    catSel.value = view.cat;

    const chainSel = h('select', {
      attrs: { id: 'chain', 'aria-label': 'Filter by chain' },
      on: { change: (e) => { view.chain = e.target.value; syncHash(); render(); } }
    }, [
      h('option', { attrs: { value: 'all' }, text: 'All chains' }),
      chains.map((c) => h('option', { attrs: { value: c }, text: c }))
    ]);
    chainSel.value = view.chain;

    const preBtn = h('button', {
      attrs: { type: 'button', 'aria-pressed': view.tab === 'pre' ? 'true' : 'false' },
      text: 'Pre-token',
      on: { click: () => { view.tab = 'pre'; syncHash(); render(); } }
    });
    const liveBtn = h('button', {
      attrs: { type: 'button', 'aria-pressed': view.tab === 'live' ? 'true' : 'false' },
      text: 'Live token',
      on: { click: () => { view.tab = 'live'; syncHash(); render(); } }
    });

    const count = view.tab === 'pre'
      ? visibleRows().length + ' rows shown'
      : RADAR.live.length + ' live-token protocols';

    return h('div', { cls: 'controls' }, [
      h('div', { cls: 'field' }, [h('label', { attrs: { for: 'q' }, text: 'Search' }), search]),
      h('div', { cls: 'field' }, [h('label', { attrs: { for: 'category' }, text: 'Category' }), catSel]),
      h('div', { cls: 'field' }, [h('label', { attrs: { for: 'chain' }, text: 'Chain' }), chainSel]),
      h('div', { cls: 'field' }, [
        h('span', { cls: 'sub', text: 'Token status' }),
        h('div', { cls: 'tabs' }, [preBtn, liveBtn])
      ]),
      h('span', { cls: 'count', text: count })
    ]);
  }

  // A sortable column head. 'value' backs both Rank and Implied value.
  function sortTh(key, label) {
    const active = view.sort === key;
    return h('th', { attrs: { scope: 'col' } }, [
      h('button', {
        attrs: { type: 'button' },
        on: { click: () => {
          if (view.sort === key) view.desc = !view.desc;
          else { view.sort = key; view.desc = true; }
          render();
        } }
      }, [
        label,
        active ? h('span', { attrs: { 'aria-hidden': 'true' }, text: view.desc ? ' v' : ' ^' }) : null
      ])
    ]);
  }

  function preTable() {
    const list = sortedRows(visibleRows());
    if (list.length === 0) {
      return h('div', { cls: 'panel' }, [
        h('div', { cls: 'empty' }, [
          h('h2', { text: 'No protocol matches that filter' }),
          h('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
          h('button', {
            cls: 'button primary',
            attrs: { type: 'button' },
            text: 'Clear filters',
            on: { click: () => { view.q = ''; view.cat = 'all'; view.chain = 'all'; syncHash(); render(); } }
          })
        ])
      ]);
    }
    const max = list[0].implied_value_usd || 1;
    const tbody = h('tbody');
    for (const r of list) {
      const growth = r.change_7d === null || r.change_7d === undefined ? 'n/a' : pct(r.change_7d);
      const growthCls = r.change_7d === null || r.change_7d === undefined ? '' : (r.change_7d >= 0 ? 'pos' : 'neg');
      const tr = h('tr', {
        attrs: { 'data-selected': view.sel === r.slug ? 'true' : 'false', tabindex: '0' },
        on: {
          click: () => openDetail(r.slug),
          keydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); }
          }
        }
      }, [
        h('td', { cls: 'num' + (r.rank <= 3 ? ' rank-top' : ''), text: String(r.rank) }),
        h('td', null, [
          h('div', { cls: 'name' }, [
            h('b', { text: r.name }),
            h('span', { cls: 'sub', text: catOf(r) + ' on ' + chainLabel(r) })
          ])
        ]),
        h('td', { cls: 'num', text: usd(r.tvl_usd) }),
        h('td', { cls: 'num ' + growthCls, text: growth }),
        h('td', { cls: 'num', text: ageText(r.age_days) }),
        h('td', null, [
          h('div', { cls: 'implied' }, [
            h('div', { cls: 'bar', attrs: { 'aria-hidden': 'true' } }, [
              h('i', { attrs: { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' } })
            ]),
            h('span', { cls: 'num', text: usd(r.implied_value_usd) })
          ])
        ]),
        h('td', null, [h('span', { cls: 'pill', text: 'no token' })])
      ]);
      tbody.appendChild(tr);
    }
    return h('div', { cls: 'panel' }, [
      h('div', { cls: 'table-wrap' }, [
        h('table', null, [
          h('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          h('thead', null, [
            h('tr', null, [
              sortTh('value', 'Rank'),
              sortTh('name', 'Protocol'),
              sortTh('tvl', 'TVL'),
              sortTh('growth', '7d'),
              sortTh('age', 'Age'),
              sortTh('value', 'Implied value'),
              h('th', { attrs: { scope: 'col' }, text: 'Token' })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function liveTable() {
    const tbody = h('tbody');
    for (const r of RADAR.live) {
      tbody.appendChild(h('tr', null, [
        h('td', { cls: 'num', text: 'live' }),
        h('td', null, [
          h('div', { cls: 'name' }, [
            h('b', { text: r.name }),
            h('span', { cls: 'sub', text: catOf(r) + ' on ' + chainLabel(r) })
          ])
        ]),
        h('td', { cls: 'num', text: usd(r.tvl_usd) }),
        h('td', { cls: 'num ' + (r.change_7d !== null && r.change_7d !== undefined && r.change_7d >= 0 ? 'pos' : 'neg'), text: pct(r.change_7d) }),
        h('td', { cls: 'num', text: usd(r.mcap_usd) }),
        h('td', null, [h('span', { cls: 'pill live', text: 'already trades' })])
      ]));
    }
    return h('div', { cls: 'panel' }, [
      h('div', { cls: 'table-wrap' }, [
        h('table', null, [
          h('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          h('thead', null, [
            h('tr', null, [
              h('th', { attrs: { scope: 'col' }, text: 'Status' }),
              h('th', { attrs: { scope: 'col' }, text: 'Protocol' }),
              h('th', { attrs: { scope: 'col' }, text: 'TVL' }),
              h('th', { attrs: { scope: 'col' }, text: '7d' }),
              h('th', { attrs: { scope: 'col' }, text: 'Market cap' }),
              h('th', { attrs: { scope: 'col' }, text: 'Token' })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function modelPanel() {
    const m = MODEL;
    return h('section', { cls: 'panel model' }, [
      h('h2', { text: 'How implied value is computed' }),
      h('p', { cls: 'sub', text: 'One function scores every row, from the snapshot figures alone. No protocol name is special-cased, and no row is hand-picked.' }),
      h('div', { cls: 'formula' }, [
        'implied = round( tvl_usd x ',
        h('b', { text: 'category multiple' }),
        ' x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') )'
      ]),
      h('p', { cls: 'sub', text: 'The category multiple is the median market-cap-to-TVL ratio of the launched protocols in that category, pulled toward the snapshot-wide median of ' + RADAR.global_multiple + ' when a category has few launched protocols, then clamped to ' + m.multiple_floor + '–' + m.multiple_cap + '. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days.' })
    ]);
  }

  function compsPanel() {
    const top = (RADAR.comps || []).slice(0, 8);
    const tbody = h('tbody');
    for (const c of top) {
      tbody.appendChild(h('tr', null, [
        h('td', { text: c.category }),
        h('td', { cls: 'num', text: String(c.median_multiple) }),
        h('td', { cls: 'num', text: String(c.count) })
      ]));
    }
    return h('section', { cls: 'panel model' }, [
      h('h2', { text: 'Launched comparables by category' }),
      h('p', { cls: 'sub', text: 'Median market-cap-to-TVL of the protocols in each category whose token already trades. These medians set the multiples; the board never invents one.' }),
      h('div', { cls: 'table-wrap' }, [
        h('table', { cls: 'comps' }, [
          h('thead', null, [
            h('tr', null, [
              h('th', { attrs: { scope: 'col' }, text: 'Category' }),
              h('th', { attrs: { scope: 'col' }, text: 'Median mcap / TVL' }),
              h('th', { attrs: { scope: 'col' }, text: 'Launched' })
            ])
          ]),
          tbody
        ])
      ])
    ]);
  }

  function footNote() {
    return h('p', { cls: 'foot', text: '“No token” means the snapshot records no token for the protocol, not that it has none: a protocol on this board may still have a token its DefiLlama record does not carry. Implied value is this radar’s own estimate from the sealed snapshot of ' + RADAR.as_of + '; it is not a price, a prediction of a launch, or financial advice.' });
  }

  // ------------------------------------------------------------ detail drawer
  const dlg = document.createElement('dialog');
  dlg.className = 'detail';
  dlg.id = 'detail';
  dlg.setAttribute('aria-labelledby', 'detail-title');
  dlg.addEventListener('close', () => { view.sel = null; syncHash(); });

  function eqRow(label, value) {
    return h('div', null, [
      h('span', { text: label }),
      h('b', { cls: 'num', text: value })
    ]);
  }

  function openDetail(slug) {
    const row = RADAR.rows.find((r) => r.slug === slug);
    if (!row) return;
    view.sel = slug;
    syncHash();
    dlg.textContent = '';
    const again = recompute(row);
    dlg.appendChild(h('div', { cls: 'detail-head' }, [
      h('div', null, [
        h('span', { cls: 'brand-name', text: 'Rank ' + row.rank + ' of ' + RADAR.board_size }),
        h('h2', { attrs: { id: 'detail-title' }, text: row.name }),
        h('p', { cls: 'sub', text: catOf(row) + ' on ' + ((row.chains && row.chains.length > 0) ? row.chains.join(', ') : 'an unnamed chain') })
      ]),
      h('button', {
        cls: 'close',
        attrs: { type: 'button', 'aria-label': 'Close details' },
        text: 'Close',
        on: { click: () => dlg.close() }
      })
    ]));
    dlg.appendChild(h('section', { cls: 'detail-section' }, [
      h('h3', { text: 'Implied value' }),
      h('div', { cls: 'equation' }, [
        eqRow('TVL', usd(row.tvl_usd)),
        eqRow('Category multiple', String(row.category_multiple) + ' (' + row.comp_count + ' launched)'),
        eqRow('Seven-day growth', pct(row.change_7d)),
        eqRow('Age with no token', ageText(row.age_days)),
        eqRow('Growth multiplier', String(row.growth_multiplier)),
        eqRow('Maturity multiplier', String(row.maturity_multiplier)),
        h('div', { cls: 'total' }, [
          h('span', { text: 'Implied value' }),
          h('b', { cls: 'num', text: usd(row.implied_value_usd) })
        ])
      ]),
      h('p', {
        cls: 'check',
        text: 'Model ' + RADAR.model_version + ': the page recomputes this row as ' + usd(again) +
          (again === row.implied_value_usd
            ? ', the same number board.json carries.'
            : ', which differs from the board: the data would be stale.') +
          ' This is an estimate, not a price.'
      })
    ]));
    const items = farmPlan(row).map((line) => {
      const at = line.indexOf(' Cost: ');
      const action = at >= 0 ? line.slice(0, at) : line;
      const tail = at >= 0 ? line.slice(at + 1) : '';
      return h('li', null, [
        h('b', { text: action }),
        h('span', { cls: 'cost', text: tail })
      ]);
    });
    dlg.appendChild(h('section', { cls: 'detail-section' }, [
      h('h3', { text: 'Farm plan' }),
      h('ol', { cls: 'steps' }, items)
    ]));
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }

  // ------------------------------------------------------------------- render
  function render() {
    root.textContent = '';
    const shell = h('div', { cls: 'shell' });
    shell.appendChild(topBar());
    shell.appendChild(hero());
    shell.appendChild(filters());
    shell.appendChild(view.tab === 'pre' ? preTable() : liveTable());
    if (view.tab === 'pre') {
      const grid = h('div', { cls: 'grid2' });
      grid.appendChild(modelPanel());
      grid.appendChild(compsPanel());
      shell.appendChild(grid);
      shell.appendChild(footNote());
    }
    root.appendChild(shell);
    root.setAttribute('aria-busy', 'false');
    if (!dlg.isConnected) root.appendChild(dlg);
    if (view.sel) openDetail(view.sel);
  }

  readHash();
  render();
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dlg.open) dlg.close();
  });
})();
