import { buildPlusChurnRecoveryMessage, plusChurnRecoveryUsageSql } from "./plusChurn";
import { IA_PLUS_BENEFITS } from "@/lib/addons/products";
jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

test("uses global priority and only unused tracked features even above 50% adoption", () => {
    const message = buildPlusChurnRecoveryMessage("Loja", { marketing: 0, nfce: 0, assistant: 1, sales: 0, whatsapp_ai: 1, menu_media: 1, automatic_upsell: 1, order_notifications: 1, dark_menu: 1 });
    expect(message).toContain(IA_PLUS_BENEFITS[0].title);
    expect(message).toContain(IA_PLUS_BENEFITS[3].title);
    expect(message).not.toContain(IA_PLUS_BENEFITS[1].title);
    expect(message).not.toContain(IA_PLUS_BENEFITS[2].title);
    expect(message).toContain("atendimento exclusivo do Plus");
    expect(message).toContain("venceu há alguns dias");
    expect(message).not.toContain("{{");
});
test("does not invent unused features when there is no evidence", () => {
    const message = buildPlusChurnRecoveryMessage("Loja", { marketing: null, assistant: 1 });
    expect(message).not.toContain("não exploraram");
    expect(message).not.toContain("{{");
    expect(message).toContain("atendimento exclusivo");
});
test("D+3 requires paid expiry and no current entitlement on the account", () => {
    expect(plusChurnRecoveryUsageSql).toContain("::date - 3");
    expect(plusChurnRecoveryUsageSql).toContain("::date - 2");
    expect(plusChurnRecoveryUsageSql).toContain("payment.amount_cents > 0");
    expect(plusChurnRecoveryUsageSql).toContain("public.imenu_plus_has_access(addon, NOW())");
    expect(plusChurnRecoveryUsageSql).toContain("churn.event_at AS usage_end");
    expect(plusChurnRecoveryUsageSql).toContain("COALESCE(sent_at, updated_at, created_at) < p.usage_end");
});
