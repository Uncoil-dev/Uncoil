# uncoil — Agent Observability Platform

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- convex-ai-start -->
This project uses Convex as its backend. **Always read `convex/_generated/ai/guidelines.md` first** before writing Convex code. The file contains rules that override what you may have learned about Convex from training data.
<!-- convex-ai-end -->


## Writing (owner rule)

Applies to everything an agent writes in any Uncoil repository: site and app copy, docs, blog posts, code comments, commit messages, PR text and replies.

- Never use em dashes. Use a colon, a comma, parentheses or a new sentence, chosen by what the sentence means.
- Avoid the patterns listed in Wikipedia's "Signs of AI writing" guide (https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing): bold lead-in labels on list items, "not only ... but", "it's not X, it's Y", trailing "-ing" clauses such as ", highlighting ...", hype words (testament, pivotal, seamless, delve, vibrant), rule-of-three padding, vague sources ("experts say"), "In summary" endings, Title Case headings, and chatbot phrasing.
- Write short, plain, specific sentences. Check your text against the list before you commit it.

## Pull request rules

- One task per PR, under about 200 changed lines. Open PRs against `main`.
- When a PR resolves an issue, put `Closes: #<number>` on its own line in the PR description so the issue closes when the PR merges. Use `Refs: #<number>` when the PR only partly resolves it.
- Code changes need tests. Content changes must pass the blog and docs validators.
- Open every PR with auto-merge on (squash), except anything touching auth, billing, secrets, infra or data deletion, or visible UI changes. Leave those for owner review.
- Run a separate review pass for bugs before enabling auto-merge, following `REVIEW.md`. Fix or flag what it finds.
- Never push to `main`. Never weaken CI or branch protection.
- On shared branches, add new commits; do not rebase, amend or force-push.
- Do not assign anyone or request reviewers on agent PRs; owner approval happens in chat, not through GitHub review requests.
- Keep PR titles and text neutral and general. Never put setup or launch notes in PR text (unfinished steps, products, env var names, deploy steps). Keep internal plans out of the repo.

## Tests

- One focused test per fix. Write it first and watch it fail for the right reason, then make it pass.
- Extend the closest existing test suite instead of adding a new file for a few cases.
- Do not write tests that only restate the diff or the implementation.
- Do not write tests that only assert on mocks; exercise real behavior and mock only external services.
- Never add skipped, `.only`, or commented-out tests.
- If a change needs no new test, say so in the PR description and give the reason.

## Comments and public text

- Comments describe what the code does and why, not review history. Avoid phrases like "per review", "now also" or "changed to".
- Keep internal ticket ids and tracker links out of code, comments, commits and PR text; this repository is public.
- Write PR descriptions as a plain summary of what changed and why, with nothing about who asked or how the work was scheduled.
- Never add a lint-disable comment without owner approval. Fix the cause, or ask the owner.

## Internal notes

This repository is public. Keep plans, task lists, memory files, scratch work and internal notes out of it. Private agent notes live in a separate private repository; ask the owner for access.

## Working notes for agents

- Code map: `docs/repository-map.md`. Dashboard standard: `docs/dashboard-page-standard.md`.
- Unattended or scheduled runs follow `docs/agent-safety.md`.
- Install with `npm ci`. CI uses pnpm (`pnpm-lock.yaml`); the Docker image uses `package-lock.json`. Keep both lockfiles in sync when dependencies change; `npm run test:ci-scripts` checks direct dependency versions.
- Checks listed in `.github/known-flaky.json` are known flaky: re-run them once instead of investigating. Add a check there only after it failed on unrelated PRs.
- Before opening a PR run `npm run lint`, `npx tsc --noEmit` and the tests for the area you touched. Blog and docs changes run `npm run test:content`.
- Do not break Clerk/Better Auth middleware or the ingest pipeline (`/api/ingest` → Inngest → ClickHouse + Convex).
- Keep notes short, bulleted and factual. Record decisions in the PR description, not in new files at the repo root.

## Commands
- `npm run dev` — Next.js dev server on :3000
- `npm run build` — Builds Next.js (Convex generated bindings are committed, not generated at build time)
- `npm run lint` — ESLint
- `npm run test:content` — Validate the Markdoc blog loader, rendering inputs, reading time, and legacy conversion
- `npm run deploy:convex` — Deploy Convex to production
- `npm run smoke:beta` — Beta smoke tests (requires env vars for full coverage)
- `npx convex dev` — Run Convex dev backend (runs alongside `npm run dev`)
- `npx convex dev --once --typecheck disable` — Sync Convex once after schema/function changes
- `npx convex codegen` — Regenerate Convex type bindings after schema changes
- `npm run build` (in `packages/ts-sdk/`) — Build the TypeScript SDK

## Architecture
- **Path aliases:** `@/*` → `./src/*`, `convex/*` → `./convex/*`
- **Ingestion:** SDK → `POST /api/ingest` → Inngest → ClickHouse (raw spans) + Convex (run summaries). ClickHouse = time-series telemetry. Convex = app metadata (projects, agentRuns, alerts, comments). Redis = API cache between ClickHouse and dashboard.
- **Auth:** Clerk Keyless mode for local dev. Convex authenticates via Clerk JWT template named `convex` with `aud: "convex"`. Clerk v7 uses `<Show>`, not deprecated `<SignedIn>`/`<SignedOut>`.
- **Convex functions:** import `query`, `mutation` and their internal versions from `convex/functions.ts`, not `_generated/server`. They check the workspace in the caller's token against current membership. ESLint enforces it for the public ones.
- **API keys:** HMAC-SHA256 with `UNCOIL_API_KEY_HASH_SECRET`. Prefix: `uncoil_sk_live_` (legacy `uncoil_sk_live_` accepted). Plaintext never stored server-side — shown once during onboarding.

## Conventions
- **Design:** Marketing pages (`/`, `/pricing`, `/product/[feature]`, shared navbar/footer) use exactly three colors — cream/off-white (`#eceae3`) backgrounds, near-black (`#090909`) text/panels, and yellow (`#f4d44d`/`#fff4b5`) as the only accent. No navy, no rainbow accent system, no blue. 0px border-radius everywhere. One owner-approved exception: red `#ff4d3d` marks the single failed step in the homepage story (and only that). The homepage draws its pixel art on one shared grid (`grid.ts`, `use-grid.ts`) and sprite set in `src/components/marketing/home/`; reuse those for new pixel scenes. Geist Pixel Square for logos/H1s, Geist Mono for UI/data, Geist Sans for prose. Tailwind v4 + shadcn/ui (`base-nova`). This is the current, intentional design — do not reintroduce a multi-color/navy "rebrand" system without the user explicitly asking for it (one was tried and reverted; see git history around commit 334ad09 for the exact revert point if this needs restoring again).
- **Design quality bar (owner rule):** The landing page and Dissolve logo from PR #171 are the minimum standard for all visual work. Read `docs/design-quality-bar.md` before any design task, including its "design language" section (grounds, section joins, headlines, product pictures, buttons, motion); build new pages from those parts. Only work that matches or beats that benchmark may be proposed or merged.
- **Design language (owner rule):** Before any visual change (page, section, component, art, polish), read the owner's design guide in the private internal repository (`knowledge/design/DESIGN.md`) and follow its `uncoil-design` skill. It records which looks are approved and rejected, and it wins over generic design skills. If you cannot reach that repository, ask the owner before building anything visual. Never copy its contents into this repository.
- **Design exploration workflow:** Never redesign or restyle marketing pages directly on `main`. Any new visual direction — palette change, new homepage layout, new component treatment — goes on its own branch with its own draft PR and Vercel preview link, so it can be reviewed live before anything touches production. Only merge a design PR when the user explicitly approves what they see in the preview. Multiple competing ideas can exist as separate open draft PRs at once; don't feel pressure to pick one before the user has seen previews of each.
- **Dashboard pages:** Every live dashboard page follows `docs/dashboard-page-standard.md`; the Tracing page (`src/components/dashboard/tracing/`) is the reference implementation.
- **Dashboard localStorage keys:** `uncoil.sidebar.collapsed`, `uncoil.lastProjectId`, `uncoil.identity`, `uncoil:dashboard-sidebar-groups`, `uncoil.onboarding.*`, `uncoil.tracing.columns`, `uncoil.tracing.live`, `uncoil.tracing.starred`, `uncoil.tracing.paths`, `uncoil.tracing.versions`, `uncoil.fixes`, `uncoil.fixWith`, `uncoil.home.seen.<projectId>`
- **`legacy-peer-deps=true`** in `.npmrc`. Use `npx.cmd` on Windows for shadcn additions.
- **React:** Server Components by default, Client Components at leaf nodes.

## Existing Pages
### Marketing (public)
`/` — Homepage, told as one example run the visitor picks just under the hero (`src/components/marketing/home/`, cases in `cases.ts`): Hero (headline, light streaks whose sparks name the run's steps, live demo dashboard in a frame) → Works with → Pick your failure → Where it broke → Logs and trace view → Dawn → Fix → What you get → Setup → Price strip → FAQ → Note from the builder → Closing. Night until the dawn strip, morning after it; a companion robot walks the margin. The previous landing page (`src/components/marketing/landing/`) stays at the unlisted, noindex `/classic`; switching `/` back to it is the import in `src/app/(frontend)/page.tsx` plus `HOME_DESIGN` in `src/lib/homepage.ts` (a test keeps them in step).
`/pricing` — Free/Pro/Team/Enterprise
`/product/[feature]` — Feature pages (`src/components/marketing/feature/`, copy in `feature-data.tsx`), one layout for all nine: top with that feature's pixel scene → live demo → one bad run → what's inside → code → questions → start free (trace-viewer, cost-dashboard, tool-calls, llm-calls, failures, reports, runtime-control, evaluation-engine, lifecycle)
`/use-cases/[slug]` — Use case pages (research, support, automation, tool-calling)
`/blog`, `/blog/[slug]`, `/blog/rss.xml` — Repository-backed Markdoc blog
`/changelog` — Product updates
`/docs`, `/docs/[...slug]` — Documentation (rendered from markdown)
`/privacy`, `/terms` — Legal

### Authenticated (dashboard)
`/dashboard` — Project selector / start state
`/dashboard/projects`: All projects (`src/components/dashboard/hub/`): the failure behind the most failed runs, runs and totals for the picked time, one row per project. Numbers come from ClickHouse through `/api/projects/overview`; the rules are in `src/lib/projects-overview.ts`
`/dashboard/[projectId]` — Project home (`src/components/dashboard/project-home/`): what changed since the viewer's last visit (new, returning and fixed errors, prompt changes, cost and slow alerts) beside a live "right now" rail and a 24-hour strip
`/dashboard/[projectId]/runs` — Paginated runs table
`/dashboard/[projectId]/runs/[runId]` — Trace viewer
`/dashboard/[projectId]/costs` — Cost analysis with savings chart
`/dashboard/[projectId]/billing` — Usage + plan tier
`/dashboard/[projectId]/api-keys` — API key management
`/dashboard/[projectId]/alerts` — Redirects to overview
`/dashboard/[projectId]/manage` — Project management + stats
`/dashboard/[projectId]/settings` — Project settings + members
`/dashboard/[projectId]/reports` — Print-friendly project report
`/dashboard/[projectId]/docs` — In-app docs viewer
`/dashboard/[projectId]/quickstart` — Quickstart guide

### Auth / Onboarding
`/sign-in`, `/sign-up` — Auth pages in one frame (`AuthFrame`, `src/components/auth/auth-frame.tsx`): pixel headline and the shared Better Auth form in a ruled box on the paper ground, beside a full-height dark side that dissolves into the paper, with a real product screen (sign-in copy in `auth-panels.ts`, sign-up in `sign-up-shell.tsx`). Password reset, sign-in error, team invitation and terminal sign-in (`/cli/login`) use the same frame.
`/onboarding` picks the next step, `/onboarding/project` names the project, `/onboarding/install` connects the agent and shows its first run. `/onboarding/api-key`, `/onboarding/waiting` and `/onboarding/success` only redirect old links

## Public product pages
`/integrations`, `/contact`, `/security`, `/rate-limits` and `/status` are implemented public surfaces. Keep their claims grounded in the actual integrations, support path, security posture, and regional health checks; do not reintroduce them as missing-page work.

## Gotchas
- **Blog and docs are separate repos, mounted as git submodules.** `content/blog` = `Uncoil-dev/blog`, `content/docs` = `Uncoil-dev/docs`. Clone with `git clone --recurse-submodules` (or run `git submodule update --init`). Change posts or docs in their own repo, merge there, then bump the submodule pointer here in a PR. Blog images stay in `public/media` in this repo. Coolify must have submodules enabled for both apps. Merging does not deploy.
- **Next.js 16 breaking changes.** Read `node_modules/next/dist/docs/` before writing Next.js code.
- **Convex `_generated/` bindings are committed to git.** Run `npx convex codegen` after schema changes.
- **Verification is layered.** Node contract/content tests, Playwright E2E tests, `npm run smoke:beta`, and `scripts/platform-smoke.mjs` are available; provider-backed checks still require their documented credentials.
- **Convex + Clerk auth mismatch** is the most common production issue. See `docs/troubleshooting-convex-clerk-auth.md`.
- **`scripts/`** and **`scratch/`** excluded from TypeScript compilation.
- **`convex/auth.config.ts`** must point to the correct Clerk issuer per environment.
- **Turbopack may OOM** on Windows during `npm run build` (Rust panic in `globals.css`). This is a system memory issue, not a code problem — use `npm run dev` to verify compilation.
- **Marketing product feature pages** (`/product/[feature]`) have feature-specific content; update the relevant page and its metadata when changing a product surface.
- **SDKs** (`packages/ts-sdk/`, `packages/python-sdk/`) are published to npm as `@uncoil.dev/sdk` and to PyPI as `uncoil-sdk` by the manual `Publish SDKs` workflow. The repo version can be ahead of the published one until that workflow runs.

## Agent delegation

- Simple one-file edits: do them directly.
- Multi-file features or refactors: delegate to the `project-manager` agent, which spawns `worker` agents and a `reviewer` (see `.claude/agents/`).
- Keep the main context clean: delegate verbose test runs, long logs and wide searches to subagents.
- Use quiet flags for shell commands (`--quiet`, `-q`, `--silent`, `--reporter=dot`).
- When a task ends, run the `retrospective` skill, then start unrelated work in a fresh session.

## Learned conventions and gotchas

- Add short, factual bullets here via the `retrospective` skill.
- The TypeScript SDK doctor prints a masked API-key fragment; avoid copying its raw output into public logs or reports.

## Finishing

- End every task by quoting the summary line of each check you ran (lint, typecheck, tests).
- State what you skipped and why.
- Never report unverified work as done.
- A cached pass may not have run; re-run uncached when it matters.

## Git workflow

- Default to a `claude/<description>` or `codex/<description>` branch and a draft pull request.
- Use pull requests for features, backend or schema changes, authentication, billing, dependencies, migrations, and broad UI work.
- Direct pushes to `main` are allowed only for small, low-risk content fixes after required checks pass.
- Never push directly to `main` unless the user explicitly requests it.
- Before publishing, inspect the staged diff and exclude unrelated scratch files or user changes.
- **Design/visual changes specifically:** always land on a draft PR with a live Vercel preview link first, regardless of how confident the change seems — screenshots from a headless browser are a sanity check, not a substitute for the user seeing the real preview. Merge only after explicit approval of that preview.

## SEO and production release guardrails

- Read `docs/seo-release-checklist.md` before changing public routes, metadata, sitemap entries, robots rules, canonical URLs, social cards, redirects, or production deployment configuration.
- Before merging, record the intended release commit and confirm every required commit is in the pull request head. A commit pushed after a pull request is merged is not part of `main`; open a follow-up pull request instead of assuming it shipped.
- Before deploying, fetch `origin`, verify the intended commit is an ancestor of `origin/main`, and verify the deployment tree exactly matches `origin/main`. Never deploy a feature branch while describing it as the latest main release.
- The production Vercel project is `uncoil-tech/uncoil`. Confirm `.vercel/project.json` names `uncoil` before a CLI deployment. Deploy from a clean tracked tree or clean worktree so `scratch/`, logs, downloaded references, and unrelated user files are never uploaded.
- A deployment is complete only after Vercel reports `Ready`, `https://www.uncoil.dev` resolves to that deployment, and critical live routes return their expected status and metadata.
- Submit IndexNow only after its verification key returns HTTP 200 from the canonical production host with the exact expected key. Then request a fresh Ahrefs crawl; never treat an older crawl as evidence for the new release.

## Markdoc Blog Rules
- **Required skill:** Read `.agents/skills/uncoil-blog-tool/SKILL.md` before writing, editing, reviewing, storing, or publishing any blog post or documentation.
- **Per-post quality gate:** Every new or materially rewritten blog post must pass `npm run validate:blog -- <slug>`. This targeted gate enforces the approved editorial composition, unique images, lower-half visual pacing, five-item late FAQ, and practical ending; a generic repository test is not a substitute.
- **Length:** Length follows the topic: write only what the reader needs, most posts land between 1,200 and 2,500 body words (excluding frontmatter), and there is no minimum (the content contract only rejects anything over 10,000). Never pad to reach a length. A post earns its place with first-hand material: real Uncoil traces or screenshots, numbers we measured, code we ran. Generic explanation that any model could write is the main risk to rankings, not a low word count. Use `npm run test:content` to verify the count.
- **No copied text between posts:** Every published post says things in its own words. Never paste a paragraph, section or template block from one post into another, even with the topic name swapped; link to the other post instead. `npm run test:content` fails when two published posts share a paragraph, and `node scripts/blog-copied-paragraphs.mjs` lists them.
- **Canonical presentation gate:** Word count alone is never completion. Every published post also needs a unique article-specific hero, at least two unique teaching visuals distributed through the body, practical or clearly labeled illustrative code, semantic tables, mid-article decision notes, multiple instructional editorial panels, restrained highlights throughout both halves, exactly one late FAQ with five questions, and one purposeful deterministic interaction.
- **Editorial composition:** Rendered blog titles may use decorative slash separators between natural title segments without changing source titles, slugs, metadata, or heading anchors. Use the centralized `highlight` Markdoc tag only for a small number of high-impact concepts; never add raw HTML or one-off styling to `.mdoc` files.
- **Canonical agent instructions:** Follow `docs/blog-canonical-format-playbook.md` as the authoritative content-manager and agent workflow. It overrides informal shortcuts and requires evidence-led expansion rather than keyword stuffing or repeated filler.
- Blog content lives exclusively in `content/blog/*.mdoc`; do not add a database or CMS fallback.
- Start new articles from `.agents/skills/uncoil-blog-tool/assets/blog-post.mdoc`; do not copy a published post’s structure or media. Required frontmatter: `title`, `slug`, `excerpt`, `publishedAt` (ISO timestamp), and `author`. Keep `categories`, `tags`, and `relatedPosts` as string arrays; related posts reference slugs.
- Preserve publication state. `draft: true` must remain private and return 404. Publish only when explicitly requested by changing it to `draft: false`; never publish migrated or unfinished content implicitly.
- Store blog images in `public/media` and reference them with `/media/<filename>`. Every image requires meaningful `alt` text. `heroImage` may also define `card`, `hero`, `og`, and `caption` fields.
- Write article bodies in CommonMark/Markdoc. Do not introduce raw JSX or MDX into `.mdoc` files. Add custom Markdoc tags through the centralized Markdoc configuration and React component map rather than one-off parsing in routes.
- For every new article, include exactly one purposeful interaction at the point of need. Use an approved centralized Markdoc interaction or implement and validate a new centralized type first. Keep interactions deterministic, accessible, mobile-safe, and isolated from secrets and production data.
- Keep blog data access centralized in `src/lib/markdoc-blog.ts` and rendering centralized in `src/components/blog/markdoc-rich-text.tsx`. Blog pages, RSS, sitemap, metadata, and related-post logic must consume that shared content layer.
- Before completing any new or materially rewritten blog post, run `npm run validate:blog -- <slug>`, `npm run test:content`, and `npm run build`. Duplicate slugs, malformed frontmatter, invalid Markdoc, missing required fields, or accidental draft exposure are release blockers.
- Publishing workflow documentation lives in `content/blog/README.md`; update it whenever the authoring contract changes.

## AI discovery
- Keep the curated site guide at `public/llms.txt`. Use only canonical, public, non-draft URLs and concise descriptions grounded in the linked pages.
- Update `public/llms.txt` when core documentation routes or major public product surfaces change. Do not list authenticated routes, unpublished content, secrets, or speculative capabilities.
- Treat `llms.txt` as an emerging agent-discovery convention, not a replacement for crawlable HTML, canonical metadata, structured data, `robots.txt`, or `sitemap.xml`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
