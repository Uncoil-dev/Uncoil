---
name: uncoil-design-rules
description: Uncoil design guardrails and playbooks. Use before writing any UI, page, visual, diagram or slide code, and for UI audits, diagrams, HTML decks or layouts built from a brief or URL.
---

# Uncoil design rules

Read `docs/design-quality-bar.md` and `docs/dashboard-page-standard.md` too. The landing page from PR #171 is the minimum bar.

## Scope (first)
- Do only what was asked. Keep the existing working structure, routes and components.
- Before adding a screen, section, tab, modal or component that was not asked for, stop and say so in one line. Build it only after a yes.
- Plan the page first: list its sections, each with the one visitor question it answers, no two the same. Get an OK, then build one section at a time.
- Small PRs, one task each, under about 200 changed lines.

## Look
- Colors: black `#090909`, cream `#eceae3`, yellow `#f4d44d`/`#fff4b5`. Yellow is an accent only, never body text. Red `#ff4d3d` only for the single failed step on the homepage. No gradients, no blue, no rainbow.
- 0px radius. No card-in-card, no shadow stacks, no glassmorphism.
- Type: sans for body text. Geist Mono for UI and data. The pixel font only in the hero and the closing section.
- One focal point per screen. Few boxes, few tags, few labels. Short lists.
- Explain each point with a picture or a real product visual, not a paragraph.
- Pixel scenes: label every thing in them in plain words. Reuse the shared grid and sprites in `src/components/marketing/home/`; do not paste the robot-on-night-path scene onto other pages.
- No dotted or dithered "christmas" borders between sections. Join sections on a plain hard edge.
- Logo is the Dissolve pixel bar. Never redraw it.
- Never name inspiration sites or brands in code, comments, branches, files, commits or PR text.

## Sections (one cohesive pattern for every page)
Why: the calm, readable product sites all do the same few things. Copy the habits, never their look or text.
- **One doubt per section.** Order the page from cheapest doubt to costliest: what is it, who uses it, show me, how does it fit my stack, can I leave or own my data, is it safe, price, FAQ, go. No two sections answer the same thing.
- **A section is about one screen.** 550-900px tall at 1440px wide. Heading (max ~8 words), one paragraph of 2-3 sentences (max ~35 words, 17-18px, full contrast, ~520px wide), one picture, one link. Bigger pictures need less text, never more.
- **One heading size.** Every section heading is the same sans size (about 44px, 28px on phone). Only the hero and the closing line go bigger and use the pixel font. Headings can be questions in the buyer's own words.
- **The picture is the proof.** Show the real product (trace, cause card, cost chart, alert) or a clearly labelled pixel scene made from the shared grid. The picture covers at least half the section. Never a decoration with no point.
- **One frame for every picture:** 2px cream box, hard offset shadow, 0 radius, same padding. Layout may change section to section (side by side, tabs, grid of 3-4 cells, table, big number, copy-box); the frame, type and spacing never do.
- **Yellow is a highlighter.** On one or two key words of a heading, on the one primary button, on the one thing to look at. Never a fill behind body text, never more than one yellow thing per screen.
- **Hand-offs are quiet.** Same dark background top to bottom, about 120px of space between sections, a plain hard edge. The next heading answers the question the last picture raised. No dividers, ornaments or scenes between sections.
- **Mono is for data.** Geist Mono only inside pictures, code and one small label at most per section. Body text is always sans.
- **Calm motion.** One thing moves per screen. Sections fade in and rise a few pixels. Honour reduced motion.
- **Self-test before a section ships:** can a stranger say its one point in five seconds? Is the picture bigger than the text? Is there only one yellow thing? Does it look like the section above it? If any answer is no, fix it first.

## Tools (vendored in the private notes repo; use if present)
- `impeccable`: shape, critique, audit, polish. Its output is advice, not permission to grow scope.
- `ui-ux-pro-max`: use for accessibility, spacing, type scale, chart and UX checks. Ignore its palettes and style picks; the brand colors above win.
- `diagram-design` and `archify`: diagrams.

## Playbook: audit and tighten an existing UI
1. State the target (one page or component) and what must not change.
2. Screenshot it at 1440px desktop and 390px phone before touching anything.
3. Audit against the rules above and `impeccable` audit. List findings ranked, max 10.
4. Fix only the top findings that stay inside the target. No new sections or components.
5. Screenshot again, same sizes, and put before and after side by side.
6. Visible changes go to a draft PR with a preview and wait for a "yes" in chat with desktop screenshots.

## Playbook: diagrams
1. Say what the reader should understand in one sentence; that is the title.
2. Pick one diagram type. Fewer than 10 nodes; split otherwise.
3. Base it on real code or traces, not guesses. Use `diagram-design` or `archify`, with the brand colors.
4. Label every node in plain words. Export SVG and check it renders at desktop and phone width.

## Playbook: HTML deck or layout from a brief or URL
1. Write the brief: audience, the one decision, section list with the question each answers. Get an OK.
2. From a URL: read it only to learn structure (sections, order, density). Do not copy its text, art or code, and do not name it anywhere.
3. Build one self-contained HTML file in brand colors, one idea per slide, a visual on every slide.
4. Screenshot every slide at desktop size and review before sharing. No unverified claims in the copy.

## Verify
- Run the app and take real desktop screenshots (phone too for public pages). Do not judge from code.
- Before saying done: `npm run lint`, `npx tsc --noEmit`, the tests for the area. Quote each summary line.
