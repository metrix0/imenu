import { populateWhatsAppStorePhone } from "./whatsappStorePhone";
import { query } from "@/lib/database/sql";
import { connectedWhatsAppPhone, effectiveOwnerPhone, ownerPhoneIssue } from "@/lib/utils/contactPhones";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
const mockQuery = query as jest.Mock;
beforeEach(() => jest.clearAllMocks());

test("populates only an empty store number from a confirmed Brazilian WAHA phone", async () => {
    mockQuery.mockResolvedValue({ rows: [{ store_whatsapp: "11987654321" }] });
    expect(await populateWhatsAppStorePhone("restaurant", "5511987654321@c.us")).toBe("11987654321");
    const [sql, args] = mockQuery.mock.calls[0];
    expect(sql).toContain("NULLIF(BTRIM(r.store_whatsapp), '') IS NULL");
    expect(sql).toContain("c.status = 'WORKING'");
    expect(sql).toContain("c.desired_state = 'connected'");
    expect(args).toEqual(["restaurant", "11987654321"]);
    mockQuery.mockResolvedValue({ rows: [] });
    expect(await populateWhatsAppStorePhone("restaurant", "5511987654321@c.us")).toBeNull();
});

test("ignores non-phone LIDs, invalid and missing identities", async () => {
    expect(await populateWhatsAppStorePhone("restaurant", "5511987654321@lid")).toBeNull();
    expect(await populateWhatsAppStorePhone("restaurant", null)).toBeNull();
    expect(mockQuery).not.toHaveBeenCalled();
    expect(connectedWhatsAppPhone("5511987654321:3@s.whatsapp.net")).toBe("11987654321");
});

test("checks the owner's effective number, not formatting or country prefix", () => {
    expect(effectiveOwnerPhone(null, "+55 (11) 98765-4321")).toBe("11987654321");
    expect(ownerPhoneIssue({ storeWhatsapp: "11987654321", ownerPhone: "+55 (11) 98765-4321" })).toBe("same");
    expect(ownerPhoneIssue({ storeWhatsapp: "11987654321", ownerPhone: null })).toBe("missing");
    expect(ownerPhoneIssue({ storeWhatsapp: "11987654321", ownerPhone: "11987654322" })).toBeNull();
    expect(ownerPhoneIssue({ storeWhatsapp: null, ownerPhone: null })).toBeNull();
});
