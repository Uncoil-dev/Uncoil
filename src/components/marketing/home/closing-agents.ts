/** The closing's agent picker: four common agents, each with the way it usually breaks. */
export type PickAgent = {
  id: "support" | "research" | "booking" | "coding";
  name: string;
  does: string;
  breaks: string;
};

export const PICK_AGENTS: readonly PickAgent[] = [
  { id: "support", name: "Support", does: "Orders, refunds, account questions.", breaks: "A search came back empty, so it guessed the policy." },
  { id: "research", name: "Research", does: "Searches, reads, writes the report.", breaks: "A retry loop kept paying for the same answer." },
  { id: "booking", name: "Booking", does: "Calendars, holds, payments.", breaks: "A payment call hung for 30 seconds." },
  { id: "coding", name: "Coding", does: "Reads the repo, edits, runs the tests.", breaks: "It edited the wrong file, then the tests failed." },
];

/** The main button's words once an agent is picked. */
export const startLabel = (a: PickAgent) => `Start free with your ${a.name.toLowerCase()} agent`;

/** Where the button goes: sign-up, remembering which agent was picked. */
export const startPath = (a: PickAgent) => `/sign-up?agent=${a.id}`;
