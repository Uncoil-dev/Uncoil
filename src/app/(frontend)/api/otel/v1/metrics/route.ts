import { unsupportedSignalResponse } from "../../unsupported-signal.ts";

// Accepts the request so exporters sharing one endpoint do not error-loop; nothing is stored.
export function POST(request: Request) {
  return unsupportedSignalResponse(request, "metrics");
}
