import { autoAcceptNewOrder, runAutomaticAcceptanceEffects } from "./autoAcceptOrders";
import { dispatchCourier } from "@/lib/delivery/integrations";
import { notifyOrderStatusUpdate } from "@/lib/services/whatsappNotification";
jest.mock("@/lib/delivery/integrations", () => ({ dispatchCourier: jest.fn() }));
jest.mock("@/lib/services/whatsappNotification", () => ({ notifyOrderStatusUpdate: jest.fn() }));

test("updates only the specified new order, if opted in, excluding imported orders", async () => {
    const execute = jest.fn().mockResolvedValue({ rowCount: 1 });
    expect(await autoAcceptNewOrder(execute, "order", "paid")).toBe(true);
    const [sql, params] = execute.mock.calls[0];
    expect(params).toEqual(["order", "paid"]);
    expect(sql).toContain("o.status = $2::public.order_status");
    expect(sql).toContain("r.auto_accept_orders IS TRUE");
    expect(sql).toContain("NOT EXISTS (SELECT 1 FROM public.delivery_imported_orders");
    execute.mockResolvedValue({ rowCount: 0 });
    expect(await autoAcceptNewOrder(execute, "order", "paid")).toBe(false);
});
test("courier failure does not reject a confirmed order", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
        jest.mocked(dispatchCourier).mockRejectedValueOnce(new Error("offline"));
        await expect(runAutomaticAcceptanceEffects("order")).resolves.toBeUndefined();
        expect(notifyOrderStatusUpdate).toHaveBeenCalledWith("order", "preparing");
    } finally { log.mockRestore(); }
});
