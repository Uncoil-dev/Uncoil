/**
 * Next.js bundles the model libraries into the app, and init() only reaches the copies in node_modules.
 * Every place that tells TypeScript people to call init() also shows this next.config line and the file
 * where a Next.js app starts.
 */
export const NEXTJS_CODE = `// Next.js: move init() to instrumentation.ts and delete both lines with tracing.
// In next.config:
//   serverExternalPackages: [
//     "@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk",
//   ],
// Full code: https://www.uncoil.dev/integrations/nextjs`;
