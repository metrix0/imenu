const assert = require("node:assert/strict");

// Samples start before the action and contain raw getBoundingClientRect() values.
function assertStableLayout(samples, anchors) {
    assert(Array.isArray(anchors) && anchors.length > 0, "Missing stable layout anchors");
    assert(Array.isArray(samples) && samples.length >= 3, "Missing before, intermediate or settled samples");

    const peaks = {};
    for (const name of anchors) {
        let peak = 0;
        for (const [index, sample] of samples.entries()) {
            const rect = sample[name];
            assert(Number.isFinite(rect?.x) && Number.isFinite(rect?.y) && rect.width > 0 && rect.height > 0,
                `Missing visible anchor ${name} at sample ${index}`);
            const start = samples[0][name];
            peak = Math.max(peak, Math.abs(rect.x - start.x), Math.abs(rect.y - start.y));
        }
        peaks[name] = peak;
    }

    // Allow subpixel rounding while flagging a full CSS pixel of displacement.
    const moved = Object.entries(peaks).filter(([, peak]) => peak >= 1);
    assert.equal(moved.length, 0, `Layout shift: ${moved.map(([name, peak]) => `${name} ${peak}px`).join(", ")}`);
    return peaks;
}

module.exports = { assertStableLayout };
