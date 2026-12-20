import { useCreationStore } from "./creationStore";
import { useSalesStore } from "./iaVendasStore";

jest.mock("@/lib/database/supabaseClient", () => ({
  supabase: { auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: "test" } } }) } },
}));
const restaurant = "test-restaurant";
const deadline = "2027-01-04T12:00:00Z";
function response(data: unknown) {
  return { ok: true, json: async () => data } as Response;
}
beforeEach(() => {
  useCreationStore.getState().clear();
  useCreationStore.getState().setRestaurantId(restaurant);
  useSalesStore.setState({ analysisSnapshot: null, usageAccess: null, restaurant_id: null, conversation_id: null, analysisMode: false });
  global.fetch = jest.fn();
});
test("entitlement and PRONTO requests never ask for usage", async () => {
  (fetch as jest.Mock).mockResolvedValueOnce(response({ active: true, periodEndsAt: deadline }))
    .mockResolvedValueOnce(response({ latest_analysis_finished_at: deadline }));
  const s = useSalesStore.getState();
  await Promise.all([s.refreshPlus(restaurant), s.refreshPlus(restaurant)]);
  await s.refreshAnalysis(restaurant);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect((fetch as jest.Mock).mock.calls.map(call => call[0])).toEqual([
    "/api/ia-vendas?plus_only=1&restaurant_id=test-restaurant",
    "/api/ia-vendas?analysis_only=1&restaurant_id=test-restaurant",
  ]);
  expect(useCreationStore.getState().plusSnapshot).toMatchObject({ active: true, periodEndsAt: deadline });
  expect(useSalesStore.getState().analysisSnapshot).toMatchObject({ restaurantId: restaurant, finishedAt: deadline });
  expect(useSalesStore.getState().usageAccess).toBeNull();
});
test("confirmed payment supersedes a pending pre-payment read and coalesces duplicate callbacks", async () => {
  let resolveOld!: (response: Response) => void;
  (fetch as jest.Mock).mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce(response({ active: true, periodEndsAt: deadline }));
  const s = useSalesStore.getState();
  const old = s.refreshPlus(restaurant);
  await Promise.resolve();
  const paid = s.refreshPlus(restaurant, true);
  const callback = s.refreshPlus(restaurant, true);
  expect(paid).toBe(callback);
  await paid;
  resolveOld(response({ active: false, periodEndsAt: null }));
  await old;
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(useCreationStore.getState().plusSnapshot).toMatchObject({ active: true, periodEndsAt: deadline });
});
test("a newer feature response without a date does not discard the entitlement deadline", () => {
  const s = useCreationStore.getState();
  s.rememberPlus(restaurant, true, 20);
  s.rememberPlus(restaurant, true, 10, deadline);
  expect(useCreationStore.getState().plusSnapshot).toMatchObject({ active: true, checkedAt: 20, periodEndsAt: deadline });
  s.rememberPlus(restaurant, true, 30);
  expect(useCreationStore.getState().plusSnapshot?.periodEndsAt).toBe(deadline);
  s.rememberPlus(restaurant, false, 40);
  s.rememberPlus(restaurant, true, 35, deadline);
  expect(useCreationStore.getState().plusSnapshot).toMatchObject({ active: false, periodEndsAt: null });
});
test("renewal eligibility follows the verified period and clears after renewal", async () => {
  const s = useCreationStore.getState();
  s.rememberPlus(restaurant, true, 20);
  s.rememberPlus(restaurant, true, 10, deadline, "card");
  s.rememberPlus(restaurant, true, 30);
  expect(useCreationStore.getState().plusSnapshot).toMatchObject({ periodEndsAt: deadline, renewalKind: "card" });

  const nextDeadline = "2027-02-04T12:00:00Z";
  (fetch as jest.Mock).mockResolvedValueOnce(response({ active: true, periodEndsAt: nextDeadline, renewalKind: null }));
  await useSalesStore.getState().refreshPlus(restaurant, true);
  expect(useCreationStore.getState().plusSnapshot).toMatchObject({ periodEndsAt: nextDeadline, renewalKind: null });
});
test("analysis conversation loads omit quotas but assistant loads retain full access", async () => {
  const assistantAccess = { plus: true, tokens_remaining: 100 };
  (fetch as jest.Mock).mockResolvedValueOnce(response({ restaurant_id: restaurant, plus: true, access: null, messages: [] }))
    .mockResolvedValueOnce(response({ restaurant_id: restaurant, plus: true, access: assistantAccess, messages: [] }));
  const s = useSalesStore.getState();
  await s.load(restaurant, undefined, false, true);
  expect((fetch as jest.Mock).mock.calls[0][0]).toContain("surface=analysis");
  expect(useSalesStore.getState().usageAccess).toBeNull();
  await s.load(restaurant, undefined, false, false);
  expect((fetch as jest.Mock).mock.calls[1][0]).not.toContain("surface=analysis");
  expect(useSalesStore.getState().usageAccess?.access).toEqual(assistantAccess);
});

test("background analysis refresh keeps the visible state while awaiting a response", async () => {
  const running = { id: "pending-analysis", kind: "analysis" };
  useSalesStore.setState({ restaurant_id: restaurant, conversation_id: "analysis", analysisMode: true, running, loading: false, busy: false, acting: false });
  let resolveResponse!: (value: Response) => void;
  (fetch as jest.Mock).mockReturnValueOnce(new Promise(resolve => { resolveResponse = resolve; }));
  const refresh = useSalesStore.getState().load(restaurant, "analysis", false, true, true);
  await Promise.resolve();
  expect(useSalesStore.getState()).toMatchObject({ loading: false, running });
  resolveResponse(response({ restaurant_id: restaurant, conversation_id: "analysis", messages: [], running: null }));
  await refresh;
  expect(useSalesStore.getState()).toMatchObject({ loading: false, running: null });
});
