// Browser regression for the actual /painel/cardapio editor. The same assertions
// run against the local QA session and the isolated production-build E2E fixture.
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");

const categoryId = "40000000-0000-4000-8000-000000000101";
const scenarios = [
    { id: "10000000-0000-4000-8000-000000000101", name: "Ovo frito", stock: 12 },
    { id: "10000000-0000-4000-8000-000000000102", name: "Costela Burger grande com acompanhamento", stock: 0, paused: true },
    { id: "10000000-0000-4000-8000-000000000103", name: "Hambúrguer artesanal especial", stock: 123, scheduled: true },
    { id: "10000000-0000-4000-8000-000000000104", name: "Sanduíche sem controle de estoque", stock: null, paused: true },
];
const widths = [320, 390, 767, 768, 820, 1023, 1024, 1050, 1100, 1280, 1366];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function menuFixtureRows(url) {
    const restaurantId = url.searchParams.get("restaurant_id")?.replace(/^eq\./, "") || null;
    if (url.pathname === "/rest/v1/categories") {
        return [{ id: categoryId, restaurant_id: restaurantId, name: "Cardápio de teste", position: 1, is_paused: false, availability_schedule: null }];
    }
    if (url.pathname === "/rest/v1/items") {
        return scenarios.map((scenario, position) => ({
            id: scenario.id,
            restaurant_id: restaurantId,
            category_id: categoryId,
            position,
            name: scenario.name,
            description: "Pão, carne, alface, tomate, cebola e maionese verde.",
            price_cents: 1899,
            image_path: null,
            is_available: !scenario.paused,
            stock_enabled: scenario.stock !== null,
            stock_quantity: scenario.stock,
            availability_schedule: scenario.scheduled ? [{ days: [1, 3, 5], start: "08:00", end: "20:00" }] : null,
        }));
    }
    return null;
}

const rowSelector = id => `[data-menu-item-id="${id}"] .panel-menu-row`;

async function measure(page, selector, editing) {
    return page.evaluate(({ selector, editing }) => {
        const row = document.querySelector(selector);
        if (!row) throw new Error("Menu item row is missing");
        const rowRect = row.getBoundingClientRect();
        const visible = element => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
        };
        const elements = selector => [...row.querySelectorAll(selector)].filter(visible);
        const box = element => {
            if (!element) return null;
            const rect = element.getBoundingClientRect();
            // Include clipping by overflow containers, not merely the element's nominal dimensions.
            let left = Math.max(rect.left, 0), right = Math.min(rect.right, innerWidth);
            let top = Math.max(rect.top, 0), bottom = Math.min(rect.bottom, innerHeight);
            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
                const style = getComputedStyle(parent), bounds = parent.getBoundingClientRect();
                if (/^(hidden|clip|auto|scroll)$/.test(style.overflowX)) {
                    left = Math.max(left, bounds.left); right = Math.min(right, bounds.right);
                }
                if (/^(hidden|clip|auto|scroll)$/.test(style.overflowY)) {
                    top = Math.max(top, bounds.top); bottom = Math.min(bottom, bounds.bottom);
                }
            }
            const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
            const hit = document.elementFromPoint(x, y);
            return {
                left: rect.left - rowRect.left, right: rect.right - rowRect.left,
                top: rect.top - rowRect.top, bottom: rect.bottom - rowRect.top,
                width: rect.width, height: rect.height, x, y,
                clippedWidth: Math.max(0, right - left), clippedHeight: Math.max(0, bottom - top),
                hit: !!hit && element.contains(hit), hitElement: hit?.tagName || null,
                disabled: !!element.disabled || !!element.readOnly,
            };
        };
        const font = element => {
            if (!element) return null;
            const style = getComputedStyle(element);
            return [style.fontSize, style.fontWeight, style.lineHeight, style.color];
        };
        const compact = innerWidth < 1024;
        const units = elements("span").filter(element => element.textContent === "un.");
        const unit = units[0], stockBox = unit?.parentElement;
        const prices = editing ? elements('input[aria-label="Preço do item"]') : elements("span")
            .filter(element => element.children.length === 0 && /^R\$\s*\d/.test(element.textContent.trim()));
        const price = prices[0];
        const stockInputs = elements('input[type="number"]');
        const priceBox = compact && stockBox ? stockBox.previousElementSibling : editing ? price?.parentElement : price;
        const stock = stockInputs[0];
        const quantity = editing ? stock : compact ? unit?.previousElementSibling?.firstElementChild : unit?.previousElementSibling;
        const name = editing ? elements('input[placeholder="Nome do item"]')[0] : elements('span.truncate.font-medium')[0];
        const buttons = elements("button");
        const cancel = buttons.find(button => button.textContent.trim() === "Cancelar");
        const save = buttons.find(button => button.textContent.trim() === "Salvar");
        const desc = editing ? elements('input[placeholder="Adicionar uma descrição..."]')[0] : null;
        return {
            compact, rowWidth: rowRect.width, rowHeight: rowRect.height,
            priceCount: prices.length, unitCount: units.length, stockCount: stockInputs.length,
            name: box(name), desc: box(desc), price: box(price), priceBox: box(priceBox),
            stock: box(stock), stockBox: box(stockBox), unit: box(unit),
            cancel: box(cancel), save: box(save), unitFont: font(unit), quantityFont: font(quantity),
            nameWrap: name && getComputedStyle(name).whiteSpace,
            badges: elements('[data-ui="badge"]').map(badge => badge.textContent.trim()),
        };
    }, { selector, editing });
}

function assertUsable(box, minimumWidth, label, row) {
    assert.ok(box, `${label} is missing or hidden`);
    assert.ok(box.width >= minimumWidth && box.height >= 12, `${label} collapsed: ${JSON.stringify(box)}`);
    assert.ok(box.clippedWidth >= box.width - 1 && box.clippedHeight >= box.height - 1,
        `${label} is clipped: ${JSON.stringify(box)}`);
    assert.ok(box.left >= -1 && box.right <= row.rowWidth + 1 && box.top >= -1 && box.bottom <= row.rowHeight + 1,
        `${label} extends outside the product row: ${JSON.stringify(box)}`);
    assert.ok(box.hit && !box.disabled, `${label} cannot be clicked (hit ${box.hitElement})`);
}

function assertNoOverlap(boxes, label) {
    for (let first = 0; first < boxes.length; first++) {
        for (let second = first + 1; second < boxes.length; second++) {
            const [nameA, a] = boxes[first], [nameB, b] = boxes[second];
            if (!a || !b) continue;
            const horizontal = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            assert.ok(horizontal <= 1 || vertical <= 1, `${label}: ${nameA} overlaps ${nameB} (${horizontal.toFixed(1)} × ${vertical.toFixed(1)}px)`);
        }
    }
}

function assertStockPosition(layout, label) {
    assert.ok(layout.stockBox && layout.priceBox, `${label}: stock or price is missing`);
    if (layout.compact) {
        assert.ok(layout.stockBox.left >= layout.priceBox.right - 1 &&
            Math.abs(layout.stockBox.top - layout.priceBox.top) <= 8, `${label}: stock must appear beside the price in the compact row`);
    } else {
        assert.ok(layout.stockBox.right <= layout.priceBox.left + 1, `${label}: stock must precede the desktop price`);
    }
}

async function settleRow(page, selector) {
    await page.evaluate(selector => document.querySelector(selector)?.scrollIntoView({ block: "center", behavior: "instant" }), selector);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await pause(80);
}

async function checkScenario(page, scenario, width, sidebar) {
    const selector = rowSelector(scenario.id), label = `${width}px (${sidebar} sidebar), ${scenario.name}`;
    const viewSelector = `${selector}:not(.panel-menu-editor)`, editorSelector = `${selector}.panel-menu-editor`;
    await page.waitForSelector(viewSelector);
    await settleRow(page, viewSelector);
    const view = await measure(page, viewSelector, false);
    assert.equal(view.priceCount, 1, `${label}: expected one visible price`);
    assert.equal(view.nameWrap, "nowrap", `${label}: product name must stay on one line`);
    assert.deepEqual(view.badges, scenario.stock === 0 ? ["Sem estoque"] : scenario.paused ? ["Pausado"] : [], `${label}: incorrect badges`);
    assert.equal(view.unitCount, scenario.stock === null ? 0 : 1, `${label}: incorrect visible stock count`);
    if (scenario.stock !== null) assertStockPosition(view, label);

    await page.locator(`${viewSelector} button[title="Editar item"]`).click();
    await page.waitForSelector(editorSelector);
    await settleRow(page, editorSelector);
    const editor = await measure(page, editorSelector, true);
    assert.equal(editor.priceCount, 1, `${label}: expected one visible price input`);
    for (const [value, min, name] of [[editor.name, 24, "name"], [editor.desc, 24, "description"],
        [editor.price, 12, "price"], [editor.cancel, 36, "cancel"], [editor.save, 36, "save"]]) {
        assertUsable(value, min, `${label}: ${name}`, editor);
    }
    assert.equal(editor.stockCount, scenario.stock === null ? 0 : 1, `${label}: incorrect visible stock input count`);
    assert.equal(editor.unitCount, scenario.stock === null ? 0 : 1, `${label}: incorrect visible stock unit count`);
    if (scenario.stock !== null) {
        assertUsable(editor.stock, 5, `${label}: stock`, editor);
        assertStockPosition(editor, label);
        assert.deepEqual(editor.unitFont, view.unitFont, `${label}: stock unit font changed`);
        assert.deepEqual(editor.quantityFont, view.quantityFont, `${label}: stock number font changed`);
        assert.ok(Math.abs(view.unit.left - editor.unit.left) <= 1, `${label}: stock moved horizontally during editing`);
    }
    assertNoOverlap([["name", editor.name], ["description", editor.desc], ["price", editor.priceBox],
        ["stock", editor.stockBox], ["cancel", editor.cancel], ["save", editor.save]], label);

    await page.mouse.click(editor.cancel.x, editor.cancel.y);
    await page.waitForSelector(viewSelector);
}

async function verifyMenuEditorLayout(page, setViewport) {
    await setViewport(1024);
    await page.waitForSelector(rowSelector(scenarios[0].id));
    await pause(350);
    const sidebar = await page.evaluate(() => document.querySelector(".panel-sidebar")?.getAttribute("data-expanded"));
    try {
        if (sidebar === "false") {
            await page.locator('button[aria-label="Expandir menu lateral"]').click();
            await pause(350);
        }
        assert.equal(await page.evaluate(() => document.querySelector(".panel-sidebar")?.getAttribute("data-expanded")), "true", "The narrow desktop test needs the expanded sidebar");
        for (const width of widths) {
            await setViewport(width);
            await pause(350);
            for (const scenario of scenarios) await checkScenario(page, scenario, width, "expanded");
        }
        await setViewport(1024);
        await pause(350);
        await page.locator('button[aria-label="Recolher menu lateral"]').click();
        await pause(350);
        assert.equal(await page.evaluate(() => document.querySelector(".panel-sidebar")?.getAttribute("data-expanded")), "false");
        for (const scenario of scenarios) await checkScenario(page, scenario, 1024, "collapsed");
        console.log(`PASS menu editor: ${widths.length + 1} viewport/sidebar combinations, ${scenarios.length} product states, no overlapping or hidden inputs`);
    } finally {
        // Restore the QA browser's sidebar preference even when the regression fails.
        await setViewport(1024);
        await pause(350);
        const expanded = await page.evaluate(() => document.querySelector(".panel-sidebar")?.getAttribute("data-expanded"));
        if (sidebar === "true" && expanded === "false") await page.locator('button[aria-label="Expandir menu lateral"]').click();
        if (sidebar === "false" && expanded === "true") await page.locator('button[aria-label="Recolher menu lateral"]').click();
    }
}

async function mockLocalMenu(page) {
    for (const table of ["categories", "items"]) {
        await page.route(`**/rest/v1/${table}?**`, async route => {
            if (route.request().method() !== "GET") return route.abort();
            const rows = menuFixtureRows(new URL(route.request().url()));
            await route.fulfill({ status: 200, json: rows, headers: { "access-control-allow-origin": "*" } });
        });
    }
}

async function runLocal() {
    const sessionPath = process.env.IMENU_QA_SESSION || path.join(os.homedir(), "AI-Apps", "iMenu-QA", "session.cjs");
    const { withQA } = require(sessionPath);
    await withQA(async ({ page, base }) => {
        await mockLocalMenu(page);
        await page.goto(base + "/painel/cardapio", { waitUntil: "domcontentloaded" });
        await verifyMenuEditorLayout(page, width => page.setViewportSize({ width, height: 900 }));
    });
}

module.exports = { menuFixtureRows, verifyMenuEditorLayout, mockLocalMenu, scenarios };
if (require.main === module) runLocal().catch(error => {
    console.error("Menu editor layout regression:", error.message);
    process.exitCode = 1;
});
