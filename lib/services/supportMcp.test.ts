import { query } from "@/lib/database/sql";
import { retrieveSupportKnowledge } from "./supportKnowledgeContext";
import { IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { executeSupportMcpTool, searchSupportKnowledge, SUPPORT_MCP_TOOLS, SUPPORT_MENU_LINK_TOOL } from "./supportMcp";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));
jest.mock("@/lib/services/wahaClient", () => ({
    getWahaWebhookHmacKey: jest.fn(),
}));

const mockedQuery = query as jest.Mock;

beforeEach(() => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe("support knowledge search", () => {
    it("prioritizes official Plus knowledge without quoting a price for benefits questions", async () => {
        mockedQuery.mockResolvedValue({
            rows: [{ id: "article", title: "iMenu Plus", content: "Support article" }],
            rowCount: 1,
        });

        const results = await searchSupportKnowledge("Quais os bônus do iMenu Plus?", 5);

        expect(results.map(({ id }) => id)).toEqual(["product:imenu-plus", "article"]);
        expect(results[0].content).not.toMatch(/R\$/);
    });

    it("includes Plus price only for pricing questions", async () => {
        const results = await searchSupportKnowledge("Quanto custa o iMenu Plus?", 5);
        expect(results[0].content).toContain("R$");
        expect(results[0].content).toContain("por mês");
    });

    it("does not inject Plus details into unrelated support topics", async () => {
        await expect(searchSupportKnowledge("Preciso configurar complementos", 5)).resolves.toEqual([]);
    });

    it.each(["Me fale do plano", "O que tem na versão paga?", "Quanto tempo dura o Plus?",
        "Qual a diferença entre o plano gratuito e o pago?", "Que planos posso assinar pelo celular?"])(
        "provides the current catalog without an unsolicited price for %s", async question => {
            const [product] = await searchSupportKnowledge(question);
            expect(product.id).toBe("product:imenu-plus");
            expect(product.content).toContain("Robô WhatsApp com IA");
            expect(product.content).not.toContain(IA_PLUS_PRICE_LABEL);
        },
    );

    it.each(["Qual o valor dos planos?", "Quanto custa o Robô WhatsApp com IA?", "Quais os preços do iMenuPlus?"])(
        "provides the catalog price for %s", async question => {
            const [product] = await searchSupportKnowledge(question);
            expect(product.content).toContain(IA_PLUS_PRICE_LABEL);
        },
    );

    it("keeps the Plus price and the bot article for two questions in one message", async () => {
        const article = { id: "bot", title: "Robô tradicional", content: "O robô sem IA envia o link." };
        mockedQuery.mockResolvedValue({ rows: [article] });
        const { automaticKnowledge } = await retrieveSupportKnowledge([
            { direction: "inbound", body: "Quanto custa o Plus? O robô tradicional envia só o link?" },
        ]);
        expect(mockedQuery.mock.calls[1][1][0]).toBe("%Robô WhatsApp tradicional link cardápio%");
        expect(automaticKnowledge[0].content).toContain(IA_PLUS_PRICE_LABEL);
        expect(automaticKnowledge[1]).toEqual(article);
    });

    it.each(["Quanto?", "E o valor?", "Qual é a mensalidade?", "Quanto custa a assinatura?", "E o valor da assinatura?", "Eu pago por isso?"])(
        "connects %s to the plan identified in the preceding reply", async question => {
            const { automaticKnowledge } = await retrieveSupportKnowledge([
                { direction: "inbound", body: "Onde fica?" },
                { direction: "outbound", body: "O Robô WhatsApp com IA exige iMenu Plus ativo." },
                { direction: "inbound", body: question },
            ]);
            expect(automaticKnowledge[0].id).toBe("product:imenu-plus");
            expect(automaticKnowledge[0].content.includes(IA_PLUS_PRICE_LABEL)).toBe(question !== "Eu pago por isso?");
        },
    );

    it.each(["A taxa do Pix Online é quanto?", "Qual o valor do pedido mínimo?", "Alterar o plano da Vivo",
        "Como mudar o plano de celular?", "O plano gratuito tem limite?"])(
        "does not upsell or treat %s as a plan price follow-up", async question => {
            const { automaticKnowledge } = await retrieveSupportKnowledge([
                { direction: "outbound", body: "Consulte o iMenu Plus em Planos." },
                { direction: "inbound", body: question },
            ]);
            expect(automaticKnowledge).toEqual([]);
        },
    );

    it("does not resolve an ambiguous price against a passing Plus mention", async () => {
        const { automaticKnowledge } = await retrieveSupportKnowledge([
            { direction: "outbound", body: "A taxa do Pix Online independe do iMenu Plus." },
            { direction: "inbound", body: "Quanto?" },
        ]);
        expect(automaticKnowledge).toEqual([]);
    });

    it.each(["Oi", "Ok", "Sim", "?"])(
        "uses a safe weighted fallback query for short/stop-word input %s",
        async (message) => {
            await expect(searchSupportKnowledge(message)).resolves.toEqual([]);

            expect(mockedQuery).toHaveBeenCalledTimes(1);
            const [sql, params] = mockedQuery.mock.calls[0];
            expect(sql).toContain("k.title ILIKE $1 OR k.content ILIKE $1");
            expect(sql).toContain("(k.title ILIKE $1) DESC");
            expect(sql).toContain("(k.content ILIKE $1) DESC");
            expect(sql).toContain("CASE WHEN k.title ILIKE '%' || term || '%' THEN 3");
            expect(sql).toContain("k.updated_at DESC");
            expect(sql).toContain("LIMIT $3");
            expect(params).toEqual([`%${message}%`, [], 8]);
        }
    );

    it("uses Portuguese full-text relevance and falls back to literal matches", async () => {
        await searchSupportKnowledge("adicionais");

        expect(mockedQuery).toHaveBeenCalledTimes(2);
        const [fullTextSql, fullTextParams] = mockedQuery.mock.calls[0];
        expect(fullTextSql).toContain("websearch_to_tsquery('portuguese', $1)");
        expect(fullTextSql).toContain("ORDER BY matched_terms DESC, title_matches DESC, relevance DESC");
        expect(fullTextParams).toEqual(["adicionais", 8, ["adicionais"]]);

        const [fallbackSql, fallbackParams] = mockedQuery.mock.calls[1];
        expect(fallbackSql).toContain("(k.title ILIKE $1) DESC");
        expect(fallbackSql).toContain("FROM unnest($2::text[]) AS term");
        expect(fallbackParams).toEqual(["%adicionais%", ["adicionais"], 8]);
    });
});


// A pending confirmed Pix order can have a future cycle without any payout row.
describe("Pix payout expectation for support", () => {
    const conversation = {
        id: "conversation-1",
        phone: "5599999999999",
        restaurant_id: "restaurant-1",
        handoff_prompted_at: null,
        blacklisted: false,
        blocked_handoff: false,
    };
    const nextCycle = {
        expected_at: "2026-11-09T15:00:00.000Z",
        gross_cents: "1900",
        order_count: 1,
    };

    beforeEach(() => {
        mockedQuery.mockReset();
        mockedQuery.mockImplementation(async (sql: string, params: unknown[]) => {
            if (sql.includes("FROM support_conversations")) return { rows: [conversation] };
            if (sql.includes("pix_key_configured")) {
                return { rows: [{
                    as_of: "2026-11-08T15:52:00.000Z",
                    pix_key_configured: true,
                    latest_payout: null,
                }] };
            }
            if (sql.includes("WITH last_payout AS")) {
                expect(params).toEqual(["restaurant-1"]);
                expect(sql).toContain("INTERVAL '90 minutes'");
                expect(sql).toContain("America/Sao_Paulo");
                expect(sql).toContain("o.restaurant_id = $1");
                expect(sql).toContain("COALESCE(lp.last_created_at");
                return { rows: [nextCycle] };
            }
            throw new Error("Unexpected query: " + sql);
        });
    });

    it("forecasts the next noon cycle rather than declaring no scheduled payout", async () => {
        expect(SUPPORT_MCP_TOOLS.some((tool) => tool.name === "get_pix_payout_expectation")).toBe(true);
        const result = await executeSupportMcpTool(
            conversation.id, "get_pix_payout_expectation", {}
        );
        expect(result).toMatchObject({
            pix_key_configured: true,
            latest_payout: null,
            next_expected_cycle: {
                expected_at: nextCycle.expected_at,
                order_count: 1,
                estimated_gross_cents: 1900,
                estimated_net_cents: 1881,
            },
            forecast_only: true,
        });
    });

    it("does not promise a payout date when a Pix key is missing", async () => {
        mockedQuery.mockImplementation(async (sql: string) => {
            if (sql.includes("FROM support_conversations")) return { rows: [conversation] };
            if (sql.includes("pix_key_configured")) {
                return { rows: [{
                    as_of: "2026-11-08T15:52:00.000Z",
                    pix_key_configured: false,
                    latest_payout: { status: "failed", amount_cents: 1881 },
                }] };
            }
            if (sql.includes("WITH last_payout AS")) return { rows: [nextCycle] };
            throw new Error("Unexpected query");
        });
        const result = await executeSupportMcpTool(
            conversation.id, "get_pix_payout_expectation", {}
        );
        expect(result).toMatchObject({
            blocked_reason: "Chave Pix de repasse não cadastrada.",
            next_expected_cycle: null,
            pending_cycles: [{ estimated_net_cents: 1881 }],
        });
    });
});

describe("public menu links for support", () => {
    it("returns the canonical URL using the selected restaurant's stored slug", async () => {
        mockedQuery
            .mockResolvedValueOnce({ rows: [{ id: "conversation-1", restaurant_id: "restaurant-1" }] })
            .mockResolvedValueOnce({ rows: [{ url_slug: "c-m-lanches" }] });

        await expect(executeSupportMcpTool("conversation-1", SUPPORT_MENU_LINK_TOOL, { restaurant_id: "another-id" }))
            .resolves.toEqual({ menu_url: "https://www.imenuapp.com.br/c-m-lanches" });
        expect(mockedQuery).toHaveBeenNthCalledWith(2, expect.stringContaining("WHERE id = $1"), ["restaurant-1"]);
    });

    it("returns no URL when no restaurant is selected", async () => {
        mockedQuery.mockResolvedValueOnce({ rows: [{ id: "conversation-1", restaurant_id: null }] });

        await expect(executeSupportMcpTool("conversation-1", SUPPORT_MENU_LINK_TOOL, {}))
            .resolves.toEqual({ menu_url: null });
        expect(mockedQuery).toHaveBeenCalledTimes(1);
    });
});


it("simulates the initial handoff in draft context without updating the live conversation",async()=>{
 mockedQuery.mockResolvedValueOnce({rows:[{id:"conversation-1",phone:"5511999999999",restaurant_id:null,handoff_prompted_at:null,blacklisted:false,blocked_handoff:false}]})
    .mockResolvedValueOnce({rows:[{restaurant_id:null,handoff_prompted_at:null}]})
    .mockResolvedValueOnce({rows:[],rowCount:1});
 const result=await executeSupportMcpTool("conversation-1","request_human_handoff",{},"draft-1");
 expect(result).toMatchObject({state:"prompted",handed_off:false});
 expect(mockedQuery).toHaveBeenCalledWith(expect.stringContaining("UPDATE support_ai_generation_contexts"),["draft-1","conversation-1"]);
 expect(mockedQuery.mock.calls.some(([sql])=>String(sql).includes("UPDATE support_conversations"))).toBe(false);
});


it("returns integration details only when the handoff is confirmed", async () => {
    const promptedAt = "2026-12-27T17:57:31Z";
    const conversation = { id: "conversation-1", handoff_prompted_at: promptedAt };
    const args = { integration_details: "missing" };
    mockedQuery
        .mockResolvedValueOnce({ rows: [conversation] })
        .mockResolvedValueOnce({ rows: [{ created_at: promptedAt }] })
        .mockResolvedValueOnce({ rows: [conversation] })
        .mockResolvedValueOnce({ rows: [{ created_at: "2026-12-27T17:57:46Z" }] });

    const pending = await executeSupportMcpTool("conversation-1", "request_human_handoff", args);
    expect(pending).toMatchObject({ state: "awaiting_confirmation" });
    expect(pending).not.toHaveProperty("integration_details");
    await expect(executeSupportMcpTool("conversation-1", "request_human_handoff", args))
        .resolves.toMatchObject({ state: "handed_off", integration_details: "missing" });
});

describe("related restaurant data for support", () => {
    const tables = [
        ["item_subcategories", "item_id", "public.items", 'scope_item.id = "item_subcategories"."item_id"', "scope_item.restaurant_id = $1"],
        ["subitems", "item_subcategory_id", "public.item_subcategories", 'scope_group.id = "subitems"."item_subcategory_id"', "scope_item.restaurant_id = $1"],
        ["item_media", "item_id", "public.items", 'scope_item.id = "item_media"."item_id"', "scope_item.restaurant_id = $1"],
        ["order_items", "order_id", "public.orders", 'scope_order.id = "order_items"."order_id"', "scope_order.restaurant_id = $1"],
        ["order_item_subitems", "order_item_id", "public.order_items", 'scope_order_item.id = "order_item_subitems"."order_item_id"', "scope_order.restaurant_id = $1"],
        ["restaurant_addon_payments", "addon_id", "public.restaurant_addons", 'scope_addon.id = "restaurant_addon_payments"."addon_id"', "scope_addon.restaurant_id = $1"],
    ];
    const conversation = {
        id: "conversation-1",
        phone: "5511999991234",
        restaurant_id: "restaurant-1",
        blacklisted: false,
    };

    it("discovers the six explicitly allowed related tables without exposing support or arbitrary tables", async () => {
        mockedQuery
            .mockResolvedValueOnce({ rows: [conversation] })
            .mockResolvedValueOnce({ rows: [
                ...tables.map(([table_name]) => ({ table_name })),
                { table_name: "items" },
                { table_name: "support_messages" },
                { table_name: "owner_push_subscriptions" },
            ] });
        const result = await executeSupportMcpTool(conversation.id, "list_restaurant_data_sources", {});
        expect(result).toEqual({ sources: ["restaurants", ...tables.map(([name]) => name), "items"] });
        expect(mockedQuery).toHaveBeenNthCalledWith(2,
            expect.stringContaining("c.table_name = ANY($1::text[])"), [tables.map(([name]) => name)]);
    });

    it.each(tables)("scopes %s through its actual parent and verified conversation phone", async (table, key, parent, relation, scope) => {
        mockedQuery
            .mockResolvedValueOnce({ rows: [conversation] })
            .mockResolvedValueOnce({ rows: [{ table_name: table }] })
            .mockResolvedValueOnce({ rows: [
                { column_name: "id", data_type: "uuid" },
                { column_name: key, data_type: "uuid" },
                { column_name: "secret", data_type: "text" },
            ] })
            .mockResolvedValueOnce({ rows: [{ id: "related-row" }] });
        const result = await executeSupportMcpTool(conversation.id, "query_restaurant_data", {
            table, restaurant_id: "other-restaurant", columns: ["id", "secret"],
            filters: [{ column: key, operator: "eq", value: "parent-id" }], limit: 500,
        });
        expect(result).toEqual({ table, restaurant_id: conversation.restaurant_id, rows: [{ id: "related-row" }] });
        const [sql, params] = mockedQuery.mock.calls[3];
        expect(sql).toContain('SELECT "id" FROM public."' + table + '"');
        expect(sql).toContain(parent);
        expect(sql).toContain(relation);
        expect(sql).toContain(scope);
        expect(sql).toContain("scope_restaurant.id = $1");
        expect(sql).toContain("ANY($2::text[])");
        expect(sql).toContain('"' + key + '" = $3');
        expect(sql).toContain("LIMIT $4");
        expect(sql).not.toContain('"secret"');
        expect(params).toEqual(["restaurant-1", expect.arrayContaining(["5511999991234"]), "parent-id", 50]);
    });

    it("does not query related data without a conversation phone", async () => {
        mockedQuery
            .mockResolvedValueOnce({ rows: [{ ...conversation, phone: null }] })
            .mockResolvedValueOnce({ rows: [{ table_name: "order_items" }] })
            .mockResolvedValueOnce({ rows: [{ column_name: "id", data_type: "uuid" }] });
        await expect(executeSupportMcpTool(conversation.id, "query_restaurant_data", { table: "order_items" }))
            .resolves.toMatchObject({ error: expect.stringContaining("WhatsApp") });
        expect(mockedQuery).toHaveBeenCalledTimes(3);
    });

    it("continues to reject tables outside the supported data sources", async () => {
        mockedQuery
            .mockResolvedValueOnce({ rows: [conversation] })
            .mockResolvedValueOnce({ rows: [{ table_name: "items" }, { table_name: "support_messages" }] });
        await expect(executeSupportMcpTool(conversation.id, "query_restaurant_data", { table: "support_messages" }))
            .rejects.toThrow("Data source is not available");
        expect(mockedQuery).toHaveBeenCalledTimes(2);
    });
});

describe("support menu position diagnostics", () => {
    const conversation = { id: "conversation", phone: "5511999991234", restaurant_id: "restaurant-1" };
    const meals = { id: "meals", name: "MARMITAS", position: 2, items: [{ id: "a", position: 4 }, { id: "b", position: 5 }] };
    const drinks = { id: "drinks", name: "BEBIDAS", position: 6, items: [{ id: "c", position: 3 }] };
    const other = { id: "sides", name: "Porções", position: 4, items: [{ id: "d", position: 1 }] };
    const snapshot = { enabled: true, plus_active: true, pinned: [], categories: [meals, other, drinks] };

    function lookup(table: string, rows: unknown[], state: unknown) {
        mockedQuery
            .mockResolvedValueOnce({ rows: [conversation] })
            .mockResolvedValueOnce({ rows: [{ table_name: table }] })
            .mockResolvedValueOnce({ rows: [{ column_name: "id" }, { column_name: "position" }] })
            .mockResolvedValueOnce({ rows })
            .mockResolvedValueOnce({ rows: state ? [state] : [] });
        return executeSupportMcpTool(conversation.id, "query_restaurant_data", {
            table, columns: ["position"], restaurant_id: "other-store",
        });
    }

    it("distinguishes personalized and protected slots in one phone-scoped snapshot", async () => {
        await expect(lookup("categories", [meals, drinks], snapshot)).resolves.toMatchObject({
            menu_order: { verified: true, automatic_active: true },
            rows: [
                { position: 2, category_pinned: false, delivery_position_now: null, delivery_position_status: "may_vary_by_visitor" },
                { position: 6, delivery_position_now: 3, delivery_position_status: "only_matching_slot" },
            ],
        });
        expect(mockedQuery).toHaveBeenCalledTimes(5);
        const [sql, params] = mockedQuery.mock.calls[4];
        expect(params).toEqual(["restaurant-1", expect.arrayContaining([conversation.phone])]);
        for (const clause of ["scope_restaurant.id = $1", "imenu_plus_has_access", "s.restaurant_id = r.id",
            "a.product_key = 'ia_plus'", "c.restaurant_id = $1", "i.restaurant_id = $1", "c.is_paused IS NOT TRUE",
            "i.is_available IS TRUE", "i.available_for_delivery IS NOT FALSE"]) expect(sql).toContain(clause);
    });

    it.each([{ enabled: false }, { plus_active: false }])("shows the visible manual position for %j", async flags => {
        const state = { ...snapshot, ...flags, pinned: [meals.id], categories: [
            { ...other, items: [{ id: "d", position: 1, availability_schedule: [] }] }, meals,
            { ...drinks, availability_schedule: [] },
        ] };
        await expect(lookup("categories", [meals, drinks, other], state)).resolves.toMatchObject({
            menu_order: { automatic_active: false },
            rows: [
                { position: 2, category_pinned: false, delivery_position_now: 1, delivery_position_status: "manual" },
                { delivery_position_now: null, delivery_position_status: "hidden" },
                { delivery_position_now: null, delivery_position_status: "hidden" },
            ],
        });
    });

    it("does not mistake a pinned tab for pinned items", async () => {
        const state = { ...snapshot, pinned: [meals.id] };
        await expect(lookup("categories", [meals], state)).resolves.toMatchObject({
            rows: [{ category_pinned: true, delivery_position_now: 1, delivery_position_status: "pinned" }],
        });
        await expect(lookup("items", meals.items, state)).resolves.toMatchObject({
            rows: meals.items.map(() => ({ delivery_position_now: null, delivery_position_status: "may_vary_by_visitor" })),
        });
    });

    it("recomputes the visible slots at the end of an overnight item schedule", async () => {
        const overnight = [{ days: [3], start: "23:00", end: "01:00" }];
        const state = { ...snapshot, pinned: [drinks.id], categories: [
            { ...meals, name: "Bebidas e Lanches", items: [{ ...meals.items[0], availability_schedule: overnight }] },
            { ...other, availability_schedule: [{ days: [3], start: "11:00", end: "15:00" }] },
            { ...drinks, name: "Coca-Cola" },
        ] };
        jest.useFakeTimers({ now: new Date("2026-12-31T03:30:00Z") }); // Thursday 00:30 in São Paulo
        try {
            await expect(lookup("categories", state.categories, state)).resolves.toMatchObject({
                menu_order: { guidance: expect.stringContaining("sem busca") },
                rows: [
                    { delivery_position_now: 1, delivery_position_status: "only_matching_slot" },
                    { delivery_position_now: null, delivery_position_status: "hidden" },
                    { delivery_position_now: 2, delivery_position_status: "pinned" },
                ],
            });
            jest.setSystemTime(new Date("2026-12-31T04:00:00Z"));
            await expect(lookup("categories", [meals, drinks], state)).resolves.toMatchObject({
                rows: [
                    { delivery_position_now: null, delivery_position_status: "hidden" },
                    { delivery_position_now: 1, delivery_position_status: "pinned" },
                ],
            });
        } finally {
            jest.useRealTimers();
        }
    });

    it("treats a mixed lunch heading and a soft drink as independent slots", async () => {
        const categories = [{ ...meals, name: "Bebidas e Lanches" }, { ...drinks, name: "Coca-Cola" }];
        await expect(lookup("categories", categories, { ...snapshot, categories })).resolves.toMatchObject({
            rows: [1, 2].map(position => ({ delivery_position_now: position, delivery_position_status: "only_matching_slot" })),
        });
    });

    it("never treats unverified settings or tied positions as a known public rank", async () => {
        await expect(lookup("categories", [meals], null)).resolves.toMatchObject({ menu_order: { verified: false } });
        await expect(lookup("categories", [meals], {
            ...snapshot, enabled: false, categories: [meals, { ...other, position: meals.position }],
        })).resolves.toMatchObject({ rows: [{ delivery_position_now: null, delivery_position_status: "tied" }] });
        await expect(lookup("categories", [meals], {
            ...snapshot, pinned: [meals.id], categories: [meals, { ...other, position: meals.position }],
        })).resolves.toMatchObject({ rows: [{ delivery_position_now: null, delivery_position_status: "tied" }] });
        await expect(lookup("items", meals.items, {
            ...snapshot, enabled: false, categories: [{ ...meals, items: meals.items.map(item => ({ ...item, position: 2 })) }],
        })).resolves.toMatchObject({ rows: meals.items.map(() => ({ delivery_position_now: null, delivery_position_status: "tied" })) });
    });
});

it.each([
    ["Esse pix on-line vocês cobram?", "Taxa do Pix Online"],
    ["O cliente consegue acompanhar o pedido?", "Acompanhamento do pedido"],
    ["Recebe mensagem quando o pedido sai pra entrega?", "Atualizações de pedidos pelo WhatsApp para clientes"],
    ["Só sai na impressora 1, tenho 2 impressoras", "iMenu Impressora imprimir duas vias"],
    ["O robô sem IA manda o link?", "Robô WhatsApp tradicional link cardápio"],
    ["Só quero que o bot envie o link", "Robô WhatsApp tradicional link cardápio"],
    ["Quero que mande só o link", "Link e domínio do cardápio Robô"],
    ["O bot envia só o link do boleto?", "O bot envia só o link do boleto?"],
    ["Só quero o link do cardápio pra mandar pro cliente no WhatsApp", "Link e domínio do cardápio"],
    ["Não houve alteração alguma e está mostrando lá embaixo depois das bebidas", "Cardápio: atualização e organização"],
    ["As bebidas estão aparecendo antes das marmitas", "Cardápio: atualização e organização"],
    ["A posição da categoria mudou no cardápio", "Cardápio: atualização e organização"],
])("retrieves the official topic while preserving the original customer question: %s", async (body, topic) => {
    const result = await retrieveSupportKnowledge([{direction:"inbound",body}]);
    expect(result.automaticKnowledgeQuery).toBe(body);
    expect(mockedQuery.mock.calls[1][1][0]).toBe("%" + topic + "%");
});

it.each([
    ["Abra o Robô WhatsApp.", "Quero que mande só o link", "Robô WhatsApp tradicional link cardápio"],
    ["O robô sem IA envia o menu de opções.", "Só o link", "Robô WhatsApp tradicional link cardápio"],
    ["Abra Compartilhar cardápio.", "Quero que mande só o link", "Quero que mande só o link"],
    ["Abra o Robô WhatsApp.", "Só o link do boleto", "Só o link do boleto"],
    ["No Pix Online o pagamento é confirmado.", "Quanto?", "Taxa do Pix Online"],
    ["O repasse do Pix Online depende das vendas.", "Quanto?", "Quanto?"],
])("resolves short follow-ups only for the current topic: %s → %s", async (previous, body, topic) => {
    await retrieveSupportKnowledge([{ direction: "outbound", body: previous }, { direction: "inbound", body }]);
    expect(mockedQuery.mock.calls.at(-1)?.[1][0]).toBe("%" + topic + "%");
});
