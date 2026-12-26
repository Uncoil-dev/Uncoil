/**
 * The model names the setup guides use, in one place. Providers retire models, and a guide that names a
 * retired one fails on the reader's first call. Check the provider's deprecation page before changing a name.
 */
export const GUIDE_MODELS = {
  claude: "claude-sonnet-5-5",
  deepseek: "deepseek-flash",
  gemini: "gemini-3.8-flash",
  groq: "openai/gpt-oss-120b",
  /** In Chat Completions this model takes tools only with reasoning_effort "none". The Responses API has no such rule. */
  openai: "gpt-6-luna",
} as const;
