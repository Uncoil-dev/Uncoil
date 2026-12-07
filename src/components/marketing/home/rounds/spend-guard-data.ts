// The stop lines the Spend Guard section shows, word for word as the SDK prints them for these example runs
// (the docs link the SDK appends is left off). spend-guard.test.ts replays the runs to keep them true.
export const LOOP_STOP = "Uncoil guard stopped the run (loop_stop): \"search_docs\" already ran 3 times in a row with the same result. [reason repeated_action; limit 3; reached 3; spent $0.0002, 0 tokens, 4 steps]";
export const CAP_STOP = "Uncoil guard stopped the run (cost_cap): The next step could take the run over its cost cap. [reason max_cost_usd; limit $5; reached $5.9; spent $4.72, 570000 tokens, 4 steps]";
export const KILL_STOP = "Uncoil guard stopped the run (kill_switch): Agent \"support-agent\" stopped by kill switch. [reason killed; scope agent; spent $0, 0 tokens, 0 steps]";
