import { populateWhatsAppStorePhone } from "./whatsappStorePhone";
import { matchingContactPhones } from "@/lib/utils/contactPhones";
import { query } from "@/lib/database/sql";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
beforeEach(() => jest.clearAllMocks());

test("only identical nonempty numbers trigger the advisory", () => {
    expect(matchingContactPhones("11987654321", "+55 (11) 98765-4321")).toBe(true);
    expect(matchingContactPhones("11987654321", "11987654322")).toBe(false);
    expect(matchingContactPhones("11987654321", null)).toBe(false);
    expect(matchingContactPhones(null, null)).toBe(false);
    expect(matchingContactPhones("", "11987654321")).toBe(false);
});

test("only a confirmed phone can initialize an empty store number", async () => {
    await populateWhatsAppStorePhone("restaurant", "5511987654321@c.us");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("NULLIF(BTRIM(store_whatsapp), '') IS NULL"), ["restaurant", "11987654321"]);
    (query as jest.Mock).mockClear();
    await populateWhatsAppStorePhone("restaurant", "5511987654321@lid");
    await populateWhatsAppStorePhone("restaurant", null);
    expect(query).not.toHaveBeenCalled();
});
