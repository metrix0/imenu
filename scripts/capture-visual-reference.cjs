const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const catalog = require("../lib/dev/visual-reference.json");

const production = "https://www.imenuapp.com.br";
const qaDirectory = path.join(os.homedir(), "AI-Apps", "iMenu-QA");
const shaPattern = /^[a-f0-9]{40}$/;

async function publishedSha() {
    const response = await fetch(`${production}/api/health`, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
    });
    const sha = response.headers.get("x-imenu-revision");
    assert(response.ok && shaPattern.test(sha ?? ""), "Production did not report a healthy identified release");
    return sha;
}

async function openScene(page, scene, base) {
    const response = await page.goto(base + scene.route, { waitUntil: "domcontentloaded" });
    assert(response?.ok() && new URL(page.url()).pathname === scene.route, `Could not open ${scene.route}`);

    const dialog = page.getByRole("dialog").filter({ visible: true });
    let dialogTitle;
    switch (scene.id) {
        case "historico":
            await page.getByRole("heading", { name: /Histórico/ }).first().waitFor();
            break;
        case "configuracoes":
            await page.getByRole("heading", { name: "Configurações" }).waitFor();
            break;
        case "nfce-expandida":
        case "dropdown-aberto": {
            const card = page.locator(scene.fitViewportTo);
            await card.getByRole("button", { name: /^Expandir .*NFC-e/ }).click();
            await card.getByRole("button", { name: /^Recolher .*NFC-e/ }).waitFor();
            await card.getByText("Certificado A1", { exact: true }).waitFor();
            await card.getByLabel(/^(CNPJ|Inscrição estadual|Razão social)$/).evaluateAll(fields => {
                for (const field of fields) field.setAttribute("data-reference-redact", "");
            });
            break;
        }
        case "adicionar-categoria":
            await page.getByRole("button", { name: /^(Adicionar|Nova) categoria$/ }).filter({ visible: true }).first().click();
            dialogTitle = "Adicionar categoria";
            break;
        case "configuracoes-item":
            await page.getByRole("button", { name: /^Configurações de / }).filter({ visible: true }).first().click();
            dialogTitle = "Configurações do item";
            break;
        case "plus":
            await page.getByRole("button", { name: "Quero iMenu Plus", exact: true }).click();
            dialogTitle = /Restaurantes iMenu Plus/;
            break;
        case "perfil-cliente":
            await page.getByRole("row").filter({ has: page.getByText("Cliente QA Visual", { exact: true }) }).click();
            dialogTitle = "Cliente QA Visual";
            break;
    }
    if (dialogTitle) {
        const visibleDialog = dialog.filter({ has: page.getByRole("heading", { name: dialogTitle }) });
        // The dialog is in the DOM before its enter transition finishes.
        await page.waitForFunction(element => element.isConnected && getComputedStyle(element).opacity === "1",
            await visibleDialog.elementHandle(), { timeout: 20000 });
    }
    await page.locator('[data-ui="loader"]:visible, .panel-history-table[aria-busy="true"]:visible').first()
        .waitFor({ state: "hidden" });
    await page.getByText("Calculando fechamento de caixa...", { exact: true }).waitFor({ state: "hidden" });
}

async function registerCaptureRoutes(context, base) {
    await context.route("**/*", route => {
        const request = route.request();
        return ["GET", "HEAD", "OPTIONS"].includes(request.method()) ? route.continue() : route.abort();
    });

    const customer = { name: "Cliente QA Visual", phone: "11900000000", address: null, opted_out_at: null };
    const metrics = { order_count: 3, spending_cents: 13200, average_ticket_cents: 4400 };
    const row = { ...customer, ...metrics, segment: "Frequente", habits: [], last_purchase: "2026-09-01", favorite_product: null };

    // Render the production UI with an example profile, protecting personal information and requiring no database writes.
    await context.route(url => url.origin === base && url.pathname === "/api/customers", route => {
        if (route.request().method() !== "GET") return route.abort();
        const details = new URL(route.request().url()).searchParams.has("phone");
        return route.fulfill({
            json: details
                ? { customer, metrics, orders: [], orderTotal: 0, favorites: [], habits: [] }
                : { customers: [row], total: 1 },
        });
    });

    // The offer is a production UI state. Model a free account only on its reference route.
    await context.route(url => url.origin === base && url.pathname === "/api/ia-vendas" && url.searchParams.get("plus_only") === "1", route => {
        if (route.request().method() !== "GET") return route.abort();
        const referrer = route.request().headers()["referer"];
        if (referrer && new URL(referrer).pathname === "/painel/conversas") {
            return route.fulfill({ json: { active: false, periodEndsAt: null, renewalKind: null } });
        }
        return route.fallback();
    });
}

async function frameCaptureViewport(page, selector, size, fitEntireSection) {
    const section = page.locator(selector);
    await section.evaluate(async element => {
        await document.fonts.ready;
        await Promise.allSettled(element.getAnimations({ subtree: true })
            .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
            .map(animation => animation.finished));
    });
    if (fitEntireSection) {
        const height = await section.evaluate(element => {
            const topMargin = parseFloat(getComputedStyle(element).scrollMarginTop) || 0;
            return Math.ceil(element.getBoundingClientRect().height + topMargin + 24);
        });
        if (height > size.height) await page.setViewportSize({ width: size.width, height });
    }
    const framed = await section.evaluate((element, fitEntireSection) => {
        element.scrollIntoView({ block: "start", behavior: "instant" });
        const bounds = element.getBoundingClientRect();
        return bounds.top >= 0 && bounds.top < innerHeight && (!fitEntireSection || bounds.bottom <= innerHeight + 1);
    }, fitEntireSection);
    assert(framed, "Could not frame the expanded editor");
}

async function captureScenes(output) {
    const { chromium } = require(path.join(qaDirectory, "node_modules", "playwright"));
    const { ensureLogin } = require(path.join(qaDirectory, "auth.cjs"));
    const browser = await chromium.launch({ channel: "msedge", headless: true });

    try {
        const context = await browser.newContext({ serviceWorkers: "block" });
        const page = await context.newPage();
        page.setDefaultTimeout(20000);
        await ensureLogin(page, production);
        const base = new URL(page.url()).origin;
        assert(["https://imenuapp.com.br", production].includes(base), "Unexpected production origin");

        await registerCaptureRoutes(context, base);

        for (const [viewport, size] of Object.entries(catalog.viewports)) {
            for (const scene of catalog.scenes) {
                try {
                    await page.setViewportSize(size);
                    await openScene(page, scene, base);
                    const desktop = viewport === "desktop";
                    if (scene.fitViewportTo) await frameCaptureViewport(page, scene.fitViewportTo, size, desktop);
                    if (scene.id === "dropdown-aberto") {
                        const dropdown = page.locator(scene.fitViewportTo).getByRole("button", { name: "Tributação", exact: true });
                        await dropdown.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
                        await dropdown.click();
                        const menu = page.getByRole("listbox", { name: "Tributação", exact: true });
                        await menu.getByRole("option", { name: "Padrão dos itens", exact: true }).waitFor();
                        assert(await menu.evaluate(async element => {
                            await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
                            const { top, bottom, left, width } = element.getBoundingClientRect();
                            const x = left + width / 2;
                            return top >= 0 && bottom <= innerHeight && element.contains(document.elementFromPoint(x, bottom - 4));
                        }), "Could not frame the open dropdown");
                    }
                    await page.evaluate(async () => {
                        await document.fonts.ready;
                        const visibleImages = [...document.images].filter(image => {
                            const bounds = image.getBoundingClientRect();
                            return bounds.height > 0 && bounds.top < innerHeight && bounds.bottom > 0;
                        });
                        await Promise.race([
                            Promise.allSettled(visibleImages.map(image => image.decode())),
                            new Promise(resolve => setTimeout(resolve, 4000)),
                        ]);
                    });
                    const fullPage = desktop && scene.fullPage === true;
                    const expectedHeight = fullPage
                        ? await page.evaluate(() => document.scrollingElement.scrollHeight)
                        : page.viewportSize().height;
                    const image = await page.screenshot({
                        path: path.join(output, `${scene.id}-${viewport}.png`),
                        fullPage,
                        animations: "disabled",
                        style: [
                            'button[aria-label="Suporte via WhatsApp"] { display: none !important; }',
                            "input[type=email], input[type=tel], input[autocomplete=street-address], [data-reference-redact] { -webkit-text-fill-color: transparent !important; }",
                        ].join("\n"),
                    });
                    assert(image.readUInt32BE(20) >= expectedHeight, "Screenshot clipped the document");
                } catch (error) {
                    throw new Error(`Capture failed for ${scene.id} at ${viewport}: ${error.name}`, { cause: error });
                }
            }
        }
    } finally {
        await browser.close();
    }
}

async function checkImages(directory) {
    for (const [viewport, size] of Object.entries(catalog.viewports)) {
        for (const scene of catalog.scenes) {
            const name = `${scene.id}-${viewport}.png`;
            const image = await fs.readFile(path.join(directory, name));
            const height = image.length >= 24 ? image.readUInt32BE(20) : 0;
            const fullHeight = viewport === "desktop" && (scene.fullPage || scene.fitViewportTo);
            const expectedHeight = fullHeight ? height >= size.height : height === size.height;
            assert(image.length >= 24 && image.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))
                && image.readUInt32BE(16) === size.width && expectedHeight,
            `Invalid reference image: ${name}`);
        }
    }
}


async function ensureContactSheet(directory) {
    const target = path.join(directory, "contact-sheet.jpg");
    try {
        await fs.access(target);
        return;
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }

    const sharp = require("sharp");
    const columns = 3;
    const tileWidth = 442;
    const tileHeight = 332;
    const gap = 16;
    const width = columns * tileWidth + (columns + 1) * gap;
    const height = Math.ceil(catalog.scenes.length / columns) * (tileHeight + gap) + gap;
    const layers = [];
    const labels = [];
    const escapeXml = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

    for (const [i, scene] of catalog.scenes.entries()) {
        const x = gap + (i % columns) * (tileWidth + gap);
        const y = gap + Math.floor(i / columns) * (tileHeight + gap);
        labels.push(`<rect x="${x}" y="${y}" width="${tileWidth}" height="${tileHeight}" rx="8" fill="white"/>`);
        labels.push(`<text x="${x + 12}" y="${y + 27}" font-size="18" font-weight="bold">${escapeXml(scene.label)}</text>`);
        for (const [index, viewport] of Object.keys(catalog.viewports).entries()) {
            const left = x + (index === 0 ? 12 : 277);
            const thumbnailWidth = index === 0 ? 253 : 153;
            const thumbnail = await sharp(path.join(directory, `${scene.id}-${viewport}.png`))
                .resize(thumbnailWidth, 250, { fit: "contain", background: "#eef0f2", withoutEnlargement: true })
                .toBuffer();
            layers.push({ input: thumbnail, left, top: y + 63 });
            labels.push(`<text x="${left}" y="${y + 53}" font-size="14">${escapeXml(viewport)}</text>`);
        }
    }

    const legend = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g fill="#1d1d1d" font-family="sans-serif">${labels.join("")}</g></svg>`);
    const temporary = path.join(directory, `.contact-sheet-${randomUUID()}.jpg`);
    try {
        await sharp({ create: { width, height, channels: 3, background: "#e1e5e9" } })
            .composite([{ input: legend }, ...layers]).jpeg({ quality: 85 }).toFile(temporary);
        await fs.rename(temporary, target);
    } finally {
        await fs.rm(temporary, { force: true });
    }
}

async function refreshReference(root, { readSha = publishedSha, capture = captureScenes, expectedSha } = {}) {
    const sha = await readSha();
    assert(shaPattern.test(sha), "Invalid release SHA");
    if (expectedSha) {
        assert(shaPattern.test(expectedSha), "Invalid deployment event SHA");
        if (sha !== expectedSha) return null;
    }
    const versions = path.join(root, "versions");
    const version = path.join(versions, sha);
    const current = path.join(root, "current");
    await fs.mkdir(versions, { recursive: true });

    let manifest;
    try {
        manifest = JSON.parse(await fs.readFile(path.join(version, "manifest.json"), "utf8"));
        await checkImages(version);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const temporary = await fs.mkdtemp(path.join(root, ".capture-"));
        try {
            await capture(temporary);
            await checkImages(temporary);
            await ensureContactSheet(temporary);
            assert.equal(await readSha(), sha, "Production changed during screenshot capture");
            manifest = { sha, capturedAt: new Date().toISOString() };
            await fs.writeFile(path.join(temporary, "manifest.json"), JSON.stringify(manifest));
            try {
                await fs.rename(temporary, version);
            } catch (error) {
                if (!["EEXIST", "ENOTEMPTY", "EPERM"].includes(error.code)) throw error;
                await checkImages(version);
                manifest = JSON.parse(await fs.readFile(path.join(version, "manifest.json"), "utf8"));
            }
        } finally {
            await fs.rm(temporary, { recursive: true, force: true });
        }
    }

    assert.equal(manifest.sha, sha, "Reference manifest does not match the release");
    await ensureContactSheet(version);
    assert.equal(await readSha(), sha, "Production changed before the gallery update");
    const pointer = path.join(root, `.current-${randomUUID()}`);
    try {
        await fs.writeFile(pointer, sha);
        await fs.rename(pointer, current);
    } finally {
        await fs.rm(pointer, { force: true });
    }
    return manifest;
}

async function watchReleases(root) {
    let completedSha;
    while (true) {
        try {
            const response = await fetch(`${production}/api/visual-release`, {
                headers: { Accept: "text/event-stream" },
                signal: AbortSignal.timeout(70000),
            });
            assert(response.ok && response.body, `Production release stream returned HTTP ${response.status}`);
            let buffer = "";
            for await (const part of response.body.pipeThrough(new TextDecoderStream())) {
                buffer += part;
                let boundary = buffer.indexOf("\n\n");
                while (boundary !== -1) {
                    const event = buffer.slice(0, boundary);
                    buffer = buffer.slice(boundary + 2);
                    const sha = /^data: ([a-f0-9]{40})$/.exec(event)?.[1];
                    if (sha && sha !== completedSha) {
                        const manifest = await refreshReference(root, { expectedSha: sha });
                        if (manifest) {
                            completedSha = sha;
                            console.log(`Visual reference ready for ${sha}`);
                        }
                    }
                    boundary = buffer.indexOf("\n\n");
                }
            }
        } catch (error) {
            console.error(error.message);
            await pause(15000);
        }
        await pause(1500);
    }
}

async function indexCurrentReference(root) {
    const sha = (await fs.readFile(path.join(root, "current"), "utf8")).trim();
    assert(shaPattern.test(sha), "Invalid gallery SHA");
    const version = path.join(root, "versions", sha);
    const manifest = JSON.parse(await fs.readFile(path.join(version, "manifest.json"), "utf8"));
    assert.equal(manifest.sha, sha, "Reference manifest does not match the release");
    await checkImages(version);
    await ensureContactSheet(version);
    return manifest;
}

if (require.main === module) {
    assert(process.env.LOCALAPPDATA, "Run this script from the Windows iMenu QA account");
    const root = path.join(process.env.LOCALAPPDATA, "iMenu-QA", "visual-reference", catalog.format);
    const watching = process.argv.includes("--watch");
    const backfill = process.argv.includes("--contact-sheet");
    (backfill ? indexCurrentReference(root) : watching ? watchReleases(root) : refreshReference(root))
        .then(manifest => { if (manifest) console.log(`Visual reference ready for ${manifest.sha}`); })
        .catch(error => {
            console.error(error.message);
            process.exitCode = 1;
        });
}

module.exports = { refreshReference, openScene, registerCaptureRoutes, captureScenes };
