/** An explicit option wins; otherwise UNCOIL_CAPTURE_CONTENT decides. Unset or unknown values capture. */
export declare function resolveCaptureContent(option?: boolean): boolean;
/** Return the span without message text. Ingestion needs input or output present, so both stay as empty strings. */
export declare function stripSpanContent<T extends object>(span: T): T;
/**
 * Keep only the known content-free feedback fields, so any text field added later is left out by default.
 * A string value is replaced unless the score is categorical, because only categories are content-free.
 */
export declare function stripFeedbackContent<T extends object>(body: T): T;
