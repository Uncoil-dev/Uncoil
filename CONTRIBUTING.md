# Contributing

Thanks for helping. Small, focused pull requests are easiest to review.

## Where to start

Issues labelled [good first issue](https://github.com/Uncoil-dev/Uncoil/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22) are small and come with the files to change and how to check the result. Comment on one before you start so two people don't pick the same issue.

SDK work only needs the SDK folder. For the TypeScript SDK, run `npm ci` and `npm test` in `packages/ts-sdk`. For the Python SDK, install it with `pip install -e '.[test]'` in `packages/python-sdk` and run `pytest`.

## Setup

- Clone with `git clone --recurse-submodules` (or run `git submodule update --init`), then `npm ci`.
- `npm run dev` starts the app on port 3000. See `AGENTS.md` for the full command list.
- Blog posts and docs live in their own repositories (`content/blog`, `content/docs`) and are changed there.

## Pull requests

- One task per PR, ideally under about 200 changed lines.
- Open it against `main`.
- Use a conventional title such as `fix(scope): summary`, and fill in the pull request template.
- Code changes need tests. Blog and docs changes must pass `npm run test:content`.
- Run `npm run lint` and `npx tsc --noEmit` before you open it.
- Describe what changed in plain terms.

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
