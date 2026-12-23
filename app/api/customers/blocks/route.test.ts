import { NextRequest } from "next/server";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";
import { query } from "@/lib/database/sql";
import { DELETE, GET, POST } from "./route";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/auth/restaurantOwner", () => ({
  ...jest.requireActual("@/lib/auth/restaurantOwner"), requireRestaurantOwner: jest.fn(),
}));

const id = "30000000-0000-4000-8000-000000000001";
const body = { phone: "(11) 99999-0000", days: 7, reason: " teste " };
const request = (method: string, data = body) => new NextRequest(
  `https://example.com/api/customers/blocks?restaurantId=${id}`,
  { method, body: method === "GET" ? undefined : JSON.stringify(data) },
);

beforeEach(() => {
  jest.clearAllMocks();
  (query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
});

it.each(["GET", "POST", "DELETE"])("requires store ownership for %s", async method => {
  (requireRestaurantOwner as jest.Mock).mockRejectedValueOnce(new RestaurantOwnerAuthError("Negado", 403));
  expect((await GET(request(method))).status).toBe(403);
  expect(requireRestaurantOwner).toHaveBeenCalledWith(expect.anything(), id);
  expect(query).not.toHaveBeenCalled();
});

it("normalizes numbers and scopes both actions to the store", async () => {
  expect((await POST(request("POST"))).status).toBe(200);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("INSERT"), [id, "5511999990000", "teste", 7]);
  expect((await DELETE(request("DELETE"))).status).toBe(200);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("DELETE"), [id, "5511999990000"]);
});

it("rejects invalid phones, periods and duplicate active blocks", async () => {
  expect((await POST(request("POST", { ...body, phone: "1234" }))).status).toBe(400);
  expect((await POST(request("POST", { ...body, days: -1 }))).status).toBe(400);
  expect(query).not.toHaveBeenCalled();
  (query as jest.Mock).mockResolvedValueOnce({ rowCount: 0 });
  expect((await POST(request("POST"))).status).toBe(409);
});
