import { query, withTransaction } from "@/lib/database/sql";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { decryptInstagramToken, InstagramInboxError, instagramMessageIdentity, sendInstagramDirect, setInstagramSubscription } from "@/lib/api/instagram";
import { disconnectInstagramInbox, getInstagramInboxConnection, getInstagramInboxThread, recordInstagramInboxEvent, sendInstagramInboxMessage } from "./instagramInbox";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/api/instagram", () => ({
    ...jest.requireActual("@/lib/api/instagram"),
    decryptInstagramToken: jest.fn(() => "test-token"),
    sendInstagramDirect: jest.fn(),
    setInstagramSubscription: jest.fn(),
}));

const mockQuery = query as jest.Mock;

test("Instagram thread sorts by the numeric database ID before casting it to text for the client", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] }).mockImplementationOnce(async (sql: string) => {
        expect(sql).toContain("ORDER BY instagram_messages.id DESC LIMIT 41");
        return { rows: ["10", "9", "8", "7"].map(id => ({ id, actor: "customer", body: "Olá", send_status: "sent" })) };
    });
    const result = await getInstagramInboxThread({ restaurantId: "store", chatId: "ig:account:participant" }, null);
    expect(result.messages.map(message => message.id)).toEqual(["7", "8", "9", "10"]);
});

test.each([[true, "connected"], [false, "disconnected"]])("classifies an existing Instagram connection with connected=%s", async (connected, connectionState) => {
    mockQuery.mockResolvedValueOnce({ rows: [{ connected, username: "store" }] });
    await expect(getInstagramInboxConnection("store")).resolves.toMatchObject({ connectionState });
});

test("an absent Instagram connection is unconfigured", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(getInstagramInboxConnection("store")).resolves.toBeUndefined();
});

test("manual disconnection removes a connection even if its token was invalidated", async () => {
    const client = { query: jest.fn().mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ encrypted_token: null }] }) };
    (withTransaction as jest.Mock).mockImplementationOnce(callback => callback(client));

    await disconnectInstagramInbox("store");

    expect(setInstagramSubscription).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenLastCalledWith("DELETE FROM instagram_connections WHERE restaurant_id = $1", ["store"]);
});

test("provider rejection invalidates only the rejected token and retains the disconnected account", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ encrypted_token: "old-token", account_id: "account", participant_id: "participant" }] })
        .mockResolvedValueOnce({ rows: [{ id: "message" }] });
    (decryptInstagramToken as jest.Mock).mockReturnValueOnce("token");
    (sendInstagramDirect as jest.Mock).mockRejectedValueOnce(new InstagramInboxError("Token inválido", 401));

    await expect(sendInstagramInboxMessage({ restaurantId: "store", chatId: "ig:account:participant" }, "request", "Olá"))
        .rejects.toThrow("Token inválido");

    expect(mockQuery).toHaveBeenLastCalledWith("UPDATE instagram_connections SET encrypted_token = NULL WHERE restaurant_id = $1 AND encrypted_token = $2", ["store", "old-token"]);
});

function encodeMetaMessageId(value: string) {
    return Buffer.from(value).toString("base64")
        .replace(/[Z+/=]/g, character => ({ Z: "ZA", "+": "ZB", "/": "ZC", "=": "ZD" })[character]!);
}

const accountId = "123456789";
const participantId = "987654321";
const chatId = "ig:" + accountId + ":" + participantId;
const restaurantId = "test-restaurant";
const suffix = ":1:IGMessageID:123456789:111222333444555666:999888777666555444";
const echoId = encodeMetaMessageId("ig_dm_item" + suffix);
const sendId = encodeMetaMessageId("new_ig_dm_item" + suffix);
const connection = { restaurant_id: restaurantId, account_id: accountId, participant_id: participantId, encrypted_token: "fixture" };
const transactionQuery = jest.fn();

beforeEach(() => {
    (hasIMenuPlusAccess as jest.Mock).mockResolvedValue(true);
    (withTransaction as jest.Mock).mockImplementation(async work => work({ query: transactionQuery }));
    transactionQuery.mockResolvedValue({ rows: [] });
});

test("Meta Send API and webhook IDs identify the same DM, while unknown IDs stay opaque", () => {
    const expected = { canonical: echoId, aliases: [echoId, sendId] };
    expect(instagramMessageIdentity(sendId)).toEqual(expected);
    expect(instagramMessageIdentity(echoId)).toEqual(expected);
    expect(instagramMessageIdentity("opaque-provider-id")).toEqual({ canonical: "opaque-provider-id", aliases: ["opaque-provider-id"] });
    expect(instagramMessageIdentity(encodeMetaMessageId("ig_dm_item" + suffix + "1")).canonical).not.toBe(echoId);
});

test("an echo checks both provider ID forms before inserting a message", async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [connection] });
    transactionQuery.mockImplementation(async (sql: string) => ({
        rows: sql.includes("FOR SHARE") ? [connection] : [],
    }));
    await recordInstagramInboxEvent(accountId, {
        sender: { id: accountId }, recipient: { id: participantId },
        message: { mid: echoId, text: "Reply", is_echo: true },
    }, jest.fn());

    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("pg_advisory_xact_lock"), ["instagram-message:" + echoId]);
    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("provider_message_id = ANY($9::text[])"),
        [restaurantId, chatId, echoId, "human", "Reply", false, null, expect.any(Date), [echoId, sendId]]);
});

test("a successful send reconciles an earlier echo and stores the same canonical ID", async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [connection] }).mockResolvedValueOnce({ rows: [{ id: "10" }] });
    (sendInstagramDirect as jest.Mock).mockResolvedValue(sendId);
    await sendInstagramInboxMessage({ restaurantId, chatId }, "request", "Reply");

    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("pg_advisory_xact_lock"), ["instagram-message:" + echoId]);
    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("request_id IS NULL AND actor = 'human'"),
        [restaurantId, chatId, [echoId, sendId], "10"]);
    expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining("SET provider_message_id = $2, send_status = 'sent'"), ["10", echoId]);
});
