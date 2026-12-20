import { NextResponse } from "next/server";
import { GET } from "./route";
import { authorize } from "@/lib/dev/authorize";
import { runPostHogQuery } from "@/lib/analytics/posthogQuery";

jest.mock("@/lib/dev/authorize", () => ({ authorize: jest.fn() }));
jest.mock("@/lib/analytics/posthogQuery", () => ({ runPostHogQuery: jest.fn() }));

const request = new Request("https://www.imenuapp.com.br/api/dev/ab?view=history", { headers: { host: "www.imenuapp.com.br" } });

test("archive returns the fixed production snapshot without querying PostHog", async () => {
    jest.mocked(authorize).mockResolvedValue(null);
    const response = await GET(request);
    expect(response.status).toBe(200);
    const { experiments } = await response.json();
    expect(experiments).toHaveLength(1);
    expect(experiments[0]).toMatchObject({
        winner: "B", snapshotAt: "2026-12-19T18:26:58.814Z",
        rows: [
            { variant: "A", visitors: 383, registrations: 55, matureVisitors: 176, matureRegistrations: 22 },
            { variant: "B", visitors: 428, registrations: 71, matureVisitors: 186, matureRegistrations: 31 },
        ],
        probabilityWinner: { partial: 0.807, mature: 0.866 },
    });
    expect(runPostHogQuery).not.toHaveBeenCalled();
});

test("archive remains restricted to authorized users", async () => {
    jest.mocked(authorize).mockResolvedValue(NextResponse.json({ error: "Acesso negado." }, { status: 403 }));
    const response = await GET(request);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Acesso negado." });
    expect(runPostHogQuery).not.toHaveBeenCalled();
});

test("the revamp dashboard uses only the new cohort and selected environment", async () => {
    jest.mocked(authorize).mockResolvedValue(null);
    jest.mocked(runPostHogQuery).mockResolvedValue([["B", 25, 4, 10, 2]]);
    const response = await GET(new Request("https://preview.imenuapp.com.br/api/dev/ab?experiment=revamp", {
        headers: { host: "preview.imenuapp.com.br" },
    }));
    expect(runPostHogQuery).toHaveBeenCalledWith(expect.stringContaining("properties.experiment_id = 'landing-revamp-v1'"));
    expect(runPostHogQuery).toHaveBeenCalledWith(expect.stringContaining("properties.environment = 'preview'"));
    expect(await response.json()).toMatchObject({ enabled: true, rows: [
        { variant: "A", visitors: 0 },
        { variant: "B", visitors: 25, registrations: 4, matureVisitors: 10, matureRegistrations: 2 },
    ] });
});
