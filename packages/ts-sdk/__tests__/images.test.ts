import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, span } from "../src/index";
import { extractImages, hideImageData, MAX_IMAGE_CHARS, MAX_IMAGES_PER_SPAN } from "../src/images";

const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
let sent: Array<Record<string, any>> = [];
const spans = () => sent;

beforeEach(() => {
  sent = [];
  delete process.env.UNCOIL_CAPTURE_IMAGES;
  delete process.env.UNCOIL_CAPTURE_CONTENT;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

const make = (config: Record<string, unknown> = {}) => new UncoilClient({ apiKey: KEY, projectId: "proj_1", ...config });
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

describe("extractImages", () => {
  it("moves Anthropic, OpenAI and Gemini inline images into attachments and leaves a reference", () => {
    const input = [
      { role: "user", content: [
        { type: "text", text: "what is this?" },
        { type: "image", source: { type: "base64", media_type: "image/png", data: PNG } },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${PNG}` } },
        { type: "image_url", image_url: "https://example.com/cat.png" },
      ] },
      { role: "user", parts: [{ inlineData: { mimeType: "image/webp", data: PNG } }] },
    ];
    const { value, images } = extractImages(input);
    expect(images.map((i) => i.mediaType)).toEqual(["image/png", "image/jpeg", "image/webp"]);
    expect(images.every((i) => i.data === PNG)).toBe(true);
    const text = JSON.stringify(value);
    expect(text).not.toContain(PNG);
    expect(text).toContain("uncoil-image:0");
    expect(text).toContain("uncoil-image:2");
    expect(text).toContain("https://example.com/cat.png");
    expect(JSON.stringify(input)).toContain(PNG); // the caller's object is untouched
  });

  it("sends only the size for an image over the limit and caps the count", () => {
    const big = "A".repeat(MAX_IMAGE_CHARS + 1);
    const parts = Array.from({ length: MAX_IMAGES_PER_SPAN + 2 }, () => ({ type: "image", source: { type: "base64", media_type: "image/png", data: PNG } }));
    const { images } = extractImages([{ type: "image", source: { type: "base64", media_type: "image/png", data: big } }, ...parts]);
    expect(images[0]).toMatchObject({ omitted: "too_large", bytes: big.length });
    expect(images[0].data).toBeUndefined();
    expect(images.filter((i) => i.data).length).toBe(MAX_IMAGES_PER_SPAN);
    expect(images.at(-1)?.omitted).toBe("too_many");
  });
});

describe("image capture in spans", () => {
  const input = [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: PNG } }] }];

  it("sends the image as an attachment and keeps the input small when image capture is on", async () => {
    const client = make({ captureImages: true });
    await span("look", async () => "ok", { input, client });
    await client.flush();
    const body = spans()[0];
    expect(body.attachments).toEqual([{ kind: "image", mediaType: "image/png", data: PNG, bytes: PNG.length }]);
    expect(body.input).not.toContain(PNG);
  });

  it("sends only a note unless captureImages is on, and nothing when content capture is off", async () => {
    const off = make();
    await span("look", async () => "ok", { input, client: off });
    await off.flush();
    expect(spans()[0].attachments).toEqual([{ kind: "image", mediaType: "image/png", bytes: PNG.length, omitted: "disabled" }]);
    expect(JSON.stringify(spans()[0])).not.toContain(PNG);

    sent = [];
    const none = make({ captureContent: false });
    await span("look", async () => "ok", { input, client: none });
    await none.flush();
    expect(spans()[0].attachments).toBeUndefined();
    expect(JSON.stringify(spans()[0])).not.toContain(PNG);
  });

  it("follows UNCOIL_CAPTURE_IMAGES", async () => {
    for (const [value, omitted] of [["true", undefined], ["1", undefined], ["off", "disabled"], ["maybe", "disabled"]]) {
      sent = [];
      process.env.UNCOIL_CAPTURE_IMAGES = value;
      const client = make();
      await span("look", async () => "ok", { input, client });
      await client.flush();
      expect(spans()[0].attachments[0].omitted).toBe(omitted);
    }
  });

  const bytes = Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0));
  class Part { constructor(public blob: string) {} }
  it.each<[string, unknown]>([
    ["a Vercel AI SDK image part", { type: "image", image: PNG }],
    ["a Vercel AI SDK file part", { type: "file", mediaType: "image/png", data: PNG }],
    ["an MCP tool result", { content: [{ type: "image", mimeType: "image/png", data: PNG }] }],
    ["bytes", { type: "image", image: bytes }],
    ["a Buffer", { type: "image", image: Buffer.from(bytes) }],
    ["a class instance", new Part(PNG)],
    ["JSON text", JSON.stringify([{ image: PNG }, { image: `data:image/png;base64,${PNG}` }])],
    ["an image in a text", `![chart](data:image/png;base64,${PNG}) is up 4%`],
  ])("leaves the image out of the input and output by default: %s", async (_name, value) => {
    const client = make();
    await span("look", async () => value, { input: { note: "kept", value }, client });
    await client.flush();
    for (const text of [spans()[0].input, spans()[0].output]) {
      expect(text).toContain("[image not sent]");
      expect(text).not.toContain(PNG.slice(0, 24));
      expect(text).not.toMatch(/137,80|:137/);
    }
    expect(spans()[0].input).toContain("kept");
  });

  it("recognises common image files and leaves other text alone", () => {
    const file = (head: number[]) => Buffer.from([...head, ...Array.from({ length: 90 }, (_, i) => (i * 37) % 251)]).toString("base64");
    const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
    for (const head of [[0xff, 0xd8, 0xff, 0xe0], ascii("GIF89a"), [...ascii("RIFF"), 9, 8, 7, 6, ...ascii("WEBPVP8 ")], [0, 0, 0, 32, ...ascii("ftypavif")], [0, 0, 0, 24, ...ascii("ftypheic")], [0x49, 0x49, 0x2a, 0], [0x42, 0x4d, 9, 8, 7, 0, 0, 0, 0, 0]]) {
      expect(hideImageData(`"${file(head)}"`)).toBe('"[image not sent]"');
    }
    const wrapped = file([0xff, 0xd8, 0xff, 0xe0]).replace(/(.{76})/g, "$1\n");
    expect(hideImageData(JSON.stringify(wrapped))).not.toContain(wrapped.slice(0, 40));
    for (const text of ["see /9j/ and https://example.com/a.png", '{"ids":[137,80,12]}', file(ascii("%PDF-1.7")), "x".repeat(5000)]) expect(hideImageData(text)).toBe(text);
  });
});
