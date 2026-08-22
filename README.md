# GATE Fabrication Planner — Abiotic Factor Crafting Calculator

Single-page, dependency-free crafting calculator for Abiotic Factor.

- Resolves multi-level recipes (e.g. Hardlight Shield -> Charge Shield -> Projection Matrix -> ...) down to non-craftable resources
- Aggregated raw-material totals and per-station crafting steps (ordered bottom-up)
- Alternate recipe selector for items with more than one recipe
- "have" checkbox to mark an intermediate as owned and stop expanding it
- Batch planning (multiple items / quantities), shareable URL state (`?q=Item*qty|Item*qty`)
- Every item links to its page on https://abioticfactor.wiki.gg/ for sourcing; item icons are bundled in `icons/`

## Run
Open `index.html` directly, or serve the folder: `python -m http.server 8765 --directory abiotic-calc`

## Refresh data
`python build_data.py` pulls the `Recipes` and `Items` Cargo tables from the wiki API and regenerates `data.js`, and downloads any missing item icons into `icons/`.

Data (c) abioticfactor.wiki.gg contributors (CC BY-SA). Abiotic Factor (c) Deep Field Games. Unofficial fan tool.
