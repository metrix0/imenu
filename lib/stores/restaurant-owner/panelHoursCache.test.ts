import { readPanelHours, updatePanelHours, releasePanelHours } from "./panelHoursCache";
import { supabase } from "@/lib/database/supabaseClient";

jest.mock("@/lib/database/supabaseClient", () => ({ supabase: { from: jest.fn() } }));
const from = supabase.from as jest.Mock;
const row = { is_closed: null, manual_open_until: null, paused_at: null, availability_json: {}, url_slug: "menu", first_time: false, onboarding_completed_at: null, preorder_only: false, allow_future_order_scheduling: false };
function respond(result: Promise<any>) {
    from.mockReturnValue({ select: () => ({ eq: () => ({ single: () => result }) }) });
}
beforeEach(() => { from.mockReset(); jest.useFakeTimers(); jest.setSystemTime(new Date("2026-12-04T12:00:00Z")); });
afterEach(() => jest.useRealTimers());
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
