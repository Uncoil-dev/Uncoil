import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UncoilClient, span } from "../src/index";
import { extractImages, MAX_IMAGE_CHARS, MAX_IMAGES_PER_SPAN } from "../src/images";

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

  it("sends the image as an attachment and keeps the input small", async () => {
    const client = make();
    await span("look", async () => "ok", { input, client });
    await client.flush();
    const body = spans()[0];
    expect(body.attachments).toEqual([{ kind: "image", mediaType: "image/png", data: PNG, bytes: PNG.length }]);
    expect(body.input).not.toContain(PNG);
  });

  it("sends only a note when captureImages is off, and nothing when content capture is off", async () => {
    const off = make({ captureImages: false });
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
    process.env.UNCOIL_CAPTURE_IMAGES = "off";
    const client = make();
    await span("look", async () => "ok", { input, client });
    await client.flush();
    expect(spans()[0].attachments[0].omitted).toBe("disabled");
  });
});
