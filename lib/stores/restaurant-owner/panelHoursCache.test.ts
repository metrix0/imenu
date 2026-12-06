import { readPanelHours, updatePanelHours, releasePanelHours } from "./panelHoursCache";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "./creationStore";

jest.mock("@/lib/database/supabaseClient", () => ({ supabase: { from: jest.fn() } }));
const from = supabase.from as jest.Mock;
const row = { is_closed: null, manual_open_until: null, paused_at: null, availability_json: {}, url_slug: "menu", first_time: false, onboarding_completed_at: null, preorder_only: false, allow_future_order_scheduling: false };
function respond(result: Promise<any>) {
    from.mockReturnValue({ select: () => ({ eq: () => ({ single: () => result }) }) });
}
beforeEach(() => { from.mockReset(); jest.useFakeTimers(); jest.setSystemTime(new Date("2026-12-04T12:00:00Z")); });
afterEach(() => { useCreationStore.getState().clear(); jest.useRealTimers(); });
test("shares concurrent and cached requests; only refreshes when explicitly requested", async () => {
    respond(Promise.resolve({ data: row, error: null }));
    await Promise.all([readPanelHours("a"), readPanelHours("a")]);
    await readPanelHours("a");
    expect(from).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(60 * 60 * 1000);
    await readPanelHours("a");
    expect(from).toHaveBeenCalledTimes(1);
    await readPanelHours("a", true);
    expect(from).toHaveBeenCalledTimes(2);
    releasePanelHours("a");
    await readPanelHours("a");
    expect(from).toHaveBeenCalledTimes(3);
});
test("saved fields override a pending stale response and remain cached", async () => {
    let finish!: (result: any) => void;
    respond(new Promise(resolve => { finish = resolve; }));
    const pending = readPanelHours("b");
    const availability = {"5":[{open:"12:00",close:"22:00"}]};
    updatePanelHours("b", { availability_json: availability, preorder_only: true });
    finish({data:row,error:null});
    expect(await pending).toMatchObject({availability_json:availability,preorder_only:true});
    updatePanelHours("b",{paused_at:"2026-12-04T12:00:00Z"});
    expect(await readPanelHours("b")).toMatchObject({paused_at:"2026-12-04T12:00:00Z"});
    expect(from).toHaveBeenCalledTimes(1);
});
test("does not share results between restaurants or cache failures", async () => {
    respond(Promise.resolve({data:null,error:new Error("offline")}));
    await expect(readPanelHours("c")).rejects.toThrow("offline");
    respond(Promise.resolve({data:{...row,url_slug:"other"},error:null}));
    expect(await readPanelHours("c")).toMatchObject({url_slug:"other"});
    expect(await readPanelHours("d")).toMatchObject({url_slug:"other"});
    expect(from).toHaveBeenCalledTimes(3);
});

test("remembers verified hours across panel releases, applies saves, and isolates accounts", async () => {
    useCreationStore.getState().setRestaurantId("cached-hours");
    const initial = { ...row, manual_open_until: "2026-12-05T03:00:00Z", availability_json: { "5": [{ open: "12:00", close: "22:00" }] } };
    respond(Promise.resolve({ data: initial, error: null }));
    await readPanelHours("cached-hours", true);
    expect(useCreationStore.getState().storeHoursSnapshot).toEqual({
        restaurantId: "cached-hours", availability_json: initial.availability_json,
        is_closed: null, manual_open_until: initial.manual_open_until, paused_at: null,
    });
    releasePanelHours("cached-hours");
    updatePanelHours("cached-hours", { manual_open_until: null, is_closed: "2026-12-04T12:00:00Z", logo_url: "new-logo" });
    expect(useCreationStore.getState().storeHoursSnapshot).toMatchObject({ manual_open_until: null, is_closed: "2026-12-04T12:00:00Z" });
    expect(useCreationStore.getState().storeHoursSnapshot).not.toHaveProperty("logo_url");
    respond(Promise.resolve({ data: null, error: new Error("offline") }));
    await expect(readPanelHours("cached-hours", true)).rejects.toThrow("offline");
    expect(useCreationStore.getState().storeHoursSnapshot?.is_closed).toBe("2026-12-04T12:00:00Z");
    useCreationStore.getState().setRestaurantId("another-store");
    expect(useCreationStore.getState().storeHoursSnapshot).toBeNull();
    updatePanelHours("cached-hours", { paused_at: "2026-12-04T12:00:00Z" });
    expect(useCreationStore.getState().storeHoursSnapshot).toBeNull();
});
