// Decodes an OTLP/HTTP protobuf ExportTraceServiceRequest into the OTLP JSON shape the
// OTel route already handles (hex ids, nanosecond times as strings, AnyValue objects).
// Only the fields the route reads are decoded; unknown fields are skipped.

type Json = Record<string, unknown>;

const WIRE_VARINT = 0;
const WIRE_FIXED64 = 1;
const WIRE_LEN = 2;
const WIRE_FIXED32 = 5;

const MAX_DEPTH = 32;

class Reader {
  pos = 0;
  readonly buf: Uint8Array;
  readonly end: number;

  constructor(buf: Uint8Array) {
    this.buf = buf;
    this.end = buf.length;
  }

  get done() {
    return this.pos >= this.end;
  }

  varint(): bigint {
    let result = BigInt(0);
    for (let shift = BigInt(0); shift < BigInt(70); shift += BigInt(7)) {
      if (this.pos >= this.end) throw new Error("Truncated varint");
      const byte = this.buf[this.pos++];
      result |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return BigInt.asUintN(64, result);
    }
    throw new Error("Varint is too long");
  }

  fixed64(): bigint {
    if (this.pos + 8 > this.end) throw new Error("Truncated fixed64");
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getBigUint64(0, true);
  }

  double(): number {
    if (this.pos + 8 > this.end) throw new Error("Truncated double");
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getFloat64(0, true);
  }

  bytes(): Uint8Array {
    const length = Number(this.varint());
    if (!Number.isSafeInteger(length) || this.pos + length > this.end) throw new Error("Truncated field");
    const slice = this.buf.subarray(this.pos, this.pos + length);
    this.pos += length;
    return slice;
  }

  skip(wire: number) {
    if (wire === WIRE_VARINT) this.varint();
    else if (wire === WIRE_FIXED64) this.fixed64();
    else if (wire === WIRE_LEN) this.bytes();
    else if (wire === WIRE_FIXED32) {
      if (this.pos + 4 > this.end) throw new Error("Truncated fixed32");
      this.pos += 4;
    } else throw new Error(`Unsupported wire type ${wire}`);
  }
}

const utf8 = new TextDecoder();
const text = (bytes: Uint8Array) => utf8.decode(bytes);
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

// Calls onField for each field of a message; onField returns false for fields it ignores.
function readMessage(bytes: Uint8Array, onField: (field: number, wire: number, reader: Reader) => boolean) {
  const reader = new Reader(bytes);
  while (!reader.done) {
    const tag = Number(reader.varint());
    const field = tag >>> 3;
    const wire = tag & 7;
    if (field === 0) throw new Error("Invalid field number");
    if (!onField(field, wire, reader)) reader.skip(wire);
  }
}

function push(target: Json, key: string, value: unknown) {
  ((target[key] ??= []) as unknown[]).push(value);
}

function decodeAnyValue(bytes: Uint8Array, depth: number): Json {
  if (depth > MAX_DEPTH) throw new Error("Value is nested too deeply");
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.stringValue = text(r.bytes());
    else if (field === 2 && wire === WIRE_VARINT) out.boolValue = r.varint() !== BigInt(0);
    else if (field === 3 && wire === WIRE_VARINT) out.intValue = BigInt.asIntN(64, r.varint()).toString();
    else if (field === 4 && wire === WIRE_FIXED64) out.doubleValue = r.double();
    else if (field === 5 && wire === WIRE_LEN) out.arrayValue = decodeValueList(r.bytes(), "values", depth, false);
    else if (field === 6 && wire === WIRE_LEN) out.kvlistValue = decodeValueList(r.bytes(), "values", depth, true);
    else if (field === 7 && wire === WIRE_LEN) out.bytesValue = Buffer.from(r.bytes()).toString("base64");
    else return false;
    return true;
  });
  return out;
}

function decodeValueList(bytes: Uint8Array, key: string, depth: number, keyed: boolean): Json {
  const out: Json = { [key]: [] };
  readMessage(bytes, (field, wire, r) => {
    if (field !== 1 || wire !== WIRE_LEN) return false;
    const item = r.bytes();
    push(out, key, keyed ? decodeKeyValue(item, depth + 1) : decodeAnyValue(item, depth + 1));
    return true;
  });
  return out;
}

function decodeKeyValue(bytes: Uint8Array, depth = 0): Json {
  const out: Json = { key: "", value: {} };
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.key = text(r.bytes());
    else if (field === 2 && wire === WIRE_LEN) out.value = decodeAnyValue(r.bytes(), depth + 1);
    else return false;
    return true;
  });
  return out;
}

function decodeAttributes(target: Json, field: number, wire: number, r: Reader, attrField = "attributes"): boolean {
  if (wire !== WIRE_LEN) return false;
  push(target, attrField, decodeKeyValue(r.bytes()));
  return true;
}

function decodeEvent(bytes: Uint8Array): Json {
  const out: Json = { name: "" };
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_FIXED64) out.timeUnixNano = r.fixed64().toString();
    else if (field === 2 && wire === WIRE_LEN) out.name = text(r.bytes());
    else if (field === 3) return decodeAttributes(out, field, wire, r);
    else return false;
    return true;
  });
  return out;
}

function decodeLink(bytes: Uint8Array): Json {
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.traceId = hex(r.bytes());
    else if (field === 2 && wire === WIRE_LEN) out.spanId = hex(r.bytes());
    else if (field === 3 && wire === WIRE_LEN) out.traceState = text(r.bytes());
    else if (field === 4) return decodeAttributes(out, field, wire, r);
    else return false;
    return true;
  });
  return out;
}

function decodeStatus(bytes: Uint8Array): Json {
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => {
    if (field === 2 && wire === WIRE_LEN) out.message = text(r.bytes());
    else if (field === 3 && wire === WIRE_VARINT) out.code = Number(r.varint());
    else return false;
    return true;
  });
  return out;
}

function decodeSpan(bytes: Uint8Array): Json {
  const out: Json = { traceId: "", spanId: "", name: "", kind: 0 };
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.traceId = hex(r.bytes());
    else if (field === 2 && wire === WIRE_LEN) out.spanId = hex(r.bytes());
    else if (field === 3 && wire === WIRE_LEN) out.traceState = text(r.bytes());
    else if (field === 4 && wire === WIRE_LEN) {
      const parent = hex(r.bytes());
      // JSON exporters leave the parent out for a root span; an empty id means the same here.
      if (parent) out.parentSpanId = parent;
    } else if (field === 5 && wire === WIRE_LEN) out.name = text(r.bytes());
    else if (field === 6 && wire === WIRE_VARINT) out.kind = Number(r.varint());
    else if (field === 7 && wire === WIRE_FIXED64) out.startTimeUnixNano = r.fixed64().toString();
    else if (field === 8 && wire === WIRE_FIXED64) out.endTimeUnixNano = r.fixed64().toString();
    else if (field === 9) return decodeAttributes(out, field, wire, r);
    else if (field === 11 && wire === WIRE_LEN) push(out, "events", decodeEvent(r.bytes()));
    else if (field === 13 && wire === WIRE_LEN) push(out, "links", decodeLink(r.bytes()));
    else if (field === 15 && wire === WIRE_LEN) out.status = decodeStatus(r.bytes());
    else return false;
    return true;
  });
  return out;
}

function decodeScope(bytes: Uint8Array): Json {
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.name = text(r.bytes());
    else if (field === 2 && wire === WIRE_LEN) out.version = text(r.bytes());
    else return false;
    return true;
  });
  return out;
}

function decodeScopeSpans(bytes: Uint8Array): Json {
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.scope = decodeScope(r.bytes());
    else if (field === 2 && wire === WIRE_LEN) push(out, "spans", decodeSpan(r.bytes()));
    else return false;
    return true;
  });
  return out;
}

function decodeResource(bytes: Uint8Array): Json {
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => (field === 1 ? decodeAttributes(out, field, wire, r) : false));
  return out;
}

function decodeResourceSpans(bytes: Uint8Array): Json {
  const out: Json = {};
  readMessage(bytes, (field, wire, r) => {
    if (field === 1 && wire === WIRE_LEN) out.resource = decodeResource(r.bytes());
    else if (field === 2 && wire === WIRE_LEN) push(out, "scopeSpans", decodeScopeSpans(r.bytes()));
    else return false;
    return true;
  });
  return out;
}

/** Decodes protobuf bytes into OTLP JSON; throws an Error when the bytes are not valid protobuf. */
export function decodeTracesRequest(bytes: Uint8Array): { resourceSpans: Json[] } {
  const resourceSpans: Json[] = [];
  readMessage(bytes, (field, wire, r) => {
    if (field !== 1 || wire !== WIRE_LEN) return false;
    resourceSpans.push(decodeResourceSpans(r.bytes()));
    return true;
  });
  return { resourceSpans };
}

/** Encodes an ExportTraceServiceResponse; empty unless some spans were rejected. Exporters log `message` (partial_success). */
export function encodeTracesResponse(rejectedSpans = 0, message = ""): Uint8Array {
  if (rejectedSpans <= 0) return new Uint8Array(0);
  const varint = (value: number) => {
    const bytes: number[] = [];
    let n = BigInt(Math.floor(value));
    while (n > BigInt(0x7f)) {
      bytes.push(Number(n & BigInt(0x7f)) | 0x80);
      n >>= BigInt(7);
    }
    return [...bytes, Number(n)];
  };
  const text = new TextEncoder().encode(message);
  const partial = [0x08, ...varint(rejectedSpans), ...(text.length > 0 ? [0x12, ...varint(text.length), ...text] : [])];
  return Uint8Array.from([0x0a, ...varint(partial.length), ...partial]);
}
