import { expectTypeOf, test } from "vitest";
import { UncoilMastraExporter, uncoilMiddleware, type FeedbackOptions, type ScoreOptions, type UncoilClient } from "../src/index";

test("feedback and score options can be named in wrappers", () => {
  expectTypeOf<Parameters<UncoilClient["feedback"]>[2]>().toEqualTypeOf<FeedbackOptions | undefined>();
  expectTypeOf<Parameters<UncoilClient["score"]>[3]>().toEqualTypeOf<ScoreOptions | undefined>();
  expectTypeOf<FeedbackOptions["kind"]>().toEqualTypeOf<"thumb" | "star" | "text" | undefined>();
});

// The shapes that AI SDK 6 and Mastra check an argument against, cut down to the parts that differ from ours.
type AiSdk6Middleware = {
  readonly specificationVersion: "v3";
  wrapGenerate?: (options: { doGenerate: () => PromiseLike<{ content: string[] }>; doStream: () => PromiseLike<{ stream: ReadableStream<string> }>; params: { prompt: string }; model: { modelId: string } }) => PromiseLike<{ content: string[] }>;
  wrapStream?: (options: { doGenerate: () => PromiseLike<{ content: string[] }>; doStream: () => PromiseLike<{ stream: ReadableStream<string> }>; params: { prompt: string }; model: { modelId: string } }) => PromiseLike<{ stream: ReadableStream<string> }>;
};
type MastraExporter = {
  name: string;
  exportTracingEvent(event: { type: "span_started"; exportedSpan: { id: string; attributes?: { agentId?: string } | { usage?: { inputTokens?: number } } } }): Promise<void>;
  flush(): Promise<void>;
  shutdown(): Promise<void>;
};

test("the framework integrations fit the frameworks' own types", () => {
  expectTypeOf(uncoilMiddleware()).toExtend<AiSdk6Middleware>();
  expectTypeOf<UncoilMastraExporter>().toExtend<MastraExporter>();
});
