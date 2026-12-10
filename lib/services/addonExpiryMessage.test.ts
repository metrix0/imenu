import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES, getIMenuPlusExpiryFeatures } from "@/lib/addons/products";
import { buildExpiryMessage } from "./addonExpiryMessage";

it.each([
    ["Pix", { pix: ["ia_plus"], card: [] }, "a renovação via Pix não é automática."],
    ["cartão cancelado", { pix: [], card: ["ia_plus"] }, "Sua assinatura no cartão foi cancelada"],
])("informa o vencimento de %s e todas as funcionalidades do catálogo", (_method, products, notice) => {
    const message = buildExpiryMessage(products);
    expect(message).toContain("iMenu Plus* vence amanhã");
    expect(message).toContain(notice);
    const { benefits, bonuses } = getIMenuPlusExpiryFeatures();
    expect(benefits).toBe(IA_PLUS_BENEFITS);
    expect(benefits).toHaveLength(6);
    expect(bonuses).toHaveLength(7);
    expect(benefits.find(({ id }) => id === "dark_menu")?.title).toBe("Personalizar tema e cores do cardápio");
    expect(bonuses).toBe(IA_PLUS_BONUSES);
    expect(benefits.find(({ id }) => id === "assistant")?.title).toBe("Assistente IA: Melhore o Cardápio");
    expect(message).not.toContain("Limites ampliados do Assistente IA");
    for (const item of [...benefits, ...bonuses]) {
        expect(message).toContain(`• ${item.title}`);
    }
    expect(message).not.toContain("1 dia de tolerância");
    expect(message).not.toContain("QR Code Mesa");
    expect(message).toContain("https://imenuapp.com.br/painel/planos");
    expect(message).not.toContain("/painel/configuracoes");
    expect(message).toContain(`*${bonuses.length} Bônus:*`);
    expect(message).toContain("👑 Lembre-se: com o atendimento exclusivo");
    expect(message).not.toContain("EM USO");
});

it("não gera lembrete sem Plus", () => {
    expect(buildExpiryMessage({ pix: [], card: [] })).toBe("");
});

it("marca somente recursos comprovadamente em uso, mantendo a ordem global", () => {
    const message = buildExpiryMessage({ pix: ["ia_plus"], card: [] }, ["marketing", "sales", "automatic_upsell"]);
    for (const feature of [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES]) {
        const line = message.split("\n").find(line => line.startsWith("• " + feature.title));
        expect(line).toBe("• " + feature.title + (["marketing", "sales", "automatic_upsell"].includes(feature.id) ? " 🟢 *EM USO*" : ""));
    }
    expect(message.match(/EM USO/g)).toHaveLength(3);
});
