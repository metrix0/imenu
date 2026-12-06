import { landingAssignment, resolveLandingAssignment, readLandingAssignment, landingExperimentEnvironment, isLandingExperimentExcluded, conversionRate, LANDING_EXPERIMENT } from "../landingExperiment";

test("stable balanced assignment is derived from a valid random UUID", () => {
    const a = "00000000-0000-4000-8000-000000000000";
    const b = "00000000-0000-4000-8000-000000000001";
    expect(landingAssignment(a)).toEqual({ id: a, variant: "A" });
    expect(landingAssignment(b)).toEqual({ id: b, variant: "B" });
    expect(readLandingAssignment("other=1; " + LANDING_EXPERIMENT.cookie + "=" + b)).toEqual(landingAssignment(b));
    expect(landingAssignment("bad")).toBeNull();
    expect(readLandingAssignment(LANDING_EXPERIMENT.cookie + "=invalid")).toBeNull();
});
test("environment isolation and empty sample", () => {
    expect(landingExperimentEnvironment("www.imenuapp.com.br")).toBe("production");
    expect(landingExperimentEnvironment("preview.imenuapp.com.br")).toBe("preview");
    expect(landingExperimentEnvironment("localhost")).toBe("local");
    expect(landingExperimentEnvironment("other.imenuapp.com.br")).toBeNull();
    expect(conversionRate(0, 0)).toBeNull();
    expect(conversionRate(100, 15)).toBe(0.15);
});

test("internal browsers cannot attribute registrations to an existing assignment", () => {
    const cookie = LANDING_EXPERIMENT.cookie + "=00000000-0000-4000-8000-000000000001";
    expect(isLandingExperimentExcluded(cookie)).toBe(false);
    expect(readLandingAssignment(cookie)).not.toBeNull();
    const excluded = cookie + "; " + LANDING_EXPERIMENT.exclusionCookie + "=1";
    expect(isLandingExperimentExcluded(excluded)).toBe(true);
    expect(readLandingAssignment(excluded)).toBeNull();
    expect(isLandingExperimentExcluded(LANDING_EXPERIMENT.exclusionCookie + "=10")).toBe(false);
});

test("server render reuses a returning visitor and allocates only for an eligible new visitor", () => {
    const a = "00000000-0000-4000-8000-000000000000";
    const b = "00000000-0000-4000-8000-000000000001";
    const createId = jest.fn(() => b);
    const cookie = LANDING_EXPERIMENT.cookie + "=";
    expect(resolveLandingAssignment("localhost", cookie + a, createId)).toEqual(landingAssignment(a));
    expect(resolveLandingAssignment("localhost", cookie + b, createId)).toEqual(landingAssignment(b));
    expect(resolveLandingAssignment("localhost", cookie + b + "; " + LANDING_EXPERIMENT.exclusionCookie + "=1", createId)).toBeNull();
    expect(resolveLandingAssignment("example.com", "", createId)).toBeNull();
    expect(createId).not.toHaveBeenCalled();
    expect(resolveLandingAssignment("localhost", "", createId)).toEqual(landingAssignment(b));
    expect(createId).toHaveBeenCalledTimes(1);
});
