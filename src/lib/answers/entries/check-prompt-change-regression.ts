import type { Answer } from "../types";

export const checkPromptChangeRegression: Answer = {
  slug: "check-prompt-change-regression",
  question: "How do I check if a prompt change made my agent worse?",
  title: "Checking a prompt change for regressions",
  answer:
    "Label runs with a release so you can compare before and after, then run the old and new prompt on the same dataset and compare the results row by row. Write down what counts as a pass before you run the new version.",
  steps: [
    { heading: "Tag runs with a release", body: "Set the release field on your client or spans, using a sortable value such as a version number or date, so runs from before and after the change line up." },
    { heading: "Compare cost, errors and latency", body: "Compare the runs of the two releases on cost, failed runs and speed to see what changed in live traffic." },
    { heading: "Replay a dataset", body: "Build a dataset from representative traces and known failures. Create one experiment with the prompt version you ship today and another with the changed version or model." },
    { heading: "Read the comparison", body: "The comparison lists matches against the expected answer, average score, average speed, cost and failed rows, and marks each row Better, Worse, Same, Changed or Not run." },
    { heading: "Apply a release gate", body: "Write the gate before you run the candidate, for example no Worse rows and no more failed rows than the baseline. Promote only when it passes." },
  ],
  table: {
    caption: "What each check tells you",
    columns: ["Check", "Compares", "Best for"],
    rows: [
      ["Release tags on live runs", "Cost, errors and latency across releases", "Spotting changes in real traffic"],
      ["Dataset experiments", "Baseline and candidate on the same rows", "Judging a change before it ships"],
      ["Release gate", "Comparison totals against limits you set", "Deciding whether to promote"],
    ],
  },
  points: [
    { heading: "Keep the dataset fixed", body: "Every edit to a dataset raises its version. Leave it unchanged while you compare so both runs see the same rows." },
    { heading: "Add expected answers", body: "Rows with an expected answer can be marked Better or Worse. Rows without one can only be marked Changed, so read those by hand." },
    { heading: "Uncoil shows evidence", body: "A comparison does not block a release by itself. The team decides whether the gate passed." },
  ],
  link: { href: "/docs/release-gates", label: "Read the release gates docs" },
  related: [
    { href: "/docs/datasets", label: "Build evaluation datasets" },
    { href: "/docs/tags-and-metadata", label: "Tags and metadata" },
    { href: "/answers/debug-failing-ai-agent-run", label: "Debugging a failing AI agent run" },
  ],
};
