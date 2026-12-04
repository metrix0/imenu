import { GET } from "./route";
import { query } from "@/lib/database/sql";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { buildPlusReceiptPdf } from "@/lib/addons/receiptPdf";

jest.mock("@/lib/auth/restaurantOwner", () => ({
    requireRestaurantOwner: jest.fn(),
    RestaurantOwnerAuthError: class extends Error { constructor(message: string, public status: number) { super(message); } },
}));
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/addons/receiptPdf", () => ({ buildPlusReceiptPdf: jest.fn(async () => new Uint8Array([37, 80, 68, 70])) }));

const restaurantId = "12345678-1234-4234-8234-123456789abc";
const paymentId = "aaaaaaaa-1234-4234-8234-123456789abc";
const request = () => new Request("http://test/api/addons/receipt?restaurantId=" + restaurantId + "&paymentId=" + paymentId);
const payment = { id: paymentId, amount_cents: 2500, status: "APPROVED", billing_type: "PIX", paid_at: new Date("2026-12-04T02:00:00Z") };

beforeEach(() => {
    jest.clearAllMocks();
    (requireRestaurantOwner as jest.Mock).mockResolvedValue({ restaurant: { name: "Restaurante Teste" } });
    (query as jest.Mock).mockResolvedValue({ rows: [payment] });
});

test("returns historical amount and method in a private PDF attachment, scoped to owner and product", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain(paymentId);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.any(Request), restaurantId);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("a.product_key = 'ia_plus'"), [paymentId, restaurantId]);
    expect(buildPlusReceiptPdf).toHaveBeenCalledWith({ payment, restaurantName: "Restaurante Teste" });
});
test("rejects another restaurant's payment", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [] });
    expect((await GET(request())).status).toBe(404);
    expect(buildPlusReceiptPdf).not.toHaveBeenCalled();
});
test("requires authentication before querying", async () => {
    (requireRestaurantOwner as jest.Mock).mockRejectedValue(new RestaurantOwnerAuthError("Acesso negado.", 403));
    expect((await GET(request())).status).toBe(403);
    expect(query).not.toHaveBeenCalled();
});
test.each(["PENDING", "REFUNDED", "CHARGED_BACK", "CANCELLED"])("rejects %s", async status => {
    (query as jest.Mock).mockResolvedValue({ rows: [{ ...payment, status }] });
    expect((await GET(request())).status).toBe(409);
    expect(buildPlusReceiptPdf).not.toHaveBeenCalled();
});
