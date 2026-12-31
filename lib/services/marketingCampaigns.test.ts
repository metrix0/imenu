import { NextRequest } from "next/server";
import { POST, DELETE } from "@/app/api/automations/campaigns/route";
import { query, withTransaction } from "@/lib/database/sql";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { checkWahaPhoneExists, sendWahaText, sendWahaImage } from "./wahaClient";
import { automationOffers } from "./crmAutomations";
import { importedPhones, processMarketingCampaigns, scheduleCampaign } from "./marketingCampaigns";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
  requireRestaurantOwner: jest.fn(),
  RestaurantOwnerAuthError: class extends Error {
    status = 403;
  },
}));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("./crmAutomations", () => ({ automationOffers: jest.fn() }));
jest.mock("./wahaClient", () => ({
  getIMenuPublicUrl: () => "https://menu.test",
  checkWahaPhoneExists: jest.fn(),
  sendWahaText: jest.fn(),
  sendWahaImage: jest.fn(),
}));

const db = query as jest.Mock;
const c = {
  restaurant_id: "loja",
  id: "campaign1",
  session_name: "loja_1",
  phone: "5519999994444",
  url_slug: "teste",
  message: "Boa tarde!",
  approved_message: "Boa tarde!\n\nhttps://menu.test/teste\n\nPara não receber mais ofertas, responda SAIR.",
  offer: "",
};
const sql = jest.fn();
beforeEach(() => {
  jest.resetAllMocks();
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
  (withTransaction as jest.Mock).mockImplementation((cb) => cb({ query: sql }));
  (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true, chatId: "user@lid" });
  db.mockResolvedValue({ rows: [c] });
  sql.mockImplementation(async (q: string) =>
    q.includes("FOR UPDATE") ? { rows: [{ used: 0 }] } : { rowCount: 1 },
  );
});

test("CSV with names, headers, accents, duplicate DDD, invalid and ambiguous recipients", () => {
  expect(
    importedPhones(
      'Nome;Telefone\r\n"Ana; Souza";"(19) 99999-4444"\nAna;+55 19 99999 4444\n5519999994444,11999998888\nfoo\n123',
    ),
  ).toEqual({ phones: [c.phone], rejected: 3 });
});
test("imports only phone columns and never substitutes a CPF or another number", () => {
  const csv = 'Nome;CPF;Telefone\nCliente;11912345678;\n"José; Silva";25912345678;19999994444';
  expect(importedPhones(csv)).toEqual({ phones: [c.phone], rejected: 1 });
  expect(importedPhones("telefone\n5519999994444\n123")).toEqual({ phones: [c.phone], rejected: 1 });
  expect(importedPhones("+55 19 99999 4444\n(19) 99999-4444")).toEqual({ phones: [c.phone], rejected: 0 });
  for (const header of ["Nome,CPF", "Telefone,WhatsApp", "CPF"]) {
    expect(() => importedPhones(header + "\nAna,11912345678")).toThrow("única coluna");
  }
});
test("only the owner can schedule; Plus checked before parsing or querying the audience", async () => {
  const request = new NextRequest(
    "http://localhost/api/automations/campaigns?restaurantId=loja&action=schedule",
    { method: "POST" },
  );
  (requireRestaurantOwner as jest.Mock).mockRejectedValueOnce(new RestaurantOwnerAuthError("Proibido", 403));
  expect((await POST(request)).status).toBe(403);
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
  expect((await POST(request)).status).toBe(402);
  expect(db).not.toHaveBeenCalled();
});
test("cancellation is scoped to the owner, available even after Plus expiry", async () => {
  (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(false);
  await DELETE(
    new NextRequest("http://localhost/api/automations/campaigns?restaurantId=loja&campaign=abc", {
      method: "DELETE",
    }),
  );
  expect(db).toHaveBeenCalledWith(expect.stringContaining("restaurant_id=$1 AND id::text=$2"), [
    "loja",
    "abc",
  ]);
});
test("preview never sends or stores recipients, stale or missing consent blocks scheduling", async () => {
  const data = new FormData();
  data.set("message", "Oi");
  data.set("cadence", "15");
  data.set("audience", "recent");
  const review = await scheduleCampaign("loja", data, true);
  expect(review).not.toHaveProperty("phones");
  expect(db).toHaveBeenCalledWith(expect.stringContaining("interval '30 days'"), ["loja", "recent", []]);
  data.set("digest", (review as { digest: string }).digest);
  await expect(scheduleCampaign("loja", data, false)).rejects.toThrow("Confirme");
  data.set("consent", "yes");
  db.mockResolvedValueOnce({ rows: [{ phone: "5511999988888" }] });
  await expect(scheduleCampaign("loja", data, false)).rejects.toThrow("Confirme");
  expect(db.mock.calls.some(([q]) => q.includes("INSERT"))).toBe(false);
  expect(sendWahaText).not.toHaveBeenCalled();
});
test("review includes the outbound link and opt-out, and rejects changes before scheduling", async () => {
  const data = new FormData();
  data.set("message", c.message);
  data.set("cadence", "15");
  data.set("audience", "recent");
  data.set("consent", "yes");
  const preview = await scheduleCampaign("loja", data, true);
  if (!("digest" in preview)) throw new Error("Missing review");
  expect(preview.message).toBe("Boa tarde!\n\nhttps://menu.test/teste\n\nPara não receber mais ofertas, responda SAIR.");
  data.set("digest", preview.digest);
  for (const [field, value] of [["message", "Outro texto"], ["cadence", "60"]]) {
    const original = data.get(field)!;
    data.set(field, value);
    await expect(scheduleCampaign("loja", data, false)).rejects.toThrow("revise");
    data.set(field, original);
  }
  db.mockResolvedValueOnce({ rows: [{ ...c, url_slug: "outra-url" }] });
  await expect(scheduleCampaign("loja", data, false)).rejects.toThrow("revise");
  expect(db.mock.calls.some(([q]) => q.includes("INSERT"))).toBe(false);
});
test("a coupon changed after review requires a new confirmation", async () => {
  const data = new FormData();
  data.set("message", c.message);
  data.set("cadence", "30");
  data.set("audience", "recent");
  data.set("consent", "yes");
  data.set("offer", "coupon:42");
  const coupon = { value: "coupon:42", link: "https://menu.test/teste?c=TESTE" };
  (automationOffers as jest.Mock)
    .mockResolvedValueOnce([{ ...coupon, text: "Cupom 10%" }])
    .mockResolvedValueOnce([{ ...coupon, text: "Cupom 5%" }]);
  const preview = await scheduleCampaign("loja", data, true);
  if (!("digest" in preview)) throw new Error("Missing review");
  expect(preview.message).toContain("Cupom 10%\n\n" + coupon.link);
  data.set("digest", preview.digest);
  await expect(scheduleCampaign("loja", data, false)).rejects.toThrow("revise");
  expect(db.mock.calls.some(([q]) => q.includes("INSERT"))).toBe(false);
});
test.each([[], [{ used: 15 }]])(
  "skip if canceled, already claimed or daily limit reached: %j",
  async (...rows) => {
    sql.mockImplementation(async () => ({ rows }));
    await processMarketingCampaigns();
    expect(sendWahaText).not.toHaveBeenCalled();
    expect(sql).toHaveBeenCalledWith(expect.stringContaining("pg_advisory_xact_lock"), ["crm:loja"]);
  },
);
test("a skipped claim can never send; guard includes opt-out, pauses, human mode and frequency", async () => {
  sql.mockImplementation(async () => ({ rows: [{ used: 0 }], rowCount: 0 }));
  await processMarketingCampaigns();
  const statement = sql.mock.calls[2][0];
  for (const check of ["opted_out_at", "whatsapp_blacklist", "human_until", "24 hours", "ON CONFLICT"])
    expect(statement).toContain(check);
  expect(sendWahaText).not.toHaveBeenCalled();
});
test("one image with promotion link and opt-out, no redundant text send", async () => {
  db.mockResolvedValue({ rows: [{
    ...c, offer: "coupon:42",
    approved_message: "Boa tarde!\n\nCupom TESTE\n\nhttps://menu.test/teste?c=TESTE\n\nPara não receber mais ofertas, responda SAIR.",
  }] });
  (automationOffers as jest.Mock).mockResolvedValue([
    { value: "coupon:42", text: "Cupom TESTE", link: "https://menu.test/teste?c=TESTE" },
  ]);
  sql.mockImplementation(async () => ({ rows: [{ used: 2, image: Buffer.from("jpg") }], rowCount: 1 }));
  await processMarketingCampaigns();
  expect(sendWahaImage).toHaveBeenCalledWith(
    "loja_1",
    "user@lid",
    "data:image/jpeg;base64,anBn",
    expect.stringContaining("?c=TESTE"),
  );
  expect((sendWahaImage as jest.Mock).mock.calls[0][3]).toContain("SAIR");
  expect(sendWahaText).not.toHaveBeenCalled();
});
test("expired offer stops campaign before contacting the provider", async () => {
  db.mockResolvedValue({ rows: [{ ...c, offer: "coupon:42" }] });
  (automationOffers as jest.Mock).mockResolvedValue([]);
  await processMarketingCampaigns();
  expect(db).toHaveBeenCalledWith(expect.stringContaining("status='expired'"), [c.id]);
  expect(checkWahaPhoneExists).not.toHaveBeenCalled();
});
test("a changed coupon cannot silently replace the approved offer after scheduling", async () => {
  db.mockResolvedValue({ rows: [{ ...c, offer: "coupon:42", approved_message: "Cupom 30%" }] });
  (automationOffers as jest.Mock).mockResolvedValue([
    { value: "coupon:42", text: "Cupom 5%", link: "https://menu.test/teste?c=TESTE" },
  ]);
  await processMarketingCampaigns();
  expect(db).toHaveBeenCalledWith(expect.stringContaining("status='expired'"), [c.id]);
  expect(checkWahaPhoneExists).not.toHaveBeenCalled();
});
test("a timeout after send consumes the reservation without a second attempt", async () => {
  (sendWahaText as jest.Mock).mockRejectedValue(new Error("timeout"));
  jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    await processMarketingCampaigns();
    expect(sendWahaText).toHaveBeenCalledTimes(1);
    expect(db).toHaveBeenCalledWith(expect.stringContaining("WITH recorded"), [
      expect.any(String),
      "failed",
      c.id,
      0,
      1,
    ]);
  } finally {
    jest.restoreAllMocks();
  }
});
