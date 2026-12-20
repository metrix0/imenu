import { query, withTransaction } from "@/lib/database/sql";
import { decryptInstagramToken, InstagramInboxError, sendInstagramDirect, setInstagramSubscription } from "@/lib/api/instagram";
import { disconnectInstagramInbox, getInstagramInboxConnection, sendInstagramInboxMessage } from "./instagramInbox";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn(), withTransaction: jest.fn() }));
jest.mock("@/lib/addons/access", () => ({ hasIMenuPlusAccess: jest.fn() }));
jest.mock("@/lib/api/instagram", () => ({
    ...jest.requireActual("@/lib/api/instagram"),
    decryptInstagramToken: jest.fn(),
    sendInstagramDirect: jest.fn(),
    setInstagramSubscription: jest.fn(),
}));

const mockQuery = query as jest.Mock;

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
