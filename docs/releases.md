# Uncoil release log

This is the canonical release record. The public `/changelog` page and GitHub Releases use it as their source.

GitHub Releases are published automatically twice a day (06:00 and 18:00 UTC) by the Auto release workflow when main has changes since the newest `vX.Y.Z` tag. The version comes from the squash-merged PR titles: a `!` type (for example `feat!:`) or a `BREAKING CHANGE:` footer bumps major, `feat` bumps minor, and `fix`, `perf`, `security` or `revert` bump patch. Other types alone make no release. Minor and patch releases publish straight away; a major release is saved as a draft and publishes only when the workflow is run by hand with `approve_major`.

Every pull request description has a Changelog section: one ticked category and one user-facing line. To draft release notes from merged pull requests, run `gh pr list --state merged --search "merged:>=YYYY-MM-DD" --json number,body | node scripts/changelog-from-prs.mjs` and review the output before adding it to the release entry.

## [Unreleased]

### Plans
- Running Uncoil on your own servers no longer means the Free plan's limits. One setting lifts the span, project and member limits and turns on alerts and the remote kill switch. Company sign-in (SAML) stays part of Team and Enterprise on our cloud. A copy on its own address also no longer sends error reports, contact messages or analytics to Uncoil, and its setup steps point to that address.
- Plan allowances are updated: Pro includes 200,000 spans a month and up to 3 members, and Team includes 1,000,000 spans a month and up to 10 members. Prices, history and the Free plan stay the same.
- Turning the remote kill switch on (from outside your code) is part of Pro and Team. On Free the request is refused with an upgrade link; checking and clearing a halt, and the SDK's cost caps and loop stops, work on every plan.
- Free projects get 50 AI checks a day on Uncoil's model key: AI judge grades on new steps, each answer and AI grade in a test-set run, and AI test grades. After 50 in a UTC day, or when the monthly budget for AI on Uncoil's key runs out, AI judges skip new steps, test-set runs stop with a message and test grades are refused until midnight UTC. Code checks keep running. A project with its own model connection (Project settings) runs every AI check, test-set answer and test grade on its own key with no daily limit, and Uncoil records no cost for those grades. Pro includes up to 2,000 AI checks a month on Uncoil's key and Team up to 5,000, plus any monthly AI check level added to the project. Once those are used, prepaid AI check top-ups are spent, soonest to expire first; with none left, AI checks pause until the next UTC month. Nothing is ever billed after use.

### Features
- Connecting a second computer no longer cuts off the first. Each terminal sign-in now gets a key of its own, and the keys a project already has keep working. You can name the key while you connect, the project owner gets an email about each new one, and the API keys page lists them so you can rename or revoke one. A project can have 10 extra keys.
- Removing a teammate now shows the extra API keys they made by terminal sign-in and offers to revoke them. Every key starts ticked, and you can untick the ones your apps still need. Revoked keys are in the audit log.
- A call to Uncoil's AI that gives no answer no longer uses up an AI check, on the plan's checks and on top-ups, for up to 50 such calls a day. When our AI isn't answering, the message says it is a problem on our side, and Billing stops selling AI check levels and top-ups until it answers again.
- AI on Uncoil's own key is now off for every project until its owner or an admin turns it on, in the Assistant or in Project settings under LLM Connections. The switch says which company gets the text and where it runs. While it is off, nothing is sent to that AI and no AI checks are used. Projects with their own AI key keep working and see which company their text goes to.
- Search by meaning is not available for now. Word search and the filters work as before.
- One monthly budget now covers all AI on Uncoil's own key, on every plan: AI checks, Ask AI, the prompt playground, experiments and the Assistant. It counts what each model call costs. When it is used up, that AI pauses until the 1st of the next month (UTC), no AI checks are used, and the message offers adding your own key, which keeps working. A model without a known price can't be picked on Uncoil's key.
- One account can use up to $1 of that budget a month, on any plan and counted over all projects of the same owner, so nobody can use it up for everyone. The message says so and offers your own key. The chat on the public website has its own small share. After several server errors in a row from the AI service, calls wait a minute.
- The monthly budget and the share per account never stop the AI checks of a project that bought some: a monthly level, or top-ups with checks left. Those checks don't use up either limit. A single check that could cost more than $0.05, such as one on a costly model in a test set, still counts toward both.
- On Free, model use on Uncoil's key where you pick the model has a daily cost limit per project, so one project can't use up the monthly budget for everyone: $0.025 a day for the prompt playground and experiments together, and $0.05 a day for test-set runs, next to the 50 free checks. Each answer counts at what it really costs, and the limits start over at midnight UTC. The message says when a limit is reached or when one prompt is too large for it, and an experiment that stops says how many rows it finished. Deleting and remaking a project does not start the day over, for these limits or the 50 checks. Your own key, paid plans and prepaid checks have no such daily limit.
- When Uncoil's own AI has reached its limit for the day, the Assistant and Ask AI say so and when it is back.
- When a plan payment fails, the person who pays gets an email and sees a notice at the top of the dashboard, with the day the account moves to Free and a button to update the card. The notice goes away by itself once the payment works. The 7 days before the move to Free stay the same.
- The audit log now records people joining, leaving, being removed or getting another role, and changes to alert rules, quiet hours, cost budgets, the cost cap and the stop switch, with who made the change and when.
- Choose "Explain with AI" on an error group to get a cause and suggested fix from an example run. The project shares the saved answer.
- The onboarding setup guide now offers "Change one line" first, with copy-paste OpenAI and Anthropic snippets (TypeScript and Python) that point your client at the AI gateway. Every call then shows up as a trace with its model, tokens and cost.
- The failure email now shows why the run failed and what to change, when the error matches a common cause such as a rate limit, a timeout or a missing key.
- The Assistant now reads the run open on screen and answers about its steps. With a run open, it uses the project's own model connection when there is one, or one of the day's AI checks otherwise, and it only answers questions about Uncoil and your agents.
- Ask AI on a run now starts a chat about that run. The chat names the run and the step that failed, offers questions about the failure, and keeps to that run when you open another one. It only reads: text inside a run can no longer lead the Assistant to suggest an action or open a page.
- With your own model connection, the Assistant and Ask AI on a run now answer on it, like the other AI features. If that connection can't be used, the AI feature stops and says what to fix, and AI judges record the step as skipped. Checks and experiments that name an OpenAI model that is being switched off on January 14, 2027 now say so.
- The Ask AI button on a trace now opens the Assistant with that run in view, so run questions and project questions share one chat history. "Ask AI about this" on an error group does the same. The public demo keeps its built-in run answers.
- The project home answers "is my agent OK?" first: one sentence on what failed and the shared cause (with a button that opens those runs), a strip of runs over time, four numbers (runs, failed, spend, slowest 5%), what broke with users hit, agents, and where the money went by model. Two more looks sit one click away and the page remembers your pick: a run wall (a square per run, failed ones red, each day opens its runs) and a worst-first to-do list. The old eight tiles, empty charts and runs table are gone; Tracing still has every run.
- The projects overview has a "Needs attention" list: open failed-run, cost and slow-run alerts from all your projects, newest first, each linking to the exact run.
- A failed step now shows a yellow box under its error: why it failed and what to change, with "Fix with Claude Code", "Fix in Cursor" and "Copy fix prompt" right there. Shell steps from Claude Code, Codex and OpenCode get their own causes (missing file or folder, missing package script, command not installed, type errors, failing tests, a rejected push, a blocked command). A failed tool step the agent got past on its next try shows as recovered instead.
- The projects overview has a "Jump to" strip with shortcuts to the docs, billing and plan, and inviting your team, pointed at the project you opened last.
- Inviting a teammate now emails them a link to accept, with who invited them and to which workspace. The link is still shown on the Members page to copy, and works for 7 days.
- Signed in on the cloud app? uncoil.dev now knows it: the site menu shows Dashboard and Sign out instead of Sign in and Start free, and Sign in or Start free links skip the region step and go straight to your dashboard. Only your region's name is shared with the public site; the sign-in itself stays on the cloud app.
- Project owners now get an email when a run fails or a resolved error comes back, with the error and a link to the run. At most one an hour per project, with a one-click link to stop them.
- The Users page now shows a "(no user)" line under the list with the runs and cost that were sent without a user id, so untagged spend is no longer missing.
- The Costs page has a "Spend by metadata" table: pick any metadata key your runs send (for example `feature` or `environment`) and see each value's total cost, average cost per run and run count, with untagged runs shown as `(none)`.
- The usage meter on the Billing page opens with one plain sentence: spans used of your plan's included spans, the reset date, and what happens at the limit.
- Clicking a day on the overview run volume, failure rate or spend chart opens Tracing on that day; clicking the failure-rate line shows only the failed runs.
- On a phone, the install step of setup offers an **Email me the setup** button. It sends the setup prompt and steps to the email you signed up with, so you can paste them into your coding agent on a computer.
- The run page shows images sent in prompts as pictures inside the message, instead of an "[image]" marker. This needs a recent SDK that sends images as attachments; images left out for size or privacy show a short note saying why, and web addresses show as links that are not loaded.
- A trace's step details now split input tokens into fresh input, cache read and cache write, with the cache hit rate, when the step reports cache counts. The run header shows the whole run's share of input read from the cache (for example "72% cached"), with the full split on hover.
- A What's new button in the dashboard top bar lists the latest changes from the changelog and shows a yellow dot until you open it.
- The dashboard home has a What's new section with the five newest changes from the changelog and a count of the ones you have not opened yet.
- TypeScript SDK: inline images in prompts (OpenAI, Anthropic and Gemini formats) are sent as step attachments, up to 4 per step and 150 KB each, instead of being cut off inside the prompt text. `captureImages: false` or `UNCOIL_CAPTURE_IMAGES=false` turns it off, and `captureContent: false` already sends none. Showing them in the trace viewer follows in a separate change.
- New free tool: the log scrubber. Paste a prompt, trace or log and it marks API keys, passwords, tokens, emails, phone numbers, card numbers and IP addresses, counts each kind and gives you a redacted copy to share, with labels like `[EMAIL_1]` or stars. It runs in your browser and nothing is uploaded.
- Error groups on the Tracing page now show how many of your users hit each error, and a one-line likely fix for common causes such as rate limits, timeouts, prompts that outgrow the context window, missing keys and unparsable model output. The fix is worked out from the error itself, with no model call.
- The project home opens with a daily briefing for the last whole UTC day: runs, failure rate and cost against the day before, then the top three open error groups, ranked by how many users each one hit, marked new, up, down or steady against the day before, each with its likely fix and a link to the failing traces. A day with no runs reads as quiet. It is worked out from your data with no model call.
- Ask AI on a run now checks the agent's own rules against what it did and flags each one it broke, flags answers that no tool result or earlier step supports, quotes the exact text from the step as evidence, and says where the fix belongs: the prompt, a tool, the code, the model or the settings.
- The project home also lists your busiest agents over the last 7 days: runs, cost, error rate, and p50 and p99 duration for each, with a link to that agent's runs.
- A new Coding agents page shows what Claude Code, Codex and OpenCode cost over 7, 30 or 90 days: total spend split by agent, spend per session, where the tokens go (new input, cache writes, cache reads, output), the costliest sessions and spend by repo, each linking to those traces on the Costs page. Savings tips come from the same numbers with no model call: Opus spent on short answers that Sonnet would handle for less, long conversations worth compacting, a cold cache, one session that ate the budget, and a tool that keeps failing.
- The Costs page can group spend by session and by repo, beside model, user and agent. With the coding-agent plugins this shows which Claude Code or Codex sessions cost the most, and which repos the money went to once the plugin tags them with `repo:<name>`. Click a row to see only those traces.
- Model calls now show a cost from the first trace, with no setup. When your code sends no cost and the project has no saved price for the model, Uncoil prices the tokens from public list prices and marks the step as list-priced. A cost your code sends, a zero it marks as known, and your project's own prices always win. Models not on the list keep showing tokens with no cost; nothing is guessed. Older runs are not re-priced, so cost totals, alerts and budgets can start counting money that showed as $0 before.
- Cost, failed-run and steps-per-run alerts now name up to three runs behind the spike, each with its cost, status and a link to its trace. Slack shows them under the message, and webhooks get them in a new `runs` field.
- `GET /api/v1/users/costs` returns cost, runs and failed runs per end user for a date range (last calendar month by default, up to 92 days), as JSON or as a CSV file with `format=csv`, so you can bill your own users.
- The region picker drops the world map for a server cabinet standing in a server room, a cream wall of racks over a dark floor: Europe is the live unit you connect to, and United States, Asia (Japan) and HIPAA are reserved bays marked coming soon. The connecting screen shows the same cabinet while it hands you over.
- The privacy policy, terms of service and cookie policy are redrawn in the homepage's pixel world, with the wording unchanged. Each opens on a row of the three documents with the one being read marked, then the short version in three named points, the full text beside a contents list that follows the reader, and the other documents to read next. On the privacy policy the robot carries one span through the three places data goes.
- The blog and docs pages are redrawn in the homepage's pixel world. The blog opens on a bookshelf with one book per article and the newest in yellow, then four topics to start from and the whole list to search. Articles and guides get a calmer top and a cleaner reading column. The docs front page shows a first trace in the terminal, the four steps after it and every guide by group.
- The changelog page is redrawn from the homepage's parts. It opens on the newest change shown on its real product screen, counts the features, fixes and SDK changes in a dark strip (each count opens the log narrowed to it), and lays the whole log out as a ruled ledger with a tab per part of Uncoil, a search and the kind of change. It ends on four ways to follow along: the feed, GitHub releases, the roadmap and the ideas board.
- The seventeen use case pages (support agents, RAG apps, voice agents and the rest) are redrawn in the homepage's pixel world, all on one layout. Each opens on one run of that kind of agent with the step that goes wrong in yellow, then walks through the failure step by step, lists the four things recorded for it, shows the code to turn it on, and points to the three product screens that do most of the work.
- The page-not-found and error pages are redrawn in the homepage's pixel world and now sit inside the site menu and footer. The code crumbles at its edge, a run line marks the step that stopped, and the robot waits at the gap in the path below it. Under that, the 404 page offers six boxes to the most visited pages, and the error page offers three ways on: try again, check status, or write in with the crash reference already in the subject.
- The nine product feature pages (trace viewer, cost dashboard and the rest) are redrawn in the homepage's pixel world, all nine on one layout. Each opens on one run drawn the way that feature sees it, then shows the real sample dashboard for that feature, one bad run in three steps, what is inside, the code to turn it on, and questions answered by the robot.
- The pricing page is redrawn in the homepage's pixel world. Plans sit at the top with Free in a wide card below, the live sample dashboard opens right in the page, a bar chart shows what the same traffic costs on other tools, setup is three timed steps, a section shows every way to leave, and "How far does a plan go?" lets you pick an agent and watch its run count up in spans. Questions are answered by the robot, and the page ends on a short note on why the price is flat.
- Site analytics is now opt-in: Google Analytics sets no cookies until you press Accept analytics in the cookie banner, and rejecting or changing your choice takes effect straight away. The privacy and cookie policies say so.
- The footer logo now lights up from a single yellow dot: it draws short lines out to the nearest dots, turns them yellow, and the yellow spreads until every dot is lit, then the logo forms. It plays once per page load, and clicking it or scrolling back no longer restarts it.
- The phone menu is redrawn to match the desktop menus: each section unfolds its pages, every page has its own pixel icon, and the robot walks the night path above the buttons. Desktop menus now slide open and closed, dim the page behind them, end on a yellow line and show a picture on the featured card. The footer logo starts from looser dust and forms again each time you scroll back to it.
- New site footer and desktop menus, drawn in the same pixel world as the homepage. The menus open full width as a sheet of boxes, one per page, above the night path. In the footer the robot walks that path and the Uncoil logo forms from scattered dots. The footer keeps about thirty key links instead of eighty-five.
- The roadmap page sends feature requests to the public ideas board, where anyone can post or vote, and shows three stages: shipped, in progress and planned.
- The dashboard sidebar has a Help row that opens a small panel: email support, book a 20-minute call, read the docs, and a Request a feature link to the public ideas board. The end of the changelog page keeps its own Request a feature link.
- The site footer has a Request a feature link to the public ideas board on GitHub, where anyone can ask for a feature, vote on others and follow progress. Ideas and questions there open with a short form.
- On the homepage, each plan in the price strip is now a link: Free goes to sign-up, Pro and Team go to their own checkout.
- The homepage has two more sections and three more quick answers. "After you sign up" shows the cost, alerts and error-group screens with a link to each. "Is this for me?" compares a log file with Uncoil and lists who it suits.
- The homepage has a "Does it work with my stack?" section: pick OpenAI, Anthropic, LangChain / LangGraph, the Vercel AI SDK or OpenTelemetry and see the code that turns tracing on, with a copy button and a link to the full setup.
- The homepage sections now lead somewhere: each name in the "works with" strip opens its setup page, the four "what you get" cards open their feature or docs page, and the story, fix and setup sections end on a link to read more.
- Alerts can be sent to a Discord channel. Paste a Discord webhook link under Settings, Integrations; each message names the project, the rule that fired, the failing step and links to the run. A failed run posts once, however many error steps it has.
- New How we work page at /how-we-work: public pricing, the MIT license, where data is stored, export and deletion, support by email, and what Uncoil does not do. Each line links to the page that shows it.
- Both SDK clients read `UNCOIL_API_KEY` (and other `UNCOIL_*` values) from `.env.local` and `.env` in the working folder when it is not set in the environment. Real environment values always win.
- Failed runs have a Copy fix prompt button in the run header. It copies a ready-to-paste prompt for a coding agent with the first failing step, its error and input, with secrets redacted.
- Steps sent with `UNCOIL_CAPTURE_CONTENT=false` show "Content not recorded" on the run page instead of an empty input and output.
- Error groups have a Resolve button. Resolved groups are hidden from the list (Show resolved brings them back), and a group that errors again after it was resolved reappears with a Came back tag.
- Error groups show the release they started in and, when different, the latest release they were seen in. Groups without release data look the same as before. The public demo shows it too.
- The run page has a search box above the step list. It filters steps by name, tool, model or error text, keeps parent steps visible, highlights the match, and Enter / Shift+Enter jump between matches. Press / to focus it.
- Very large step inputs and outputs (over 20,000 characters) open collapsed in the run view, with a preview and the size. Show all reveals the full text, and Copy still copies all of it.
- The TypeScript and Python SDKs now fill in the release when none is set: from `UNCOIL_RELEASE`, then the commit variable of Vercel, Railway, Render, Netlify, Cloudflare Pages, GitHub Actions or GitLab CI, then the local git commit. An explicit `release` option still wins.
- Pro and Team plan cards, the in-app upgrade card and the usage banner now show the free trial: 7 days free, once per project.
- New homepage, told as one example agent run: it fails at step 06, Uncoil walks it back to the step that caused it at step 04, and the page follows that run through your logs, the trace view, the fix, setup and pricing. The sign-in and sign-up pages share its pixel art. On phones, the menu is now a full-screen view of the site drawn as a trace.
- Homepage: pick what broke in the hero (an empty search, a retry loop, a hung tool or the wrong tool) and the whole page tells that run, from where it broke through the logs, the trace view and the fix. The page moves from night to morning as the run gets fixed, a small robot walks the margin with you and jumps between chapters, and the page is about a third shorter.
- New topics endpoint, `GET /api/projects/{projectId}/topics`, groups the traces matching the traces-list filters by what they were asked to do, with error rates and example traces. The public demo shows topics too.
- Codex and OpenCode plugins send each finished coding-agent turn to Uncoil as a trace, with tool calls, token use and cost. Install steps are in the docs.
- The pricing page calculator now links to the tracing bill calculator, which compares the monthly bill across tools for the same traffic.
- New Startups page with discounted plans for early-stage startups, students and educators, and open-source projects. See /startups.
- Error groups have a Suggest a fix button. It opens an example trace with Ask AI ready to explain the likely cause and the change to make.
- RSS feed for the changelog at /changelog/rss.xml.
- New Pro and Team subscriptions start with a 7-day free trial. A card is added at checkout and is charged when the trial ends; each project gets one trial.
- When a Free account reaches its daily span limit, the owner gets an email that says what is not saved, when saving starts again and how to upgrade. It comes at most once a month per account, and not to anyone on a paid plan or a trial.
- The dashboard assistant's limit messages have a button to the plans.
- Free projects get one email when they reach 80% of the month's spans. Refused requests at the monthly or daily limit now include a link to the plans.
- Updated plan limits: Free is now 10,000 spans a month, 2,000 a day, 2 projects and 300 requests a minute.
- Alerts, custom Ask AI questions and date ranges over 7 days are part of Pro.
- New free tool: a tracing bill calculator that compares the monthly cost on Langfuse, LangSmith, Helicone and Uncoil for the same traffic.
- New Switch to Uncoil guide for teams moving from Langfuse, LangSmith, Helicone or OpenTelemetry.
- Agent health report: a one-off $79 report on cost, errors and slow steps, built from a file of runs, with ranked fixes, a private link and a print-ready PDF. See /health-report.
- New free tool: prompt caching savings calculator.
- New comparison pages: Uncoil vs Opik, AgentOps and Pydantic Logfire.
- Landing page: a clickable sample weekly agent report (cost, errors, slow steps) that links into the public demo project, no sign-up needed.
- New sign-up question: "What do you want to fix with Uncoil?" on the first-project step. It is optional.
- AI checks can now run on your own AI account. In project settings under LLM Connections, Sign in with OpenRouter connects your own OpenRouter account (Claude, GPT, Gemini, Grok and more on your own credit) in one step, and xAI Grok and OpenCode join the providers you can paste a key for.
- The Tracing page has Failed, Slow and Costly quick filters above the list. Failed shows runs with errors, Slow shows runs as slow as the slowest 5% on the page, and Costly shows runs that cost 3× the typical run or more. Click a chip again to clear it.
- New AI judge template on the Evaluators page: Green run looks wrong. It reads runs that finished without an error (all of them, up to 50 a day to start, both adjustable) and flags the ones whose final answer looks wrong anyway, such as an empty answer, a claim of work the run never did, or a statement that contradicts what a tool returned. Each grade counts as one AI check, within the same limits as other AI judges, or runs on the project's own model key.
- A run that finished without errors now gets a "Possible wrong answer" flag on the Failures page when its final answer states a time limit or price that differs from what a tool returned for the same thing (for example a 14-day return policy answered as 90 days, or $49.00 answered as $19). The flag says it is not confirmed, names both steps and never changes the run status. Months compare with years, and fees, discounts and narrowed rules are left alone.
- Two more flags for runs that finished without errors: "Named a tool that didn't run" when the answer says it used a named tool (for example "I called track_package") and no step for that tool exists, and "Made-up link, ID or source" when the answer gives a tracking number, order ID, link or cited source (such as "(Smith 2024)") that appears in nothing the model was given and no step returned. Each says whether the trace proves it or only points at it, and runs whose text was not recorded are never flagged.
- "Answered after an empty search" flags a run where every lookup said it found nothing (an empty list or "0 results"), yet the answer still gives two or more figures that appear nowhere in the run. Answers that say nothing was found are left alone.
- Green run looks wrong now reads the conversation and what every tool step returned, so it can tell when an answer contradicts the agent's own data. An honest "no" or a hand-over that the steps support passes. A run it fails shows on the Failures page as a possible wrong answer, unless that page already lists it for another reason, whether Uncoil's model, your own model key or your own coding agent graded it. Checks that still have the template's original text use the new one by themselves; an edited rubric stays as you wrote it.
- Your coding agent reads a whole run in one call when it grades your AI checks (`read_run_to_grade`), instead of one call per step. The terminal sign-in page no longer says that traces will be sent, because the key can also be only for grading.

### Fixes
- Projects, Reports and shared run links now say when a cost is unknown, for example "$0.0270 + unknown", instead of showing $0 or a total that looks complete. A real $0 still shows $0.
- Alert emails name the project and have a button that opens the run behind the alert. Slack, Teams, webhook and automation messages name the project too. When a run fails again after it recovered, the alert shows the new error.
- Deleting one session's data by its session id works. It answered with an error and deleted nothing.
- Upgrading while the daily clean-up runs no longer risks losing older runs and steps.
- A quality monitor with a "group by" choice now measures each environment, model, prompt version or tag apart, and its alert names the one that dropped. Before, the choice was saved but did nothing. Each group needs its own minimum number of scores before it can alert. New monitors start with all scores together.
- A test set that can't start, or that was cut off halfway by a server restart, now shows as failed. Before, it stayed "queued" or "running" forever.
- Analytics tags now follow the type of page. The dashboard and shared run pages load without Google Tag Manager, and sign-in, setup, checkout and free tool pages count visits and sign-up steps only.
- Of the page's address, the bot check on sign-in now receives only our site and the name of the page, such as `/sign-in`. Signing in, invitations, password resets and terminal sign-in work as before.
- The fix prompt you copy from a failed run now has the steps before the failure with short inputs and outputs, and the request in the user's own words. It no longer shows the agent's name as the request or says the Uncoil tools return every step.
- Steps that start within the same second now keep their real order in Common paths, the agent map, the first error columns and evaluators run on past runs, and project data exports give each step's exact start time. A step that starts in the same millisecond as its parent is listed after it. "Run on past runs" for evaluators no longer fails with an error.
- One very busy run no longer switches off a Free project's API key. A key is paused only after about ten minutes of nonstop overload, the API keys page says so and has a button to turn the same key back on, and the owner gets one email. Plan limits are unchanged.
- Signing in again opens the workspace you were last in, or the team you joined last if you never picked one. A link to a run or project opens it in its own workspace when you are a member. Switching workspace shows its projects at once, without a reload.
- A run that finished without errors but failed a quality check now opens a "Check failed" panel in the trace view, instead of looking fine. When a run is recorded as failed and its step errors were followed by a successful retry, the panel says those errors do not explain the failed status and lists what is missing.
- Billing and quota advice now depends on the kind of step. A tool call such as `charge_card` or `gpt4_invoice` no longer gets "top up your model provider" advice just because it carries a model id or has gpt or gemini in its name. The step box and the copied prompt now give the same advice, and rate limit, server error and timeout advice follows the same rule.
- Evaluation monitors now send their alerts. When scores cross a monitor's line, the project's Slack, Teams and Discord channels get one message, and one more when the scores recover. In between it stays quiet. Before, the alert was saved in the project and no message went out. A score exactly on the line, and an average below it, now count as crossed whatever the recovery line is. An average of a yes/no check is the share that passed, a check that could not run no longer reads as a recovery of an average, and neither grading old runs nor running a test set sets off a monitor. The link in the message opens the traces from that hour.
- Copied fix prompts keep their instructions and verification steps when the trace data is long, mask webhook secrets, restricted keys and values named pwd, passphrase, credential or private_key, and stop trace text from posing as a prompt heading. An unnamed tool step no longer gets model retry advice, and a "command not found" error no longer tells the agent to install a package named in the error text.
- The Failures page no longer misses runs. A run that fails late is sorted again even if it was already marked healthy, imported runs are covered however old they are, and while a failed run is still being sorted the page says so instead of showing "No failed runs". With the page open, a run that failed is usually counted within half a minute.
- Self-hosted: the `run_labels` table gets a `steps` column, added by the app on its first labelling pass. Every stored run is labelled once more after the update, up to 1,000 runs per project every five minutes, newest first.
- The one-line cause of a failed step no longer states things the trace does not show. A timed-out tool says its outcome is unknown and that it may have run, a tool that raised an error quotes the error instead of "returned nothing", and a run with several independent failures lists them instead of saying later steps depended on the first. A run that stops at its step limit after repeating one call now points at that call. A run whose answer repeats a status a lookup tool reported (for example "delivered") is no longer labelled as claiming something it did not do. Every fix prompt now ends with a "How to check the fix" section: a status check first when a write may have run, a key check for auth errors, and how to confirm the fix afterwards. A run with several different failures keeps the specific cause of its first failure and lists the others, and a tool that failed three or more times in one run is named as repeating. A failed step now also shows a likely cause and fix from the same rules as error groups. Fix prompts for a call that failed the same way again and again now say to cap it, and prompts for several independent failures say to fix each one on its own.
- Runs that finished even though some steps failed no longer read as "recovered": the Tracing list and trace header show how many steps failed in red (for example "2 failed steps", with "The run finished, but 2 steps failed along the way" on hover), the row gets a red edge, and the error-rate tile turns red and reads "0 failed · 7 had errors".
- Spans from LiteLLM's OpenTelemetry callback, and from other tools that send messages as `gen_ai.input.messages` and `gen_ai.output.messages`, now show their prompt and reply, and LiteLLM's own `gen_ai.cost.total_cost` is used as the step cost. Before, those spans arrived without content, and inside a larger trace they were skipped as empty. The LiteLLM setup page now shows how to trace every provider behind a LiteLLM proxy with no app changes.
- Spend counters behind cost caps are deleted once nobody has written to them for 30 days, so they no longer pile up. Today's and in-progress caps are unaffected.
- Failed-run messages to Discord, Slack and Teams now wait 90 seconds after the error too. If a retry in the same run completes it, nothing is posted and the alert is marked resolved. A muted alert or a cancelled run posts nothing, and a run that recovers and later fails again posts once more, following the same rule as automations.
- Automations that listen for a run failing now wait 90 seconds after the error and stay quiet if a retry in the same run completes it, so a run that recovers no longer sends a failure message. A run that fails, recovers and fails again inside those 90 seconds sends one message, and a run that recovers and much later fails again is announced again, once.
- A run where an attempt fails and a retry in the same run then succeeds now shows as completed instead of failed, so it no longer counts toward the error rate or failed-run counts. The run keeps a count of the errors it recovered from, and spans that arrive out of order cannot undo a later result.
- Runs that failed a try and then succeeded now carry a small Recovered label in the runs table and the trace header. Hover it to see how many errors the run recovered from.
- The Tracing page now agrees: a run that hit errors and then finished through a retry shows a grey "recovered" status instead of a red error count, and it no longer counts toward the error rate, the error bars in the chart or the activity calendar. The error rate tile names failed and recovered runs apart, and the errors filter still lists both, so a failed tool step inside a recovered run is never hidden.
- A run's finish time is now when its closing step ended rather than when that step started, so an error inside a run that then succeeds no longer leaves the run marked failed.
- The Python SDK now reads a quoted value with a comment after it in `.env` files, such as `UNCOIL_API_KEY="..." # prod`, without keeping the quotes, the same way the TypeScript SDK does.
- On the Tracing page the Columns button shows the same count whether its panel is open or closed. Metadata columns now count once you choose them, so the number no longer jumps when the panel finds metadata keys.
- In the docs, the Next and Previous buttons now follow the sidebar order section by section, and each guide's number shows its place in that order.
- The Send test button for Slack and Teams alerts now gives up after 10 seconds instead of waiting on a channel that does not answer, and no longer follows redirects.
- Failed-run alerts now reach Slack and Microsoft Teams. Before, only the Send test button posted there; real alerts were dropped. Messages link to the run, and a run with several error steps posts once.
- The first-trace and setup-reminder emails now only go to the signed-in account that owns the project.
- The "no trace yet" reminder emails on day one and day three are no longer sent to people whose project already has a trace.
- Screen readers now read out a failed project create on the first setup step and the test span result under "Not seeing anything? Check the connection".
- The answer page on free, open-source agent monitoring now lists the services a self-hosted install needs (Convex, ClickHouse, Inngest and Redis), matching the self-hosting guide.
- The Switch to Uncoil page now states the real Free plan (10k spans a month), and the comparison pages take their Uncoil prices and limits from the pricing page.
- A new Pro or Team subscription could show as Free right after checkout when Stripe's payment events arrived in a certain order. The paid plan now stays in place.
- The contact form now tells screen readers when a request was sent and lets browsers fill in name, email and company. Answers in the site assistant are read aloud as they arrive.
- Homepage polish: the robot at dawn has a thin outline, not a block around it; the sun in the hero keeps clear of the numbered sign; the sun in the desktop menus sets and rises on the other side, never crossing the robot; on phones the log view has no gap, the menu no longer scrolls the page behind it and the closing scene has a full-size sun.
- The pricing calculator now shows the exact run counts of its examples (3,000, 25,000 and 150,000 runs) and of its starting estimate, instead of the nearest slider stop.
- The homepage no longer shows an error page when one of its pixel drawings is measured at zero width, for example in a hidden or very narrow window.
- In the Developers menu, the "Open the quickstart" card now opens the quickstart guide instead of the docs home.
- The traces list topic filter is faster on repeat loads, and the list response now says when a topic was worked out from the newest traces only. The demo project's traces list respects the topic filter.
- Links to the pricing page shared in chat apps and social posts now show the page's own title and description instead of an older summary.
- Health checks of a LiteLLM proxy (`/health/liveliness`, `/health/liveness` and `/health/readiness`) no longer show up as runs or count toward your plan. Model calls through the proxy are kept as before, and so is LiteLLM's `/health`, because it sends paid test calls to your models. Health checks of your own services on the same addresses are kept.
- Feedback and scores sent before their run is stored, for example by an agent that grades its own answer, are now kept and attached when the run arrives. Before, they were refused with a message that pointed at the API key. If the run does not arrive within a day they are dropped, and the project page names the run id. A project can have 1,000 of them waiting; more are refused with a message that says so. A value that does not fit its kind gets an answer that names the problem.

- Removing the sample data now also takes its runs off the Failures page, and never touches a real trace, even one in an environment called `sample`.
- The chart on the Failures page keeps days and hours with no failed runs, so the time line is true.

### SDK changes
- TypeScript SDK: when `login` saves the key to `~/.uncoil/.env` for a coding agent, its last line now says to start a new agent session so the Uncoil plugin picks up the key, instead of telling you to call `init()`.
- TypeScript SDK: `uncoil cost <runId>` prints what each step of a run cost, its share of the total, and how much repeated identical calls wasted. It accepts `--key`, `--region`, `--host` and `--json`.
- TypeScript and Python SDKs 0.8.0: `test-trace` sends a sample run and prints its link, so you can check setup in one step.
- TypeScript and Python SDKs 0.8.0: Spend Guard gets a `safe` preset, a dry run mode that reports what it would have stopped without stopping it, and stop errors that name the limit, the value and the spend.
- TypeScript SDK 0.8.0: `uncoil import` loads past runs from an OTLP JSON traces file, a gateway log export or a usage CSV, with `--dry-run` to preview; it stops cleanly when the key is rate limited.
- TypeScript SDK 0.8.0: `uncoil runs` lists recent runs, and `--failed` / `--since` narrow the list.
- TypeScript SDK 0.8.0: Claude Agent SDK tracing.
- Python SDK 0.8.0: `uncoil report <run_id>` prints a Markdown postmortem of one run to paste into an issue or PR, and `uncoil guard simulate` replays past runs against your spend limits to show what would have been stopped and saved.
- Python SDK 0.8.0: a `debug` option (or `UNCOIL_DEBUG`) prints each span sent or dropped, and `flush_on_exit` sends what is left when the program ends.
- Python SDK 0.8.0: `uncoil init` warns when `.env` files are not gitignored, looking in parent folders up to the git root.
- TypeScript and Python SDKs 0.8.0: after a 429 the SDKs hold sends until `Retry-After` has passed, and invalid environment settings no longer stop your app.
- TypeScript SDK: `uncoil users costs` prints cost, runs and failed runs per end user for a month (`--month 2026-11`) or date range (`--from`, `--to`), with a total line. `--csv` prints the CSV file and `--json` the JSON. Defaults to last calendar month.
- TypeScript SDK: setting `UNCOIL_CAPTURE_CONTENT=false` (or `captureContent: false` on the client) keeps prompts, answers, tool inputs and outputs, error messages, stack traces and feedback text out of everything the SDK sends. Names, timings, tokens, cost, status and error type are still recorded. Metadata you attach yourself is still sent.
- Python SDK: setting `UNCOIL_CAPTURE_CONTENT=false` (or `capture_content=False` on the client) keeps prompts, answers, tool inputs and outputs, error messages, stack traces and feedback text out of everything the SDK sends. Names, timings, tokens, cost, status and error type are still recorded. Metadata you attach yourself is still sent.
- Python SDK: `uncoil tail` prints the runs from the last hour, then each new run as it arrives, with the first error under a failed run. It accepts `--key`, `--region`, `--host` and `--json`.
- TypeScript and Python SDKs: setting `UNCOIL_DISABLED=1` (or `enabled: false` / `enabled=False` on the client) turns the client into a no-op for staging, tests and CI. Your code still runs; nothing is sent and no warnings are printed.
- A step whose cost is not a usable number, such as NaN from a cost function in SDK 0.8.1, is saved instead of refused, and the trace shows "cost unknown". When the step has token counts and the model has a price, that price is used.
- When a step was saved but its run could not be updated, sending the step again no longer saves it twice.
- Tracing and Sessions show the customer's newest message for more kinds of chats: LangChain messages, the arguments of a Python function, and chats that end on a tool result. An older message is no longer shown as the newest.

### Breaking changes
- None.

### Migrations
- None.

### Security and operations
- More secrets are hidden before a step, an error or a shared run is stored or shown, and errors keep their codes, order numbers and reasons. No automatic rule finds every secret, so leave out the ones you don't need to send.
- Secrets in errors that were stored earlier are hidden when you open the run, the trace list or an error group. What is stored does not change.
- The homepage, security page and privacy policy now describe encryption, masking and admin checks the same way.
- Emails no longer stop when the main email provider hits its daily limit or is down: sign-up, password reset, invite and alert emails go out through a second provider (Brevo) instead.
- Near the daily email limit, weekly summaries, setup reminders and other routine emails step aside so sign-up, password reset, invite and alert emails still go out.

### Known limitations
- None.

### Deployment and rollback
- No deployment or publication is associated with this unreleased entry.

## [0.2.0] — 2026-09-03

### Features
- Added release and environment context support across the TypeScript and Python SDKs.
- Added repository, compatibility, release, and regional documentation foundations.

### Fixes
- Corrected SDK quickstart terminology and package usage documentation.

### SDK changes
- Added `release`, `environment`, `deploymentId`, `sessionId`, `endUserId`, and `tags` context fields.

### Breaking changes
- None.

### Migrations
- Existing SDK payloads remain accepted; new context fields are optional.

### Security and operations
- Documented release metadata, generated Convex binding checks, and regional processing limitations.

### Known limitations
- EU asynchronous processing still uses US-based Inngest infrastructure.
- This entry is a local release record until a verified release commit is published.

### Deployment and rollback
- Follow `docs/releasing.md`; application rollback does not automatically roll back Convex data or schema.
