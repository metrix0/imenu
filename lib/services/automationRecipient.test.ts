import { automationPhones, resolveAutomationRecipient } from "./automationRecipient";
import { checkWahaPhoneExists } from "./wahaClient";
import { isSupportContactExcluded } from "./supportExclusions";

jest.mock("./wahaClient", () => ({ checkWahaPhoneExists: jest.fn() }));
jest.mock("./supportExclusions", () => ({ isSupportContactExcluded: jest.fn() }));
const owner = "5511999999999", store = "5511988888888";
const contact = { owner_phone: owner, store_phone: store };
beforeEach(() => {
    jest.resetAllMocks();
    (isSupportContactExcluded as jest.Mock).mockResolvedValue(false);
});
test("owner first, store only after confirmed negative", async () => {
    (checkWahaPhoneExists as jest.Mock).mockResolvedValueOnce({ numberExists: false })
        .mockResolvedValueOnce({ numberExists: true, chatId: "store@lid" });
    expect(await resolveAutomationRecipient("support", contact)).toEqual({ phone: store, chatId: "store@lid" });
    expect(checkWahaPhoneExists).toHaveBeenNthCalledWith(1, "support", owner);
    expect(checkWahaPhoneExists).toHaveBeenNthCalledWith(2, "support", store);
});
test("valid owner does not check store", async () => {
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true });
    expect(await resolveAutomationRecipient("support", contact)).toEqual({ phone: owner, chatId: owner + "@c.us" });
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(1);
});
test("cooling-down phone is skipped while the other current number remains eligible", async () => {
    const coolingDown = new Set([owner]);
    expect(automationPhones(contact, coolingDown)).toEqual([store]);
    (checkWahaPhoneExists as jest.Mock).mockResolvedValue({ numberExists: true });
    expect(await resolveAutomationRecipient("support", contact, coolingDown)).toEqual({ phone: store, chatId: store + "@c.us" });
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(1);
    expect(checkWahaPhoneExists).toHaveBeenCalledWith("support", store);

    // A previous failure must never override an owner's contact exclusion.
    (isSupportContactExcluded as jest.Mock).mockResolvedValueOnce(true);
    await expect(resolveAutomationRecipient("support", contact, coolingDown)).rejects.toThrow("Contato bloqueado.");
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(1);
});
test("missing, invalid, duplicate and local DDD 55", () => {
    expect(automationPhones({ owner_phone: "123", store_phone: store })).toEqual([store]);
    expect(automationPhones({ owner_phone: null, store_phone: store })).toEqual([store]);
    expect(automationPhones({ owner_phone: "(55) 99999-9999", store_phone: "5555999999999" })).toEqual(["5555999999999"]);
    expect(automationPhones({})).toEqual([]);
});
test("does not use fallback on a transport error or blacklist", async () => {
    (checkWahaPhoneExists as jest.Mock).mockRejectedValueOnce(new Error("timeout"));
    await expect(resolveAutomationRecipient("support", contact)).rejects.toThrow("timeout");
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(1);
    (isSupportContactExcluded as jest.Mock).mockResolvedValueOnce(true);
    await expect(resolveAutomationRecipient("support", contact)).rejects.toThrow("Contato bloqueado");
    expect(checkWahaPhoneExists).toHaveBeenCalledTimes(1);
});
