import type { NextRequest } from "next/server";

const SANE_REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/** Returns the incoming X-Request-Id when it is a short plain token, otherwise a fresh UUID. */
export function resolveRequestId(request: Request): string {
  const incoming = request.headers.get("x-request-id")?.trim();
  return incoming && SANE_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
}

/** Wraps a route handler so every response it returns carries an X-Request-Id header. */
export function withRequestId(handler: (request: NextRequest) => Promise<Response>) {
  return async (request: NextRequest): Promise<Response> => {
    const requestId = resolveRequestId(request);
    const response = await handler(request);
    response.headers.set("X-Request-Id", requestId);
    return response;
  };
}
