/** What a failed step of a phone call says after its reason: whether the agent claimed it had worked. */
export const TOLD_IT_WORKED = "The agent told the caller it was done.";
export const NEVER_WENT_THROUGH = "It never went through.";

/** Matches that sentence at the end of an error, in JavaScript and in ClickHouse. The cause is the same with either, so grouping leaves it out. */
export const CALL_ENDING = `[.]? (${[TOLD_IT_WORKED, NEVER_WENT_THROUGH].map((text) => text.replaceAll(".", "[.]")).join("|")})$`;

/** The scope names of the exports made from finished Retell and Vapi calls. */
export const CALL_SCOPES = new Set(["uncoil-retell", "uncoil-vapi"]);
