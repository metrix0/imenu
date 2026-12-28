const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const sharp = require("sharp");
const { refreshReference } = require("./capture-visual-reference.cjs");
const { scenes, viewports } = require("../lib/dev/visual-reference.json");

const firstRelease = "1".repeat(40);
const secondRelease = "2".repeat(40);

async function captureFixture(directory) {
    for (const [viewport, { width, height }] of Object.entries(viewports)) {
        const create = height => sharp({ create: { width, height, channels: 3, background: "#f1f3f5" } })
            .png().toBuffer();
        const viewportImage = await create(height);
        const fullPageImage = viewport === "desktop" ? await create(height * 3) : viewportImage;
        for (const scene of scenes) {
            const fullHeight = viewport === "desktop" && (scene.fullPage || scene.fitViewportTo);
            await fs.writeFile(path.join(directory, `${scene.id}-${viewport}.png`), fullHeight ? fullPageImage : viewportImage);
        }
    }
}

test("publishes only complete references for the release still in production", async context => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "imenu-visual-reference-test-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    const current = () => fs.readFile(path.join(root, "current"), "utf8");

    const first = await refreshReference(root, { readSha: async () => firstRelease, capture: captureFixture });
    assert.equal(first.sha, firstRelease);
    assert.equal(await current(), firstRelease);

    const sheet = path.join(root, "versions", firstRelease, "contact-sheet.jpg");
    assert.equal((await sharp(sheet).metadata()).format, "jpeg");
    await fs.unlink(sheet);

    const skipCapture = async () => { throw new Error("unexpected capture"); };
    assert.deepEqual(await refreshReference(root, { readSha: async () => firstRelease, capture: skipCapture }), first);
    assert.equal((await sharp(sheet).metadata()).format, "jpeg");
    assert.equal(await refreshReference(root, {
        readSha: async () => firstRelease, capture: skipCapture, expectedSha: secondRelease,
    }), null);

    await assert.rejects(refreshReference(root, {
        readSha: async () => secondRelease, capture: async () => {},
    }), { code: "ENOENT" });
    assert.equal(await current(), firstRelease);

    let reads = 0;
    await assert.rejects(refreshReference(root, {
        readSha: async () => reads++ === 0 ? secondRelease : firstRelease,
        capture: captureFixture,
    }), /changed during screenshot capture/);
    assert.equal(await current(), firstRelease);

    const second = await refreshReference(root, { readSha: async () => secondRelease, capture: captureFixture });
    assert.equal(second.sha, secondRelease);
    assert.equal(await current(), secondRelease);
    assert.deepEqual((await fs.readdir(root)).sort(), ["current", "versions"]);
});

test("rejects a clipped desktop page or oversized viewport capture and keeps the active gallery", async context => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "imenu-visual-reference-test-"));
    context.after(() => fs.rm(root, { recursive: true, force: true }));
    await refreshReference(root, { readSha: async () => firstRelease, capture: captureFixture });
    for (const [file, height] of [["configuracoes-desktop.png", viewports.desktop.height - 1],
        ["configuracoes-mobile.png", viewports.mobile.height + 1],
        ["nfce-expandida-mobile.png", viewports.mobile.height + 1],
        ["adicionar-categoria-desktop.png", viewports.desktop.height + 1]]) {
        await assert.rejects(refreshReference(root, {
            readSha: async () => secondRelease,
            capture: async directory => {
                await captureFixture(directory);
                const target = path.join(directory, file);
                const image = await fs.readFile(target);
                image.writeUInt32BE(height, 20);
                await fs.writeFile(target, image);
            },
        }), /Invalid reference image/);
        assert.equal(await fs.readFile(path.join(root, "current"), "utf8"), firstRelease);
    }
});
