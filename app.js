(() => {
  const { items: ITEMS, recipes: RECIPES } = window.AF_DATA;
  const WIKI = 'https://abioticfactor.wiki.gg/wiki/';
  const $ = (s) => document.querySelector(s);

  // ---------- state ----------
  const state = {
    queue: [],                 // [{name, qty}]
    recipeChoice: {},          // item -> recipe index
    owned: new Set(),          // items the player already has (stop expanding)
    collapsed: new Set(),      // node paths collapsed in tree
    spoiler: 99,               // max visible tier (99 = off)
    lookup: null,              // ingredient shown in the lookup panel
  };
  try { const t = +localStorage.getItem('af_spoiler'); if (t) state.spoiler = t; } catch (e) { }

  // ---------- helpers ----------
  const wikiUrl = (name) => WIKI + encodeURIComponent((ITEMS[name]?.page || name).replace(/ /g, '_'));
  const iconUrl = (name) => {
    const it = ITEMS[name];
    if (!it) return null;
    if (it.icon) return it.icon;  // bundled in icons/ by build_data.py
    return it.image ? WIKI + 'Special:FilePath/' + encodeURIComponent(it.image.replace(/ /g, '_')) : null;
  };
  const isCraftable = (name) => !!RECIPES[name];
  const recipeFor = (name) => {
    const list = RECIPES[name];
    if (!list) return null;
    return list[Math.min(state.recipeChoice[name] || 0, list.length - 1)];
  };
  const fmt = (n) => Number.isInteger(n) ? String(n) : n.toFixed(2);
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function iconHtml(name) {
    const u = iconUrl(name);
    return u
      ? `<img class="icon" src="${u}" alt="" loading="lazy" onerror="this.outerHTML='<span class=&quot;icon missing&quot;>?</span>'">`
      : `<span class="icon missing">?</span>`;
  }
  function linkHtml(name) {
    return `<a href="${wikiUrl(name)}" target="_blank" rel="noopener" title="Open ${esc(name)} on the wiki">${esc(name)}</a>`;
  }

  // ---------- spoiler shield ----------
  // The wiki has no item->area data, but in-game gear tiers 1-7 track sector
  // progression, so stages are labeled with the sector each tier belongs to.
  // Untiered items inherit the earliest tier reachable through their recipes.
  const STAGES = [
    [1, 'Office Sector'], [2, 'Manufacturing West'], [3, 'Cascade Laboratories'],
    [4, 'Security Sector'], [5, 'Hydroplant'], [6, 'Reactors & Residence'],
    [7, 'Far Garden / Endgame'],
  ];
  const effCache = new Map();
  function effTier(name, stack = new Set()) {
    if (effCache.has(name)) return effCache.get(name);
    const own = ITEMS[name]?.tier || 0;
    if (stack.has(name)) return own;
    stack.add(name);
    let eff = own;
    const list = RECIPES[name];
    if (list) {
      const via = Math.min(...list.map((r) => Math.max(0, ...r.ingredients.map(([i]) => effTier(i, stack)))));
      eff = Math.max(own, via);
    }
    stack.delete(name);
    effCache.set(name, eff);
    return eff;
  }
  const visible = (name) => effTier(name) <= state.spoiler;

  // ---------- reverse index (ingredient -> recipes using it) ----------
  const USES = {};
  for (const [res, list] of Object.entries(RECIPES)) {
    list.forEach((r, ri) => r.ingredients.forEach(([ing, amt]) =>
      (USES[ing] ||= []).push({ result: res, ri, amt, recipe: r })));
  }

  // ---------- core calculation ----------
  // Builds a tree node: {name, need, crafts, recipe, children, raw, owned, cycle}
  function expand(name, need, path) {
    const node = { name, need, children: [], path: [...path, name].join('>') };
    const recipe = recipeFor(name);
    if (state.owned.has(name)) { node.owned = true; return node; }
    if (!recipe) { node.raw = true; return node; }
    if (path.includes(name)) { node.cycle = true; return node; }
    node.recipe = recipe;
    node.crafts = Math.ceil(need / recipe.amount);
    node.produced = node.crafts * recipe.amount;
    for (const [ing, amt] of recipe.ingredients) {
      node.children.push(expand(ing, amt * node.crafts, [...path, name]));
    }
    return node;
  }

  function aggregate(roots) {
    const raw = new Map(), owned = new Map(), steps = new Map();
    const walk = (n) => {
      if (n.raw || n.cycle) { raw.set(n.name, (raw.get(n.name) || 0) + n.need); return; }
      if (n.owned) { owned.set(n.name, (owned.get(n.name) || 0) + n.need); return; }
      const s = steps.get(n.name) || { name: n.name, need: 0, station: n.recipe.station, amount: n.recipe.amount, depth: 0 };
      s.need += n.need;
      s.depth = Math.max(s.depth, n.path.split('>').length);
      steps.set(n.name, s);
      n.children.forEach(walk);
    };
    roots.forEach(walk);
    for (const s of steps.values()) s.crafts = Math.ceil(s.need / s.amount);
    return { raw, owned, steps };
  }

  // ---------- rendering ----------
  function renderQueue() {
    const q = $('#queue');
    q.innerHTML = state.queue.map((e, i) => `
      <div class="chip">${iconHtml(e.name)}<span>${linkHtml(e.name)}</span>
        <input type="number" min="1" value="${e.qty}" data-i="${i}" class="chip-qty">
        <span class="x" data-i="${i}" title="Remove">✕</span></div>`).join('');
    q.querySelectorAll('.chip-qty').forEach((el) => el.addEventListener('change', (ev) => {
      state.queue[+ev.target.dataset.i].qty = Math.max(1, +ev.target.value || 1); render();
    }));
    q.querySelectorAll('.x').forEach((el) => el.addEventListener('click', (ev) => {
      state.queue.splice(+ev.target.dataset.i, 1); render();
    }));
  }

  function renderNode(n) {
    const hasKids = n.children.length > 0;
    const collapsed = state.collapsed.has(n.path);
    const tog = hasKids
      ? `<span class="tog" data-path="${esc(n.path)}">${collapsed ? '+' : '−'}</span>`
      : `<span class="tog leaf">·</span>`;
    let badges = '';
    if (n.raw) badges = `<span class="badge raw">Raw</span>`;
    else if (n.cycle) badges = `<span class="badge cycle">Cyclic – treated as raw</span>`;
    else if (n.owned) badges = `<span class="badge crafts">Owned</span>`;
    else {
      badges = `<span class="badge station">${esc(n.recipe.station)}</span>` +
        `<span class="badge crafts">×${n.crafts} craft${n.crafts > 1 ? 's' : ''}${n.produced > n.need ? ` (+${fmt(n.produced - n.need)} extra)` : ''}</span>`;
    }
    const alts = RECIPES[n.name] && RECIPES[n.name].length > 1 && !n.owned
      ? `<select class="alt" data-item="${esc(n.name)}" title="Alternate recipes">${RECIPES[n.name].map((r, i) => {
        const gated = Math.max(0, ...r.ingredients.map(([a]) => effTier(a))) > state.spoiler;
        const label = gated && i !== (state.recipeChoice[n.name] || 0)
          ? '(hidden by spoiler shield)'
          : r.ingredients.map(([a, b]) => `${b} ${a}`).join(', ');
        return `<option value="${i}" ${i === (state.recipeChoice[n.name] || 0) ? 'selected' : ''}>Recipe ${i + 1}: ${esc(label)}</option>`;
      }).join('')}</select>`
      : '';
    const own = isCraftable(n.name)
      ? `<label class="own" title="Already have this — don't expand"><input type="checkbox" data-own="${esc(n.name)}" ${n.owned ? 'checked' : ''}> have</label>`
      : '';
    const kids = hasKids && !collapsed ? n.children.map(renderNode).join('') : '';
    return `<div class="node"><div class="row ${n.raw ? 'raw' : ''} ${n.owned ? 'owned' : ''}">
      ${tog}<span class="amt">${fmt(n.need)}×</span>${iconHtml(n.name)}<span class="name">${linkHtml(n.name)}</span>${alts}${badges}${own}
    </div>${kids}</div>`;
  }

  function renderUses() {
    const box = $('#uses'), input = $('#ing-search');
    const name = state.lookup;
    if (!name) { box.innerHTML = `<div class="empty"><span>—</span></div>`; return; }
    if (input.value !== name) input.value = name;
    const all = USES[name] || [];
    const shown = all.filter((u) => visible(u.result));
    const hidden = all.length - shown.length;
    box.innerHTML = (shown.map((u) => {
      const multi = RECIPES[u.result].length > 1 ? `<span class="badge crafts" title="Alternate recipe">R${u.ri + 1}</span>` : '';
      return `<div class="row"><span class="amt">${u.amt}×</span>${iconHtml(u.result)}
        <span class="name">${linkHtml(u.result)}${u.recipe.amount > 1 ? ` <span class="dim">(makes ${u.recipe.amount})</span>` : ''}</span>
        ${multi}<span class="badge station">${esc(u.recipe.station)}</span>
        <button class="btn small" data-add="${esc(u.result)}" data-ri="${u.ri}" title="Add to requisition">+</button></div>`;
    }).join('') || `<div class="empty"><span>No recipes use this item${hidden ? ' at this spoiler level' : ''}.</span></div>`)
      + (hidden ? `<div class="note">${hidden} recipe${hidden > 1 ? 's' : ''} hidden by spoiler shield</div>` : '');
    box.querySelectorAll('[data-add]').forEach((el) => el.addEventListener('click', () => {
      const n = el.dataset.add;
      state.recipeChoice[n] = +el.dataset.ri;
      const ex = state.queue.find((e) => e.name === n);
      ex ? (ex.qty += 1) : state.queue.push({ name: n, qty: 1 });
      render();
    }));
  }

  function render() {
    renderQueue();
    renderUses();
    const tree = $('#tree'), rawEl = $('#raw'), stepsEl = $('#steps');
    if (!state.queue.length) {
      tree.innerHTML = `<div class="empty">NO SCHEMATIC SELECTED<br><span>Awaiting requisition input…</span></div>`;
      rawEl.innerHTML = stepsEl.innerHTML = `<div class="empty"><span>—</span></div>`;
      return;
    }
    const roots = state.queue.map((e) => expand(e.name, e.qty, []));
    tree.innerHTML = roots.map(renderNode).join('');

    const { raw, owned, steps } = aggregate(roots);
    const sorted = (m) => [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    rawEl.innerHTML = (sorted(raw).map(([name, v]) =>
      `<div class="row raw"><span class="amt">${fmt(v)}×</span>${iconHtml(name)}<span class="name">${linkHtml(name)}</span><button class="uses-btn" data-uses="${esc(name)}" title="Show recipes using ${esc(name)}">⌕</button></div>`).join('') +
      sorted(owned).map(([name, v]) =>
      `<div class="row owned"><span class="amt">${fmt(v)}×</span>${iconHtml(name)}<span class="name">${linkHtml(name)}</span><span class="badge crafts">Owned</span></div>`).join('')
    ) || `<div class="empty"><span>—</span></div>`;

    const byStation = {};
    for (const s of steps.values()) (byStation[s.station] ||= []).push(s);
    stepsEl.innerHTML = Object.keys(byStation).sort().map((st) => `
      <div class="station-head">${esc(st)}</div>` +
      byStation[st].sort((a, b) => b.depth - a.depth || a.name.localeCompare(b.name)).map((s) =>
        `<div class="row"><span class="amt">${fmt(s.need)}×</span>${iconHtml(s.name)}<span class="name">${linkHtml(s.name)}</span><span class="badge crafts">×${s.crafts} craft${s.crafts > 1 ? 's' : ''}</span></div>`).join('')
    ).join('');

    // wire tree controls
    tree.querySelectorAll('.tog[data-path]').forEach((el) => el.addEventListener('click', () => {
      const p = el.dataset.path; state.collapsed.has(p) ? state.collapsed.delete(p) : state.collapsed.add(p); render();
    }));
    tree.querySelectorAll('.alt').forEach((el) => el.addEventListener('change', () => {
      state.recipeChoice[el.dataset.item] = +el.value; render();
    }));
    tree.querySelectorAll('[data-own]').forEach((el) => el.addEventListener('change', () => {
      el.checked ? state.owned.add(el.dataset.own) : state.owned.delete(el.dataset.own); render();
    }));
    rawEl.querySelectorAll('[data-uses]').forEach((el) => el.addEventListener('click', () => {
      state.lookup = el.dataset.uses; renderUses();
      $('#ing-search').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }

  // ---------- suggestion dropdowns (shared by both search boxes) ----------
  function attachSuggest(input, listEl, pool, onPick, emptyMsg) {
    let active = -1, matches = [];
    const show = () => {
      const q = input.value.trim().toLowerCase();
      if (!q) { listEl.classList.add('hidden'); return; }
      const starts = pool().filter((n) => n.toLowerCase().startsWith(q));
      const contains = pool().filter((n) => !n.toLowerCase().startsWith(q) && n.toLowerCase().includes(q));
      const gated = state.spoiler < 99
        ? [...starts, ...contains].filter((n) => !visible(n)).length : 0;
      matches = [...starts, ...contains].filter(visible).slice(0, 30);
      active = matches.length ? 0 : -1;
      listEl.innerHTML = (matches.map((n, i) =>
        `<li data-i="${i}" class="${i === active ? 'active' : ''}">${iconHtml(n)}<span>${esc(n)}</span><span class="cat">${esc(ITEMS[n]?.category || '')}</span></li>`).join('')
        || `<li><span class="cat">${emptyMsg}</span></li>`)
        + (gated ? `<li class="note">${gated} hidden by spoiler shield</li>` : '');
      listEl.classList.remove('hidden');
      listEl.querySelectorAll('li[data-i]').forEach((li) => li.addEventListener('mousedown', (e) => { e.preventDefault(); done(matches[+li.dataset.i]); }));
    };
    const done = (name) => { if (!name) return; listEl.classList.add('hidden'); onPick(name); };
    input.addEventListener('input', show);
    input.addEventListener('focus', show);
    input.addEventListener('blur', () => setTimeout(() => listEl.classList.add('hidden'), 150));
    input.addEventListener('keydown', (e) => {
      const exact = () => pool().find((n) => visible(n) && n.toLowerCase() === input.value.trim().toLowerCase());
      if (listEl.classList.contains('hidden') || !matches.length) { if (e.key === 'Enter') done(exact()); return; }
      if (e.key === 'ArrowDown') { active = (active + 1) % matches.length; e.preventDefault(); }
      else if (e.key === 'ArrowUp') { active = (active - 1 + matches.length) % matches.length; e.preventDefault(); }
      else if (e.key === 'Enter') { e.preventDefault(); done(matches[active]); return; }
      else if (e.key === 'Escape') { listEl.classList.add('hidden'); return; }
      else return;
      listEl.querySelectorAll('li[data-i]').forEach((li, i) => li.classList.toggle('active', i === active));
      listEl.querySelector('li.active')?.scrollIntoView({ block: 'nearest' });
    });
    return { current: () => matches[active] };
  }

  const CRAFTABLE = Object.keys(RECIPES).sort();
  const INGREDIENTS = Object.keys(USES).sort();

  const mainSug = attachSuggest($('#search'), $('#suggest'), () => CRAFTABLE, (name) => {
    const qty = Math.max(1, +$('#qty').value || 1);
    const ex = state.queue.find((e) => e.name === name);
    ex ? (ex.qty += qty) : state.queue.push({ name, qty });
    $('#search').value = ''; render();
  }, 'No craftable item matches');

  attachSuggest($('#ing-search'), $('#ing-suggest'), () => INGREDIENTS, (name) => {
    state.lookup = name; renderUses();
  }, 'No ingredient matches');
  $('#ing-search').addEventListener('input', () => { if (!$('#ing-search').value.trim()) { state.lookup = null; renderUses(); } });

  $('#add').addEventListener('click', () => {
    const name = mainSug.current() || CRAFTABLE.find((n) => visible(n) && n.toLowerCase() === $('#search').value.trim().toLowerCase());
    if (!name) return;
    const qty = Math.max(1, +$('#qty').value || 1);
    const ex = state.queue.find((e) => e.name === name);
    ex ? (ex.qty += qty) : state.queue.push({ name, qty });
    $('#search').value = ''; render();
  });
  $('#expand-all').addEventListener('click', () => { state.collapsed.clear(); render(); });
  $('#collapse-all').addEventListener('click', () => {
    const walk = (n) => { if (n.children.length) { state.collapsed.add(n.path); n.children.forEach(walk); } };
    state.queue.map((e) => expand(e.name, e.qty, [])).forEach((r) => r.children.forEach(walk));
    render();
  });

  // ---------- spoiler shield control ----------
  const spoilerSel = $('#spoiler');
  spoilerSel.innerHTML = `<option value="99">OFF — show everything</option>` +
    STAGES.map(([t, label]) => `<option value="${t}">Up to ${esc(label)} (Tier ${t})</option>`).join('');
  spoilerSel.value = String(state.spoiler);
  if (spoilerSel.value !== String(state.spoiler)) { state.spoiler = 99; spoilerSel.value = '99'; }
  spoilerSel.addEventListener('change', () => {
    state.spoiler = +spoilerSel.value;
    try { localStorage.setItem('af_spoiler', spoilerSel.value); } catch (e) { }
    updateCount(); render();
  });
  function updateCount() {
    const n = CRAFTABLE.filter(visible).length;
    $('#stat-count').textContent = n < CRAFTABLE.length ? `${n}/${CRAFTABLE.length}` : String(CRAFTABLE.length);
  }

  // ---------- URL state (shareable) ----------
  const params = new URLSearchParams(location.search);
  if (params.get('q')) {
    params.get('q').split('|').forEach((p) => { const [n, q] = p.split('*'); if (RECIPES[n]) state.queue.push({ name: n, qty: +q || 1 }); });
  }
  const origRender = render;
  render = function () { origRender(); history.replaceState(null, '', state.queue.length ? '?q=' + encodeURIComponent(state.queue.map((e) => `${e.name}*${e.qty}`).join('|')) : location.pathname); };

  updateCount();
  render();
})();
