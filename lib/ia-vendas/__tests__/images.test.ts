import sharp from "sharp";
import { analysisPhotos, previewImage, prepareImagePreview } from "../images";
import OpenAI, { toFile } from "openai";
import { query } from "@/lib/database/sql";
import { recordImageGenerationFailure } from "@/lib/dev/health";
import { reserveImage, releaseImage } from "../runs";
import { IaImageLimitReached } from "../access";
import { LIMITS } from "../config";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import type { Data } from "../types";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
jest.mock("../data", () => ({ imageUrl: jest.fn() }));
jest.mock("../files", () => ({}));
jest.mock("../runs", () => ({ reserveImage: jest.fn(), releaseImage: jest.fn() }));
jest.mock("../imagePolicy", () => ({ imageAllowed: jest.fn().mockResolvedValue(true), approvedImageStyles: jest.fn().mockResolvedValue({}), resolveImageStyle: jest.fn().mockReturnValue({}) }));
jest.mock("@/lib/dev/health", () => ({ recordImageGenerationFailure: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/api/openAiFeatureKeys", () => ({ openAiFeatureKey: jest.fn().mockReturnValue("test-key") }));
jest.mock("openai", () => ({ __esModule: true, default: jest.fn(), toFile: jest.fn() }));
jest.mock("../actions", () => ({}));
const download = jest.fn();
let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#b06020" } }).png().toBuffer();
});
beforeEach(() => {
  process.env.SUPABASE_URL = "https://own.supabase.co";
  download.mockReset().mockResolvedValue({ data: { arrayBuffer: async () => png }, error: null });
  (createSupabaseServerClient as jest.Mock).mockReturnValue({ storage: { from: jest.fn().mockReturnValue({ download }) } });
});
const context = (items: Data[], products: Data[] = []): Data => ({
  entities: { items: { rows: items } }, sales: { products }, coverage: {},
});
test("samples the product review photos by observed revenue as low-detail visual inputs", async () => {
  const items = Array.from({ length: 97 }, (_, i) => ({ id: `item-${i}`, name: `Produto ${i}`, image_path: `owner/${i}.png` }));
  const ctx = context(items, [
    { item_id: "item-96", units: 20, gross_cents: 20000 },
    { item_id: "item-0", units: 2, gross_cents: 90000 },
  ]);
  const parts = await analysisPhotos(ctx);
  expect(download).toHaveBeenCalledTimes(LIMITS.analysisPhotos);
  expect(parts.filter((p) => p.type === "input_image")).toHaveLength(LIMITS.analysisPhotos);
  expect(parts[0].text).toContain('"item_id":"item-0"');
  expect(parts[2].text).toContain('"item_id":"item-96"');
  expect(ctx.coverage.image_photos).toMatchObject({
    loaded: LIMITS.analysisPhotos,
    total: 97,
    not_reviewed: 97 - LIMITS.analysisPhotos,
    complete: false,
  });
  expect(ctx.image_review.photos.find((p: Data) => p.item_id === "item-96")).toMatchObject({
    width: 1200,
    height: 800,
    status: "loaded",
    units: 20,
  });
  expect(parts[1].detail).toBe("low");
  const actual = await sharp(Buffer.from(parts[1].image_url.split(",")[1], "base64")).metadata();
  expect(actual.width).toBe(640);
  expect(actual.height).toBe(427);
  expect(items[0].id).toBe("item-0");
});
test("shared catalog photos use one input while retaining every reviewed product", async () => {
  const ctx = context(["a", "b"].map(id => ({ id, name: id, image_path: "shared.jpg" })));
  const parts = await analysisPhotos(ctx);
  expect(download).toHaveBeenCalledTimes(1);
  expect(parts).toHaveLength(2);
  expect(parts[0].text).toContain('"item_id":"a"');
  expect(parts[0].text).toContain('"item_id":"b"');
  expect(ctx.image_review).toMatchObject({ loaded: 2, inputs: 1, unavailable: 0 });
  expect(ctx.image_review.photos.map((photo: Data) => photo.status)).toEqual(["loaded", "loaded"]);
});
test("unavailable and out-of-stock products do not displace the leading available photos", async () => {
  const ctx = context([
    { id: "hidden", name: "Oculto", image_path: "owner/hidden.png", is_available: false },
    { id: "empty", name: "Sem estoque", image_path: "owner/empty.png", stock_enabled: true, stock_quantity: 0 },
    { id: "available", name: "Disponível", image_path: "owner/available.png" },
  ], [{ item_id: "hidden", gross_cents: 900000 }, { item_id: "empty", gross_cents: 800000 }]);
  await analysisPhotos(ctx);
  expect(download.mock.calls.map(([path]) => path)).toEqual(["owner/available.png"]);
  expect(ctx.image_review.not_reviewed).toBe(2);
});
test("missing, unreadable and external photos preserve the rest of the inspection and honest coverage", async () => {
  download.mockImplementation(async (path) => path === "owner/broken.png"
    ? { data: null, error: new Error("missing") }
    : { data: { arrayBuffer: async () => png }, error: null });
  const ctx = context([
    { id: "missing", image_path: null },
    { id: "broken", image_path: "owner/broken.png" },
    { id: "external", image_path: "https://other.example/photo.png" },
    { id: "unsafe", image_path: "http://127.0.0.1/photo" },
    { id: "valid", image_path: "https://own.supabase.co/storage/v1/object/public/menu-images/owner/good.png" },
  ]);
  const parts = await analysisPhotos(ctx);
  expect(download.mock.calls.map(([path]) => path)).toEqual(["owner/broken.png", "owner/good.png"]);
  expect(parts.filter((p) => p.type === "input_image")).toHaveLength(1);
  expect(ctx.coverage.image_photos).toMatchObject({ loaded: 1, total: 4, missing: 1, unavailable: 3, not_reviewed: 0, complete: false });
  expect(ctx.image_review.photos.map((p: Data) => p.status)).toEqual(["missing", "unavailable", "unavailable", "unavailable", "loaded"]);
});
test("corrupt image bytes are not marked as visually loaded", async () => {
  download.mockResolvedValue({ data: { arrayBuffer: async () => Buffer.from("not an image") }, error: null });
  const ctx = context([{ id: "broken", image_path: "owner/corrupt.png" }]);
  expect(await analysisPhotos(ctx)).toEqual([]);
  expect(ctx.coverage.image_photos).toMatchObject({ loaded: 0, unavailable: 1, complete: false });
});

const imageRequest = { target: "logo", prompt: "Uma imagem comercial" };
function mockGeneration(error: Error) {
  (query as jest.Mock).mockResolvedValue({ rows: [{ id: "restaurant", name: "QA", logo_url: null }] });
  (reserveImage as jest.Mock).mockResolvedValue(false);
  (releaseImage as jest.Mock).mockResolvedValue(undefined);
  (recordImageGenerationFailure as jest.Mock).mockClear();
  (OpenAI as unknown as jest.Mock).mockImplementation(() => ({
    images: { generate: jest.fn().mockRejectedValue(error) },
  }));
}

test("provider failure refunds the image credit and records the failure without hiding the original error", async () => {
  const error = new Error("HTTP 400 unsupported input_fidelity");
  mockGeneration(error);
  await expect(previewImage("restaurant", "conversation", "run", imageRequest)).rejects.toBe(error);
  expect(releaseImage).toHaveBeenCalledWith("restaurant", "run", false);
  expect(recordImageGenerationFailure).toHaveBeenCalledWith("restaurant", error);
});

test("expected image allowance exhaustion does not record a generation failure", async () => {
  mockGeneration(new Error("not called"));
  (reserveImage as jest.Mock).mockRejectedValueOnce(new IaImageLimitReached(true));
  await expect(previewImage("restaurant", "conversation", "run", imageRequest)).rejects.toBeInstanceOf(IaImageLimitReached);
  expect(recordImageGenerationFailure).not.toHaveBeenCalled();
});

test("preparing an image reserves its credit without calling the provider and cancellation refunds once", async () => {
  mockGeneration(new Error("not called"));
  const prepared = await prepareImagePreview("restaurant", "conversation", "run", imageRequest);
  expect(reserveImage).toHaveBeenCalledWith("restaurant", "run");
  expect(OpenAI).not.toHaveBeenCalled();
  await prepared.cancel();
  await prepared.cancel();
  expect(releaseImage).toHaveBeenCalledTimes(1);
  await expect(prepared.generate()).rejects.toThrow("Geração já iniciada.");
  expect(OpenAI).not.toHaveBeenCalled();
});

test.each([false, true])("low-quality Sunburst requests use the compatible Images API (reference=%s)", async (reference) => {
  const error = new Error("stop after inspecting the provider request");
  const generate = jest.fn().mockRejectedValue(error), edit = jest.fn().mockRejectedValue(error);
  (query as jest.Mock).mockResolvedValue({ rows: [{ id: "restaurant", name: "QA", logo_url: reference ? "owner/logo.png" : null }] });
  (reserveImage as jest.Mock).mockResolvedValue(false);
  (OpenAI as unknown as jest.Mock).mockImplementation(() => ({ images: { generate, edit } }));
  (toFile as jest.Mock).mockResolvedValue("reference");
  await expect(previewImage("restaurant", "conversation", "run", imageRequest)).rejects.toBe(error);
  const call = reference ? edit : generate;
  expect(call).toHaveBeenCalledWith(expect.objectContaining({
    model: "gpt-image-2.6-sunburst", quality: "low", size: "816x816", n: 1,
  }));
  expect(call.mock.calls[0][0]).not.toHaveProperty("input_fidelity");
});
