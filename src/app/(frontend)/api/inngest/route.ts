import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest";
import { inngestFunctions } from "@/inngest/functions";

/**
 * Inngest serve route — handles all Inngest lifecycle events
 * (function registration, execution, retries, etc.)
 */
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: inngestFunctions,
});
