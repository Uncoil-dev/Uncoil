// The three tap questions on the "Help us out?" card, shared by the card and the server check.
export const SURVEY_QUESTIONS = [
  {
    id: "heardFrom",
    question: "How did you hear about us?",
    options: ["Google", "GitHub", "Reddit", "Hacker News", "X", "LinkedIn", "An AI assistant", "A friend or coworker", "Blog post", "Somewhere else"],
  },
  {
    id: "building",
    question: "What are you building?",
    options: ["Support bot", "Research agent", "Coding agent", "Workflow automation", "RAG or search", "Something else"],
  },
  {
    id: "teamSize",
    question: "How big is your team?",
    options: ["Just me", "2 to 5", "6 to 20", "21 to 100", "Over 100"],
  },
] as const;

export type SurveyAnswers = { heardFrom: string; building: string; teamSize: string };
export type SurveyState = { surveyStatus: "answered" | "skipped" | null; surveySkips: number; firstFixAt: number | null; fixRatedAt: number | null } | null;

/** True when every answer is one of the offered taps. */
export function validSurveyAnswers(answers: SurveyAnswers): boolean {
  return SURVEY_QUESTIONS.every((q) => (q.options as readonly string[]).includes(answers[q.id]));
}

/**
 * Whether to show the card: never once answered, first time after the first trace,
 * and once more after a skip, but only after the person's first fix.
 */
export function shouldAskSurvey(state: SurveyState, hasTrace: boolean): boolean {
  if (!hasTrace) return false;
  if (!state || state.surveyStatus === null) return true;
  if (state.surveyStatus === "answered") return false;
  return state.surveySkips < 2 && state.firstFixAt !== null;
}
