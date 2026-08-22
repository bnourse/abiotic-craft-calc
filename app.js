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
  };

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
      ? `<select class="alt" data-item="${esc(n.name)}" title="Alternate recipes">${RECIPES[n.name].map((r, i) =>
        `<option value="${i}" ${i === (state.recipeChoice[n.name] || 0) ? 'selected' : ''}>Recipe ${i + 1}: ${esc(r.ingredients.map(([a, b]) => `${b} ${a}`).join(', '))}</option>`).join('')}</select>`
      : '';
    const own = isCraftable(n.name)
      ? `<label class="own" title="Already have this — don't expand"><input type="checkbox" data-own="${esc(n.name)}" ${n.owned ? 'checked' : ''}> have</label>`
      : '';
    const kids = hasKids && !collapsed ? n.children.map(renderNode).join('') : '';
    return `<div class="node"><div class="row ${n.raw ? 'raw' : ''} ${n.owned ? 'owned' : ''}">
      ${tog}<span class="amt">${fmt(n.need)}×</span>${iconHtml(n.name)}<span class="name">${linkHtml(n.name)}</span>${alts}${badges}${own}
    </div>${kids}</div>`;
  }

  function render() {
    renderQueue();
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
      `<div class="row raw"><span class="amt">${fmt(v)}×</span>${iconHtml(name)}<span class="name">${linkHtml(name)}</span></div>`).join('') +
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
  }

  // ---------- search ----------
  const CRAFTABLE = Object.keys(RECIPES).sort();
  const search = $('#search'), suggest = $('#suggest');
  let active = -1, matches = [];

  function showSuggest() {
    const q = search.value.trim().toLowerCase();
    if (!q) { suggest.classList.add('hidden'); return; }
    const starts = CRAFTABLE.filter((n) => n.toLowerCase().startsWith(q));
    const contains = CRAFTABLE.filter((n) => !n.toLowerCase().startsWith(q) && n.toLowerCase().includes(q));
    matches = [...starts, ...contains].slice(0, 30);
    active = matches.length ? 0 : -1;
    suggest.innerHTML = matches.map((n, i) =>
      `<li data-i="${i}" class="${i === active ? 'active' : ''}">${iconHtml(n)}<span>${esc(n)}</span><span class="cat">${esc(ITEMS[n]?.category || '')}</span></li>`).join('')
      || `<li><span class="cat">No craftable item matches</span></li>`;
    suggest.classList.remove('hidden');
    suggest.querySelectorAll('li[data-i]').forEach((li) => li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(matches[+li.dataset.i]); }));
  }
  function pick(name) {
    if (!name) return;
    const qty = Math.max(1, +$('#qty').value || 1);
    const ex = state.queue.find((e) => e.name === name);
    ex ? (ex.qty += qty) : state.queue.push({ name, qty });
    search.value = ''; suggest.classList.add('hidden'); render();
  }
  search.addEventListener('input', showSuggest);
  search.addEventListener('focus', showSuggest);
  search.addEventListener('blur', () => setTimeout(() => suggest.classList.add('hidden'), 150));
  search.addEventListener('keydown', (e) => {
    if (suggest.classList.contains('hidden') || !matches.length) { if (e.key === 'Enter') pick(CRAFTABLE.find((n) => n.toLowerCase() === search.value.trim().toLowerCase())); return; }
    if (e.key === 'ArrowDown') { active = (active + 1) % matches.length; e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = (active - 1 + matches.length) % matches.length; e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(matches[active]); return; }
    else if (e.key === 'Escape') { suggest.classList.add('hidden'); return; }
    else return;
    suggest.querySelectorAll('li').forEach((li, i) => li.classList.toggle('active', i === active));
    suggest.querySelector('li.active')?.scrollIntoView({ block: 'nearest' });
  });
  $('#add').addEventListener('click', () => pick(matches[active] || CRAFTABLE.find((n) => n.toLowerCase() === search.value.trim().toLowerCase())));
  $('#expand-all').addEventListener('click', () => { state.collapsed.clear(); render(); });
  $('#collapse-all').addEventListener('click', () => {
    const walk = (n) => { if (n.children.length) { state.collapsed.add(n.path); n.children.forEach(walk); } };
    state.queue.map((e) => expand(e.name, e.qty, [])).forEach((r) => r.children.forEach(walk));
    render();
  });

  // ---------- URL state (shareable) ----------
  const params = new URLSearchParams(location.search);
  if (params.get('q')) {
    params.get('q').split('|').forEach((p) => { const [n, q] = p.split('*'); if (RECIPES[n]) state.queue.push({ name: n, qty: +q || 1 }); });
  }
  const origRender = render;
  render = function () { origRender(); history.replaceState(null, '', state.queue.length ? '?q=' + encodeURIComponent(state.queue.map((e) => `${e.name}*${e.qty}`).join('|')) : location.pathname); };

  $('#stat-count').textContent = CRAFTABLE.length;
  render();
})();
