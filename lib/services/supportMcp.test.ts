import { query } from "@/lib/database/sql";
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
