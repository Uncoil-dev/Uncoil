# Contributing

Thanks for helping. Small, focused pull requests are easiest to review.

## Where to start

Issues labelled [good first issue](https://github.com/Uncoil-dev/Uncoil/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) are small and come with the files to change and how to check the result. Comment on one before you start so two people don't pick the same issue.

### Working on an SDK

Most open tasks are here. You don't need the web app, an account or a model key, because the tests use fake models.

- TypeScript SDK, in `packages/ts-sdk` (Node 22.12 or newer, CI uses 24): `npm ci`, then `npm run build`, then `npm test`. Some tests load the built package, so they fail without the build.
- Python SDK, in `packages/python-sdk` (Python 3.12 matches CI): make a virtual environment with `python -m venv .venv` and activate it. Then run `pip install -e '.[test]'`, `python -m pytest tests -q` and `python -m mypy`. The full test run takes about two minutes, so use `python -m pytest tests -q -k <word>` while you work.
- Starter templates are single files in `packages/ts-sdk/templates` and `packages/python-sdk/templates`. Add a row to the `README.md` next to them. The tests check it.

## Setup

This part is for changes to the website or the dashboard. Use Node 22.12 or newer (CI uses 24).

- Fork the repository, clone your fork with `git clone --recurse-submodules` (or run `git submodule update --init`), then run `npm ci`.
- Copy `.env.local.example` to `.env.local`. The values in it are placeholders, and the app returns an error on every page without them.
- `npm run dev` starts the app on port 3000. The first page takes about 20 seconds to compile. The website, docs, blog and the demo project at `/demo` work with the placeholders. Signing in needs your own Convex deployment.
- `AGENTS.md` lists the other commands.
- Blog posts and docs live in their own repositories (`content/blog`, `content/docs`) and are changed there.

## Pull requests

- One task per PR, ideally under about 200 changed lines.
- Work on a branch in your fork and open the PR against `main`.
- Use a conventional title such as `fix(scope): summary`, and fill in the pull request template.
- In the description, keep the template's headings, write a sentence or two under "What changed" and tick a box under "Type of change". A check reads both.
- Code changes need tests. Blog and docs changes must pass `npm run test:content`. If no test is needed, as with a starter template, write `No new test needed:` and the reason in the description.
- For website and dashboard changes, run `npm run lint` and `npx tsc --noEmit` before you open it. For SDK changes, run that SDK's tests.
- Describe what changed in plain terms.
- On your first PR the checks wait until a maintainer approves them, so "waiting for approval" is normal.

## AI-assisted contributions

You can use AI tools to write code, tests, or text. The rules are the same as for any contribution:

- You own what you submit. Read and understand every line, and be ready to explain it.
- Run the code and the tests yourself. Do not submit output you have not checked.
- Keep the PR small and on one task.
- Do not paste in generated text you cannot stand behind, such as invented APIs, made-up links, or filler descriptions.

Pull requests that are unreviewed AI output, such as code that does not run, empty or generic descriptions, or changes unrelated to the task, may be closed without a detailed review.

## Conduct and support

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). For questions, see [SUPPORT.md](SUPPORT.md).

## Security

Report vulnerabilities as described in [SECURITY.md](SECURITY.md), not in public issues.
