import { buildPlusActivationMessage, PLUS_ACTIVATION_MESSAGE } from "./plusActivationBlast";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const unused = {
    marketing: 0, nfce: null, assistant: 0, sales: 0, whatsapp_ai: 0,
    menu_media: 0, automatic_upsell: 0, order_notifications: 0, dark_menu: 0,
};

test("recommends exactly the top two unused tracked features from the global list", () => {
    const message = buildPlusActivationMessage({ ...unused, assistant: 1, automatic_upsell: 1, dark_menu: 1 });
    const [marketing, sales] = [IA_PLUS_BENEFITS[0], IA_PLUS_BENEFITS[3]];
    expect(message).toBe(PLUS_ACTIVATION_MESSAGE.replace("{{Recursos}}",
        `📢 *${marketing.title}*\n${marketing.description}\n\n📈 *${sales.title}*\n${sales.description}`));
});

test("skips NFC-e even when measurable and skips already used top-ranked features", () => {
    const message = buildPlusActivationMessage({ ...unused, nfce: 0, marketing: 1, assistant: 1, sales: 1 });
    expect(message).toContain(IA_PLUS_BENEFITS[4].title);
    expect(message).toContain(IA_PLUS_BONUSES[0].title);
    expect(message).not.toContain(IA_PLUS_BENEFITS[1].title);
    expect(message).not.toContain(IA_PLUS_BONUSES[2].title);
});

test("excludes adoption of exactly 50 percent or more", () => {
    expect(buildPlusActivationMessage({ ...unused, marketing: 1, assistant: 1, sales: 1, whatsapp_ai: 1 })).toBeNull();
    expect(buildPlusActivationMessage({ ...unused, marketing: 1, assistant: 1, sales: 1, whatsapp_ai: 1, menu_media: 1 })).toBeNull();
});
