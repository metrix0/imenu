import { AUTOMATED_BLASTS } from "./blastHistory";
import { buildExpiryMessage, CARD_RENEWAL_FAILURE_MESSAGE } from "@/lib/services/addonExpiryMessage";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

test("shows one expiry automation with all supported payment-message variants", () => {
    const entries = AUTOMATED_BLASTS.filter(row => row.id.startsWith("expiry"));
    expect(entries).toEqual([expect.objectContaining({
        id: "expiry", name: "Vencimento iMenu Plus", sender: "support",
        trigger: "Diário às 15:00 · envio direto",
        messages: [
            { label: "Pix", message: buildExpiryMessage({ pix: ["ia_plus"], card: [] }) },
            { label: "Cartão cancelado", message: buildExpiryMessage({ pix: [], card: ["ia_plus"] }) },
            { label: "Pix e cartão cancelado", message: buildExpiryMessage({ pix: ["ia_plus"], card: ["ia_plus"] }) },
        ],
    })]);
});

test("lists card renewal failures separately from expiry variants", () => {
    expect(AUTOMATED_BLASTS.filter(row => row.id === "renewal-failure")).toEqual([
        expect.objectContaining({
            sender: "support", category: "plus-lifecycle",
            message: CARD_RENEWAL_FAILURE_MESSAGE,
            trigger: "Diário às 15:00 · envio direto",
            cooldown: "Uma tentativa por renovação",
        }),
    ]);
});

test.each(["plus-activation", "plus-feedback", "congratulations"])("shows the unlimited sending limit for %s", id => {
    const row = AUTOMATED_BLASTS.find(row => row.id === id);
    expect(row).toMatchObject({ limit: null });
    expect(row).not.toHaveProperty("limitLabel");
});

test("describes the activation eligibility without a redundant limit subtitle", () => {
    const row = AUTOMATED_BLASTS.find(row => row.id === "plus-activation");
    expect(row).toMatchObject({ criteria: expect.stringContaining("8 dias ou mais, não recebeu essa mensagem ainda") });
    expect(row).not.toHaveProperty("cooldown");
});
