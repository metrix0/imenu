import { resolveLandingAssignment } from "../landingExperimentServer";
import { LANDING_REVAMP, landingRegistrations, landingExperimentProperties, landingAssignment, readLandingAssignment, landingExperimentEnvironment, isLandingExperimentExcluded, conversionRate, LANDING_EXPERIMENT } from "../landingExperiment";

test("historical assignments retain their original variant", () => {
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

test("a visitor without a legacy assignment is not attributed to the experiment", () => {
    expect(readLandingAssignment("")).toBeNull();
    expect(readLandingAssignment("other=1")).toBeNull();
});

test("the revamp has an independent, sticky split and separate attribution", () => {
    const a = "00000000-0000-4000-8000-000000000000";
    const b = "00000000-0000-4000-8000-000000000001";
    const legacy = LANDING_EXPERIMENT.cookie + "=" + a;
    const both = legacy + "; " + LANDING_REVAMP.cookie + "=" + b;
    expect(resolveLandingAssignment("preview", legacy, () => b)).toEqual(landingAssignment(b));
    expect(resolveLandingAssignment("preview", both, () => a)).toEqual(landingAssignment(b));
    expect(resolveLandingAssignment(null, both, () => a)).toBeNull();
    const excluded = both + "; " + LANDING_EXPERIMENT.exclusionCookie + "=1";
    expect(resolveLandingAssignment("preview", excluded, () => a)).toBeNull();
    expect(landingRegistrations(excluded)).toEqual([]);
    expect(landingRegistrations(both).map(item => landingExperimentProperties(item, "preview"))).toMatchObject([
        { experiment_id: LANDING_EXPERIMENT.id, assignment_id: a, variant: "A" },
        { experiment_id: LANDING_REVAMP.id, assignment_id: b, variant: "B" },
    ]);
});
