# Design quality bar

The owner set this rule on 2026-10-15: the landing page rebuilt in PR #171 is the **minimum standard** for every future visual change to Uncoil. New design work must match it or beat it. Anything that looks plainer, flatter, more generic or less polished than that page is not acceptable and must not be proposed or merged.

## The benchmark

The previous benchmark, the PR #171 landing page in `src/components/marketing/landing/`, stays viewable at `/classic` for comparison.

The reference implementation is the homepage in `src/components/marketing/home/` (the sign-in and sign-up pages share its pixel grid and sprites), plus the Dissolve logo (`src/components/brand/uncoil-mark.tsx`, `scripts/generate-logo.py`, `public/logos/dissolve/`). Before starting any design work, open that page locally, scroll the whole thing on desktop and phone, and compare your work against it side by side.

What makes it the bar:

- **Built from zero, not a reskin.** Reworking the old layout with new colors was rejected as "just a remake". New directions start from a blank page.
- **Image-led.** Every section carries real visuals: dithered procedural artwork (`scripts/generate-landing-art.py`), product-like UI, diagrams. No section is just a heading over a paragraph.
- **Motion with a purpose.** Scroll-driven sticky sections, clip-path reveals, a trace waterfall that plays as you scroll, a before/after slider that moves on its own. Motion explains the product; it is never decoration for its own sake.
- **One coherent visual language.** The pixel/dither style runs through the logo, the art, the timeline bars and the favicon. New elements reuse that language instead of inventing a new one.
- **Strict brand rules.** Three colors only (`#eceae3`, `#090909`, `#f4d44d`/`#fff4b5`), plus red `#ff4d3d` for the single failed step in the homepage story and nowhere else, 0px radius, Geist Pixel Square / Geist Mono / Geist Sans. Text must stay readable: no yellow text on cream.
- **Finished details.** Works at phone width with no horizontal scroll, respects reduced motion, has no blocked clicks or overlapping elements, and passes lint and typecheck on changed files.

## Rules for every agent

1. Read this file before any design, marketing, landing, logo, dashboard-styling or visual task.
2. Aim to surpass the benchmark, not to reach "good enough". If a draft is not clearly at the benchmark's level, keep working before showing it.
3. Show the owner screenshots or a short video next to the preview link, and get explicit approval before merging (see the design exploration workflow in `AGENTS.md`).
4. Never replace or water down benchmark work (the landing page, the Dissolve logo) without the owner explicitly asking for it.
5. When a new design is approved as better than the current benchmark, update this file to point at it so the bar only ever goes up.

## The design language (December 2026 homepage)

The redesigned homepage in `src/components/marketing/home/` is the current bar. Build every new page and section from its parts, in this order of preference: reuse a part, extend a part, and only then add a new one that follows these rules.

**Grounds**
- Light sections sit on cream paper with a faint drafting grid and print marks (`PaperGround` in `paper.tsx`). Dark sections use the same grid in cream on near-black (`INK_GRID`, `InkMarks`). Grids carry `data-doc-grid` so `DocAlign` keeps them on one page-wide lattice; never use `background-attachment: fixed`.
- Paper texture stays subtle. No text, logs or code used as texture.

**Joins between sections**
- No borders or rules between sections. A dark part meets the next one through the pixel fade band (`Band` / `DarkField` in `rounds/dark-field.tsx`): square cells, thick at the edge and thinning inward with a ragged inner edge.
- Where a band crosses a join it uses `at="mid"`, thick on the join and thinning both ways. A band never ends on a flat line, top or bottom.
- Product pictures sit in front of bands, never behind them (check stacking contexts across section wrappers).
- The melt/dissolve seam is a highlight; use it sparingly.

**Type**
- Headlines: Geist Pixel, two lines, the second line dimmed (40-45% of the text colour). A yellow full stop may end the first line.
- Labels: Geist Mono, 10-11px, uppercase, wide tracking (`LABEL` in `ui.ts`). Prose: Geist Sans (`BODY`).

**Pictures**
- Real product screens, cropped to the part that answers the question (`Shot` in `rounds/shot.tsx`), with the relevant area framed in yellow (`mark`).
- Hung with a hard yellow offset shadow (8-10px, no blur) and a thin cream or ink border.

**Buttons and calls to action**
- One primary (yellow, hard offset shadow) and one secondary (outlined) from `primary()` / `secondary()` in `ui.ts`. The setup prompt is the usual secondary.
- A call to action is a choice or an action, not a lecture: short headline, one line, buttons. The homepage closing asks which agent you run and names it on the button.
- Do not repeat a closing that was already rejected: no step-tile run strips, no "click the square" mini games, no blurry glow fields.

**Motion**
- Purposeful and calm. Scenes play once when they come into view; never on every hover and never on a loop that keeps restarting what the reader is reading.
- Respect reduced motion (`useCalm`).

**Colour**
- `#090909`, `#eceae3`, `#f4d44d` only (plus the single red exception above). Yellow is for accents (marks, shadows, a full stop, a single cell), never for body text.
