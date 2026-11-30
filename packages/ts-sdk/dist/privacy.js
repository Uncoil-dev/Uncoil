"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveCaptureContent = resolveCaptureContent;
exports.stripSpanContent = stripSpanContent;
exports.stripFeedbackContent = stripFeedbackContent;
/**
 * Switch that keeps message content out of everything the SDK sends.
 * With content capture off, spans keep names, timings, token counts, cost, status and the error type;
 * prompts, answers, tool inputs and outputs, error messages, stack traces and feedback text are left out. Metadata you attach yourself is still sent.
 */
const env_1 = require("./env");
const FALSE_VALUES = new Set(["false", "0", "no", "off"]);
/** An explicit option wins; otherwise UNCOIL_CAPTURE_CONTENT decides. Unset or unknown values capture. */
function resolveCaptureContent(option) {
    if (option !== undefined)
        return option;
    return !FALSE_VALUES.has(((0, env_1.readEnv)("UNCOIL_CAPTURE_CONTENT") ?? "").trim().toLowerCase());
}
/** Return the span without message text. Ingestion needs input or output present, so both stay as empty strings. */
function stripSpanContent(span) {
    const copy = { ...span };
    delete copy.errorMessage;
    delete copy.stackTrace;
    delete copy.attachments;
    const metadata = { ...(copy.metadata && typeof copy.metadata === "object" ? copy.metadata : {}) };
    // Provider wrappers record streamed tool calls here; the arguments are model-written content, the names are not.
    if (Array.isArray(metadata.toolCalls)) {
        metadata.toolCalls = metadata.toolCalls.map((call) => {
            if (!call || typeof call !== "object")
                return call;
            const { arguments: _arguments, ...rest } = call;
            return rest;
        });
    }
    return { ...copy, input: "", output: "", metadata: { ...metadata, contentRecorded: false } };
}
const FEEDBACK_KEYS = ["projectId", "traceId", "spanId", "kind", "name", "value", "dataType", "endUserId", "dedupeKey"];
/**
 * Keep only the known content-free feedback fields, so any text field added later is left out by default.
 * A string value is replaced unless the score is categorical, because only categories are content-free.
 */
function stripFeedbackContent(body) {
    const source = body;
    const copy = {};
    for (const key of FEEDBACK_KEYS)
        if (key in source)
            copy[key] = source[key];
    if (typeof copy.value === "string" && copy.dataType !== "categorical")
        copy.value = "[not recorded]";
    return copy;
}
