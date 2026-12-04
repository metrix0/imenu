import { GET, PATCH } from "./route";
import { query } from "@/lib/database/sql";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/database/supabaseServerClient", () => ({ createSupabaseServerClient: jest.fn() }));
const mockQuery = query as jest.Mock;
const updateUserById = jest.fn();
const context = { params: Promise.resolve({ id: "restaurant" }) };
function request(body?: unknown, authorized = true) {
    return new Request("http://localhost/contact-phones", {
        method: body ? "PATCH" : "GET",
        headers: authorized ? { Authorization: "Bearer test" } : {},
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}
beforeEach(() => {
    jest.clearAllMocks();
    (createSupabaseServerClient as jest.Mock).mockReturnValue({ auth: {
        getUser: jest.fn().mockResolvedValue({ data: { user: { id: "owner", user_metadata: { phone: "11987654321" } } }, error: null }),
        admin: { updateUserById },
    }});
    updateUserById.mockResolvedValue({ error: null });
});

test("does not expose contact data or write without authorization and ownership", async () => {
    expect((await GET(request(undefined, false), context)).status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
    mockQuery.mockResolvedValue({ rows: [] });
    expect((await PATCH(request({ field: "phone", value: "11987654322" }), context)).status).toBe(404);
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(updateUserById).not.toHaveBeenCalled();
});

test("store edits return the effective owner contact without modifying it", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ phone: null, store_whatsapp: null }] })
        .mockResolvedValueOnce({ rows: [{ phone: null, store_whatsapp: "11987654321" }] });
    const response = await PATCH(request({ field: "store_whatsapp", value: "+55 (11) 98765-4321" }), context);
    expect(await response.json()).toEqual({ ownerPhone: "11987654321", storeWhatsapp: "11987654321" });
    expect(mockQuery.mock.calls[1][1]).toEqual(["restaurant", "owner", "11987654321"]);
    expect(updateUserById).not.toHaveBeenCalled();
});

test("owner edits update the responsible number and support metadata", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ phone: "11987654321", store_whatsapp: "11987654321" }] })
        .mockResolvedValueOnce({ rows: [{ phone: "11987654322", store_whatsapp: "11987654321" }] });
    const response = await PATCH(request({ field: "phone", value: "11987654322" }), context);
    expect(await response.json()).toEqual({ ownerPhone: "11987654322", storeWhatsapp: "11987654321" });
    expect(updateUserById).toHaveBeenCalledWith("owner", { user_metadata: { phone: "11987654322" } });
});
