#!/usr/bin/env node
// Browser E2E against the real production build, with isolated fixtures.
// No real Supabase data, orders, payments, or customer notifications.
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { Client } = require("pg");
const puppeteer = require("puppeteer");
const fs = require("node:fs");
const path = require("node:path");
const { menuFixtureRows, verifyMenuEditorLayout } = require("./menu-editor-layout.cjs");
const screenshotDir = process.env.E2E_SCREENSHOT_DIR;
if(screenshotDir)fs.mkdirSync(screenshotDir,{recursive:true});
async function screenshot(page,name) {
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=="running" || a.effect?.getComputedTiming().iterations===Infinity),{timeout:5000});
    if(screenshotDir) {fs.mkdirSync(screenshotDir,{recursive:true});await page.screenshot({path:path.join(screenshotDir,name+".png"),fullPage:false});}}

const BASE = "http://127.0.0.1:39202";
const SUPABASE_PORT = 39201;
const restaurantId = "30000000-0000-4000-8000-000000000001";
const categoryId = "40000000-0000-4000-8000-000000000001";
const itemId = "10000000-0000-4000-8000-000000000001";
const orderId = "50000000-0000-4000-8000-000000000001";
const daily = Object.fromEntries(Array.from({ length: 7 }, (_, i) =>
    [String(i), [{ open: "00:00", close: "23:59" }]]));
const data = {
    restaurants: [{
        id: restaurantId, url_slug: "e2e-restaurant", name: "Restaurante E2E",
        description: "Isolated test fixture", is_closed: null, first_time: false,
        logo_url: null, banner_url: null, rating: 5, min_order_cents: 0,
        availability_json: daily, delivery_fee_json: [], delivery_fee_mode: "radius",
        delivery_neighborhood_fee_json: [], latitude: 0, longitude: 0,
        allowed_payment_methods: ["pix", "dinheiro", "trazer-maquininha"],
        address: {}, store_whatsapp: null, pickup_enabled: true,
        delivery_disabled: true, force_whatsapp_order_confirmation: false,
        preorder_only: false, preorder_availability_json: null, preorder_min_days: 0,
        allow_future_order_scheduling: false, automatic_promotions: [],
        pizza_settings: null, vitrine_enabled: false
    }],
    categories: [{ id: categoryId, name: "Lanches", position: 0, availability_schedule: null }],
    items: [{
        id: itemId, name: "Hambúrguer E2E", description: "Produto de teste",
        price_cents: 2500, image_path: null, is_available: true,
        position: 0, category_id: categoryId,
        category: { id: categoryId, name: "Lanches", position: 0 }
    }],
    loyalty_programs: [{ active: false }],
    tracking_integrations: [],
    promotions: [],
    orders: [],
    restaurant_tables: [],
    item_subcategories: [],
    subitems: []
};

function server() {
    return http.createServer((req, res) => {
        const url = new URL(req.url, "http://127.0.0.1");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] || "apikey, authorization, content-type, x-client-info, prefer");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD");
        if (req.method === "OPTIONS") return res.writeHead(204).end();
        if (url.pathname === "/auth/v1/signup" && req.method === "POST") {
            res.setHeader("Content-Type", "application/json");
            return res.end(JSON.stringify({
                user: {
                    id: "60000000-0000-4000-8000-000000000001",
                    aud: "authenticated", role: "authenticated",
                    email: "e2e@example.invalid",
                    created_at: "2026-01-01T00:00:00Z"
                },
                session: null
            }));
        }
        if (url.pathname === "/auth/v1/settings") {
            res.setHeader("Content-Type", "application/json");
            return res.end(JSON.stringify({ external: {}, disable_signup: false }));
        }
        if (!url.pathname.startsWith("/rest/v1/")) return res.writeHead(404).end();
        const table = url.pathname.split("/").at(-1);
        if (!Object.hasOwn(data, table)) return res.writeHead(404).end();
        let rows = data[table];
        if (url.searchParams.get("url_slug") && url.searchParams.get("url_slug") !== "eq.e2e-restaurant") rows = [];
        const single = String(req.headers.accept || "").includes("application/vnd.pgrst.object+json");
        const result = single ? (rows[0] || null) : rows;
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify(result));
    });
}

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function ready(url, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
            if (response.ok) return;
        } catch {}
        await pause(350);
    }
    throw new Error("Timed out starting browser fixture: " + url);
}

async function click(page, text) {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        let target;
        try {
            // Keep the element found by the wait: querying again can race with React renders.
            // aria-disabled is how the item modal signals that it is still loading.
            target = await page.waitForFunction(value =>
                [...document.querySelectorAll("button")].find(button =>
                    !button.disabled && button.getAttribute("aria-disabled") !== "true" &&
                    button.offsetWidth > 0 && button.textContent.trim().includes(value)
                ) || false, { timeout: Math.max(1, deadline - Date.now()) }, text);
        } catch (error) {
            const candidates = await page.evaluate(value =>
                [...document.querySelectorAll("button")]
                    .filter(button => button.textContent.trim().includes(value))
                    .map(button => ({
                        text: button.textContent.trim().slice(0, 80),
                        disabled: button.disabled,
                        ariaDisabled: button.getAttribute("aria-disabled"),
                        visible: button.offsetWidth > 0
                    })), text);
            throw new Error(`Button "${text}" unavailable; matches: ${JSON.stringify(candidates)}`, { cause: error });
        }

        try {
            const element = target.asElement();
            if (!element) throw new Error("Expected button element: " + text);
            await element.evaluate(button=>button.scrollIntoView({block:"center",behavior:"instant"}));
            await element.click();
            return;
        } catch (error) {
            // The component may rerender between finding the button and clicking it.
            // Retry only when Puppeteer reports that the element has detached or moved.
            if (!/detached|not visible|not clickable|outside of the viewport/i.test(String(error))) throw error;
            await pause(100);
        } finally {
            await target.dispose();
        }
    }
    throw new Error("Button not clickable before timeout: " + text);
}

async function signup(browser) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    let emailChecked = false;
    await page.setRequestInterception(true);
    page.on("request", request => {
        const url = new URL(request.url());
        if (url.origin === BASE && url.pathname === "/api/auth/email-exists") {
            emailChecked = true;
            return request.respond({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ exists: false })
            });
        }
        return request.continue();
    });
    try {
        const response = await page.goto(BASE + "/restaurante/registrar", { waitUntil: "networkidle2" });
        assert.equal(response.status(), 200);
        await click(page, "Criar Conta Grátis");
        await page.waitForFunction(() => document.body.textContent.includes("Falta preencher:"));
        await page.type('input[autocomplete="email"]', "e2e@example.invalid");
        await page.type('input[autocomplete="tel"]', "11999990000");
        await page.type('input[autocomplete="new-password"]', "FixtureOnly123");
        await page.click('input[type="checkbox"]');
        await click(page, "Criar Conta Grátis");
        await page.waitForFunction(() => location.pathname === "/restaurante/criar/info/otp", { timeout: 15000 });
        assert.ok(emailChecked, "Signup must verify the email before requesting Supabase Auth");
        console.log("PASS signup validation → email verification → mocked auth signup → OTP");
    } finally {
        await context.close();
    }
}

// Exercise the real route with the same public Host / HTTPS forwarding as Caddy.
async function checkoutOrigin() {
    for (const endpoint of ["session", "customer"]) {
        for (const [origin, expected] of [["https://www.imenuapp.com.br", 400], ["https://foreign.example", 403]]) {
            const status = await new Promise((resolve, reject) => {
                const request = http.request(BASE + "/api/checkout/" + endpoint, {
                    method: "POST", headers: {
                        Host: "www.imenuapp.com.br", "X-Forwarded-Proto": "https",
                        Origin: origin, "Content-Type": "application/json", "Content-Length": 2
                    }, timeout: 5000
                }, response => { response.resume(); response.on("end", () => resolve(response.statusCode)); });
                request.on("error", reject);
                request.on("timeout", () => request.destroy(new Error("Checkout origin probe timed out")));
                request.end("{}"); // Invalid body intentionally avoids all database writes.
            });
            assert.equal(status, expected, endpoint + " origin validation for " + origin);
        }
    }
    console.log("PASS checkout API origin validation behind proxy");
}

async function flow(browser, method, pickupMode = "only", width = 800) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    let orderPayload;
    await page.setRequestInterception(true);
    page.on("request", request => {
        const url = new URL(request.url());
        if (url.origin === BASE && url.pathname === "/api/orders" && request.method() === "POST") {
            orderPayload = JSON.parse(request.postData());
            return request.respond({
                status: 200, contentType: "application/json",
                body: JSON.stringify({
                    id: orderId, payment_type: "online",
                    init_point: BASE + "/restaurante/login"
                })
            });
        }
        if (url.origin === BASE && /^\/api\/items\/[^/]+\/subcategories$/.test(url.pathname)) {
            return request.respond({ status: 200, contentType: "application/json", body: "[]" });
        }
        if (url.origin === BASE && url.pathname === "/api/checkout/delivery-config") {
            return request.respond({
                status: 200, contentType: "application/json",
                body: JSON.stringify({ mode: "radius", rules: [] })
            });
        }
        if (url.origin === BASE && url.pathname === "/api/checkout/customer") {
            return request.respond({status:200,contentType:"application/json",body:JSON.stringify({needsVerification:true})});
        }
        if (url.origin === BASE && url.pathname === "/api/checkout/session") {
            return request.respond({status:200,contentType:"application/json",body:'{"ok":true}'});
        }
        if (url.origin === BASE && url.pathname === "/api/meta") {
            return request.respond({ status: 200, contentType: "application/json", body: "{}" });
        }
        return request.continue();
    });
    try {
        const response = await page.goto(BASE + "/e2e-restaurant", { waitUntil: "networkidle2" });
        assert.equal(response.status(), 200, "Menu route must load");
        await page.waitForFunction(() => document.body.textContent.includes("Hambúrguer E2E"));
        await click(page, "Hambúrguer E2E");
        await click(page, "Adicionar");
        // The item modal closes after an animation. Wait for its overlay to leave
        // before clicking the cart button beneath it, or the click hits the backdrop.
        await page.waitForFunction(() =>
            !document.querySelector('[role="dialog"], [data-ui="sheet"]'),
            { timeout: 15000 });
        await click(page, "Ver Sacola");
        await click(page, "Continuar");
        await page.waitForSelector('input[autocomplete="name"]');
        if (width !== 800) {
            await page.setViewport({ width, height: 844 });
            // The mobile sheet replaces the desktop form after the resize event.
            if (width < 768) {
                await page.waitForSelector('[data-ui="sheet"] input[autocomplete="name"]', { visible: true });
            }
        }
        if (pickupMode !== "only") {
            const fulfillment = await page.evaluate(() => {
                const pickup = document.querySelector('[data-ui="checkout-pickup"]')
                    ?.querySelector("input");
                const cep = document.querySelector('input[autocomplete="postal-code"]');
                const street = document.querySelector('input[autocomplete="address-line1"]');
                const neighborhood = document.querySelector('input[autocomplete="address-level3"]');
                return {
                    pickupSelected: pickup?.checked,
                    pickupLocked: pickup?.disabled,
                    addressLocked: [cep, street, neighborhood].every(input => input?.matches(":disabled")),
                    addressFaded: Number(getComputedStyle(cep.closest("fieldset")).opacity) < 1,
                    warning: Array.from(document.querySelectorAll('[role="alert"]'))
                        .some(element => element.textContent.includes("o endereço da loja não foi configurado")),
                };
            });
            const forced = pickupMode === "automatic";
            assert.deepEqual(fulfillment, {
                pickupSelected: forced, pickupLocked: false, addressLocked: forced,
                addressFaded: forced, warning: forced,
            });
            if (!forced) await page.evaluate(() => document.querySelector('[data-ui="checkout-pickup"] label').click());
        }
        const phoneFirst = await page.evaluate(() => Boolean(document.querySelector('input[autocomplete="tel"]').compareDocumentPosition(document.querySelector('input[autocomplete="name"]')) & Node.DOCUMENT_POSITION_FOLLOWING));
        assert.ok(phoneFirst,"Phone must come before name in checkout");
        await page.type('input[autocomplete="name"]', "Cliente E2E");
        const sessionResponse = method === "dinheiro" && pickupMode === "only" && width === 800
            ? page.waitForResponse(response => response.url() === BASE + "/api/checkout/session" && response.request().method() === "POST", { timeout: 10000 })
            : null;
        await page.type('input[autocomplete="tel"]', "11999990000");
        if (sessionResponse) {
            const response = await sessionResponse;
            assert.equal(response.status(), 200);
            const saved = JSON.parse(response.request().postData());
            assert.equal(saved.restaurantId, restaurantId);
            assert.equal(saved.phone.replace(/\D/g, ""), "11999990000");
            assert.deepEqual(saved.items, [{ base_item_id: itemId, qty: 1, unit_price_cents: 2500 }]);
        }
        if (pickupMode === "automatic") {
            const togglePickup = () => page.evaluate(() => document.querySelector('[data-ui="checkout-pickup"] label').click());
            await togglePickup();
            await page.waitForFunction(() => {
                const pickup = document.querySelector('[data-ui="checkout-pickup"]')?.querySelector("input");
                const next = Array.from(document.querySelectorAll("button"))
                    .find(button => button.offsetWidth > 0 && button.innerText.trim() === "Continuar");
                return pickup && !pickup.checked && !pickup.disabled && next?.disabled &&
                    document.querySelector('input[autocomplete="postal-code"]')?.matches(":disabled");
            });
            assert.equal(orderPayload, undefined, "Unavailable delivery must not submit an order");
            await togglePickup();
            await page.waitForFunction(() => {
                const pickup = document.querySelector('[data-ui="checkout-pickup"]')?.querySelector("input");
                const next = Array.from(document.querySelectorAll("button"))
                    .find(button => button.offsetWidth > 0 && button.innerText.trim() === "Continuar");
                return pickup?.checked && next && !next.disabled;
            });
        }
        await screenshot(page,"checkout-"+method);
        assert.ok(await page.evaluate(()=>{const input=document.querySelector('input[autocomplete="tel"]').getBoundingClientRect();return input.left>=0 && input.right<=innerWidth;}),"Phone input must stay fully visible after checkout reordering");
        await click(page, "Continuar");
        await page.waitForFunction(() => document.body.textContent.includes("Pagamento"));
        await screenshot(page,"checkout-payment-"+method);
        const paymentLabel = {
            pix: "Pix",
            dinheiro: "Dinheiro",
            "credito-entrega": "Crédito (Na retirada)",
            "debito-entrega": "Débito (Na retirada)",
        }[method];
        await click(page, paymentLabel);
        await click(page, "Confirmar");
        await page.waitForFunction(() => location.pathname === "/restaurante/login", { timeout: 15000 });
        assert.ok(orderPayload, "Checkout must submit to the real order API boundary");
        assert.equal(orderPayload.restaurantId, restaurantId);
        assert.equal(orderPayload.is_delivery, "retirada");
        assert.equal(orderPayload.paymentMethod, method);
        assert.equal(orderPayload.customer_name, "Cliente E2E");
        assert.equal(orderPayload.customer_phone.replace(/\D/g, ""), "11999990000");
        assert.equal(orderPayload.subtotal_cents, 2500);
        assert.equal(orderPayload.delivery_fee_cents, 0);
        assert.equal(orderPayload.customer_address, null);
        assert.equal(orderPayload.items.length, 1);
        assert.equal(orderPayload.items[0].base_item_id, itemId);
        console.log("PASS menu → cart → " + pickupMode + " pickup checkout → " + method + " at " + width + "px (order/payment API simulated)");
    } finally {
        await context.close();
    }
}

async function cachedPanelSession(browser) {
    const loginPath = "/restaurante/login";
    const authStorageKey = process.env.NEXT_PUBLIC_SUPABASE_AUTH_STORAGE_KEY || "sb-127-auth-token";
    const expiry = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: "60000000-0000-4000-8000-000000000001", aud: "authenticated",
        role: "authenticated", email: "e2e@example.invalid", email_confirmed_at: "2026-01-01T00:00:00Z" };
    const token = ["eyJhbGciOiJIUzI1NiJ9", Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: expiry }))
        .toString("base64url"), "testsignature"].join(".");
    const session = { access_token: token, refresh_token: "fixture", token_type: "bearer", expires_at: expiry, user };

    for (const revoked of [true, false]) {
        const context = await browser.createBrowserContext();
        try {
            const page = await context.newPage();
            let verificationRequests = 0;
            let logoutRequests = 0;
            await page.evaluateOnNewDocument(({ authStorageKey, session, restaurantId }) => {
                if (sessionStorage.getItem("e2e-auth-seeded")) return;
                sessionStorage.setItem("e2e-auth-seeded", "1");
                localStorage.setItem(authStorageKey, JSON.stringify(session));
                localStorage.setItem(authStorageKey + "-code-verifier", "fixture");
                localStorage.setItem(authStorageKey + "-user", JSON.stringify({ user: session.user }));
                localStorage.setItem("imenu:landing-panel-auto-redirect", "true");
                localStorage.setItem("restaurant-creation-storage", JSON.stringify({
                    state: { restaurantId, email: session.user.email, productSelectionCompleted: true },
                    version: 0,
                }));
                sessionStorage.setItem("imenu-creation-complete:" + session.user.id, "true");
            }, { authStorageKey, session, restaurantId });
            await page.setRequestInterception(true);
            page.on("request", request => {
                const url = new URL(request.url());
                const respond = (status, body) => request.respond({ status, contentType: "application/json",
                    headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });
                // The settings page reads this status with the authenticated fetch helper.
                // An unmocked 401 would refresh and invalidate the synthetic session before logout.
                if (url.origin === BASE && url.pathname === "/api/whatsapp/connection" &&
                    url.searchParams.get("statusOnly") === "1" && request.method() === "GET") {
                    return respond(200, { connected: false });
                }
                if (url.port === String(SUPABASE_PORT) && request.method() !== "OPTIONS") {
                    if (url.pathname === "/auth/v1/user") {
                        verificationRequests++;
                        return revoked ? respond(403, { code: "session_not_found", msg: "Session not found" }) : respond(200, user);
                    }
                    if (url.pathname === "/auth/v1/logout") {
                        logoutRequests++;
                        return respond(503, { msg: "Unavailable" });
                    }
                }
                return request.continue();
            });

            await page.goto(BASE + loginPath, { waitUntil: "networkidle2" });
            if (revoked) {
                assert.ok(verificationRequests > 0, "A cached session must be verified with Supabase");
                assert.equal(new URL(page.url()).pathname, loginPath);
                assert.ok(await page.$('input[autocomplete="current-password"]'), "The sign-in form must remain accessible");
                console.log("PASS revoked cached session stays at sign-in");
                continue;
            }

            await page.waitForFunction(() => location.pathname === "/painel");
            assert.ok(verificationRequests > 0, "A valid cached session must be verified before redirect");
            await page.goto(BASE + "/painel/configuracoes", { waitUntil: "networkidle2" });
            assert.ok(await page.evaluate(key => localStorage.getItem(key) !== null, authStorageKey),
                "The valid fixture session must still exist before logout");
            await Promise.all([
                page.waitForNavigation({ waitUntil: "domcontentloaded" }),
                click(page, "Sair da conta"),
            ]);
            assert.equal(new URL(page.url()).pathname, loginPath);
            assert.ok(logoutRequests > 0, "Logout must attempt to revoke the session");
            const cachedKeys = await page.evaluate(key =>
                [key, key + "-code-verifier", key + "-user", "imenu:landing-panel-auto-redirect"]
                    .filter(entry => localStorage.getItem(entry) !== null), authStorageKey);
            assert.deepEqual(cachedKeys, [], "Logout must clear the configured auth cache after a server error");
            await page.reload({ waitUntil: "networkidle2" });
            assert.equal(new URL(page.url()).pathname, loginPath);
            console.log("PASS valid session auto-login and local logout after a server error");
        } finally {
            await context.close();
        }
    }
}

async function ownerPanelPage(browser) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    const user = { id: "60000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "e2e@example.invalid" };
    const token = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url") + "." +
        Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url") + ".testsignature";
    await page.evaluateOnNewDocument(({ user, token, restaurantId, authStorageKey }) => {
        localStorage.setItem(authStorageKey, JSON.stringify({
            access_token: token, refresh_token: "fixture", token_type: "bearer",
            expires_at: Math.floor(Date.now() / 1000) + 3600, user
        }));
        localStorage.setItem("restaurant-creation-storage", JSON.stringify({
            state: { restaurantId, email: user.email, productSelectionCompleted: true, restaurantSlug: "e2e-restaurant" },
            version: 0
        }));
        sessionStorage.setItem("imenu-creation-complete:" + user.id, "true");
        localStorage.setItem("imenu:application-promo-dismissed-at:v1", String(Date.now()));
    }, { user, token, restaurantId, authStorageKey: process.env.NEXT_PUBLIC_SUPABASE_AUTH_STORAGE_KEY || "sb-127-auth-token" });
    return { context, page, token };
}

async function panelOrders(browser) {
    const { context, page, token } = await ownerPanelPage(browser);
    const submitted = [];
    await page.setRequestInterception(true);
    page.on("request", request => {
        const url = new URL(request.url());
        if (url.origin === BASE && url.pathname === "/api/orders" && request.method() === "POST") {
            submitted.push({ payload: JSON.parse(request.postData()), auth: request.headers().authorization });
            return request.respond({ status: 200, contentType: "application/json", body: JSON.stringify({ id: orderId }) });
        }
        if (url.origin === BASE && /^\/api\/items\/[^/]+\/subcategories$/.test(url.pathname)) {
            return request.respond({ status: 200, contentType: "application/json", body: "[]" });
        }
        return request.continue();
    });
    try {
        const response = await page.goto(BASE + "/painel", { waitUntil: "networkidle2" });
        assert.equal(response.status(), 200, "The owner panel must load");
        for (const method of ["dinheiro", "pix-entrega", "credito-entrega", "debito-entrega"]) {
            const previousSubmissions = submitted.length;
            await click(page, "Adicionar Pedido");
            await page.waitForSelector(".panel-create-order");
            // Locator re-resolves the button if React replaces it while loading.
            await page.locator('button[aria-label="Adicionar uma unidade de Hambúrguer E2E"]').click();
            // The fixture has no complements: adding it must bypass the configurator.
            await page.waitForFunction(() => {
                const panel = document.querySelector('[role="dialog"] .panel-create-order');
                const create = [...(panel?.querySelectorAll("button") || [])]
                    .find(button => button.textContent.trim() === "Criar pedido");
                return Boolean(panel && create && !create.disabled);
            }, { timeout: 15000 });
            await page.type('input[placeholder^="Nome do cliente"]', "Cliente painel E2E");
            await page.select('select:has(option[value="pix-entrega"])', method);
            await page.waitForFunction(value =>
                document.querySelector('select:has(option[value="pix-entrega"])')?.value === value, {}, method);
            await screenshot(page, "panel-add-order-" + method);
            await click(page, "Criar pedido");
            // This dialog stays mounted when closed; wait until it is hidden and the fade completes.
            await page.waitForFunction(() => {
                const panel = document.querySelector(".panel-create-order");
                if (!panel) return true;
                const dialog = panel.closest('[role="dialog"]');
                return Boolean(panel.closest('[aria-hidden="true"]') &&
                    dialog && getComputedStyle(dialog).opacity === "0");
            }, { timeout: 15000 });
            assert.equal(submitted.length, previousSubmissions + 1, "One order request per form submission");
            const { payload, auth } = submitted.at(-1);
            assert.equal(auth, "Bearer " + token, "Panel requests must include the owner session");
            assert.equal(payload.restaurantId, restaurantId);
            assert.equal(payload.panel_order, true);
            assert.equal(payload.is_delivery, "balcao");
            assert.equal(payload.paymentMethod, method, "The counter order must use the selected payment method");
            assert.equal(payload.customer_name, "Cliente painel E2E");
            assert.equal(payload.delivery_fee_cents, 0);
            assert.equal(payload.expected_promotion.total_cents, 2500);
            assert.equal(payload.items.length, 1);
            assert.equal(payload.items[0].base_item_id, itemId);
            assert.equal(payload.items[0].total_cents, 2500);
            console.log("PASS painel → Adicionar Pedido → item → Balcão → " + method + " (order API simulated)");
        }
    } catch (error) {
        console.error("PANEL_ORDER_FIXTURE", page.url(), await page.evaluate(() => ({
            text: document.body.innerText.slice(-1800),
            buttons: [...document.querySelectorAll('[role="dialog"] button')].map(button => ({
                text: button.textContent.trim().slice(0, 70), disabled: button.disabled
            }))
        })), "requests:", submitted.length);
        if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, "panel-order-failure.png") });
        throw error;
    } finally {
        await context.close();
    }
}

async function menuEditorLayout(browser) {
    const { context, page } = await ownerPanelPage(browser);
    await page.setRequestInterception(true);
    page.on("request", request => {
        const url = new URL(request.url());
        const rows = url.port === String(SUPABASE_PORT) ? menuFixtureRows(url) : null;
        if (rows && request.method() !== "OPTIONS") {
            if (request.method() !== "GET") return request.abort();
            return request.respond({ status: 200, contentType: "application/json",
                headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(rows) });
        }
        return request.continue();
    });
    try {
        await page.goto(BASE + "/painel/cardapio", { waitUntil: "networkidle2" });
        await verifyMenuEditorLayout(page, width => page.setViewport({ width, height: 900 }));
    } finally {
        await context.close();
    }
}

async function crmPanels(browser) {
    const context=await browser.createBrowserContext(),page=await context.newPage();
    await page.setViewport({width:1280,height:900});
    page.on("pageerror",error=>console.error("BROWSER_ERROR",error.message));
    const user={id:"60000000-0000-4000-8000-000000000001",aud:"authenticated",role:"authenticated",email:"e2e@example.invalid"};
    const token=Buffer.from(JSON.stringify({alg:"HS256",typ:"JWT"})).toString("base64url")+"."+Buffer.from(JSON.stringify({sub:user.id,aud:"authenticated",exp:Math.floor(Date.now()/1000)+3600})).toString("base64url")+".testsignature";
    await page.evaluateOnNewDocument(({user,token,restaurantId,authStorageKey})=>{
        localStorage.setItem(authStorageKey,JSON.stringify({access_token:token,refresh_token:"fixture",token_type:"bearer",expires_at:Math.floor(Date.now()/1000)+3600,user}));
        localStorage.setItem("restaurant-creation-storage",JSON.stringify({state:{restaurantId,email:user.email,productSelectionCompleted:true,restaurantSlug:"e2e-restaurant"},version:0}));
        sessionStorage.setItem("imenu-creation-complete:"+user.id,"true");
        localStorage.setItem("imenu:application-promo-dismissed-at:v1",String(Date.now()));
    },{user,token,restaurantId,authStorageKey:process.env.NEXT_PUBLIC_SUPABASE_AUTH_STORAGE_KEY||"sb-127-auth-token"});
    const customer={habits:[],favorite_product:null,phone:"5511999990000",name:"Cliente CRM",address:{rua:"Rua de teste",numero:"123",bairro:"Centro"},opted_out_at:null,order_count:3,spending_cents:15000,average_ticket_cents:5000,last_purchase:new Date().toISOString(),segment:"Frequente"};
    let saved=null,saveCount=0;
    let plusResponse={},plusRequests=0,analysisRequests=0,usageRequests=0;
    const paidPeriodEnd=new Date(Date.now()+30*24*60*60*1000).toISOString();
    const settings={dailyTotalLimit:15,...Object.fromEntries(["cart","reactivation","habit","loyalty"].map(kind=>[kind,{enabled:false,message:"Oi, {{nome}}! Vamos pedir na {{restaurante}}?",days:kind==="loyalty"?3:kind==="reactivation"?30:1,cooldownDays:kind==="loyalty"?1:kind==="reactivation"?120:7,offer:""}]))};
    await page.setRequestInterception(true);
    page.on("request",request=>{
        const url=new URL(request.url());
        if(url.origin===BASE && url.pathname==="/api/customers") return request.respond({status:200,contentType:"application/json",body:JSON.stringify(url.searchParams.has("phone") ? {customer,habits:[],orderTotal:1,orders:[{id:orderId,display_id:42,status:"done",total_cents:5000,created_at:customer.last_purchase}],favorites:[{item_id:itemId,name:"Hambúrguer favorito",quantity:3}]} : {customers:[customer],total:1})});
        if(url.origin===BASE && url.pathname==="/api/automations") {
            if(url.searchParams.get("history")==="1") return request.respond({status:200,contentType:"application/json",body:JSON.stringify({history:[],total:0})});
            if(request.method()==="PUT") {saved=JSON.parse(request.postData());saveCount++;}
            return request.respond({status:200,contentType:"application/json",body:JSON.stringify(request.method()==="PUT" ? {settings:saved} : {settings,plus:true,offers:[{value:"coupon:10000000-0000-4000-8000-000000000001",label:"Cupom: VOLTE10"}],connected:true})});
        }
        if(url.origin===BASE && url.pathname==="/api/addons/billing") return request.respond({status:200,contentType:"application/json",body:JSON.stringify({addons:plusResponse.active===true?[{addon:{product_key:"ia_plus"},active:true}]:[]})});
        if(url.origin===BASE && url.pathname===`/api/restaurants/${restaurantId}/menu-order`) {
            const active=plusResponse.active===true;
            return request.respond({status:active?200:403,contentType:"application/json",body:JSON.stringify(active
                ? {enabled:false,pinned:[],categories:data.categories.map(({id,name})=>({id,name})),lift:null,demo:false,configured:false}
                : {error:"A otimização automática do cardápio com IA é exclusiva do iMenu Plus.",code:"PLUS_REQUIRED"})});
        }
        if(url.origin===BASE && url.pathname==="/api/ia-vendas") {
            if(url.searchParams.get("plus_only")==="1") {
                plusRequests++;
                return request.respond({status:200,contentType:"application/json",body:JSON.stringify(plusResponse)});
            }
            if(url.searchParams.get("analysis_only")==="1") {
                analysisRequests++;
                return request.respond({status:200,contentType:"application/json",body:JSON.stringify({latest_analysis_finished_at:null})});
            }
            usageRequests++;
            return request.respond({status:200,contentType:"application/json",body:"{}"});
        }
        if(url.origin===BASE && url.pathname.startsWith("/api/")) return request.respond({status:200,contentType:"application/json",body:JSON.stringify({connection:null,notices:[],items:[]})});
        return request.continue();
    });
    try {
        await page.goto(BASE+"/painel/clientes",{waitUntil:"networkidle2"});
        await page.waitForFunction(()=>document.body.textContent.includes("Cliente CRM"));
        assert.ok(plusRequests>0,"Customer list must render even when the entitlement response omits access");
        assert.ok(analysisRequests>0,"Panel must check the latest completed analysis");
        assert.equal(usageRequests,0,"Customer list must not request AI quotas");
        assert.equal(await page.$('[aria-label="iMenu Plus ativo"]'),null);
        assert.ok((await page.content()).includes("Frequente"));
        await screenshot(page,"clientes-desktop");
        await page.locator('input[placeholder="Nome ou celular"]').fill("Cliente");
        await page.waitForFunction(()=>document.body.textContent.includes("Cliente CRM"));
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('tbody tr')).some(row=>row.textContent.includes('Cliente CRM')));
        await page.locator('tbody tr').click();
        await page.waitForFunction(()=>document.body.textContent.includes("Hambúrguer favorito"));
        await screenshot(page,"cliente-historico");
        plusResponse={active:true,periodEndsAt:paidPeriodEnd};
        await page.goto(BASE+"/painel/marketing",{waitUntil:"networkidle2"});
        const cartEditor='[role="textbox"][aria-label="Mensagem: Recuperação de carrinho"]';
        await page.locator('button[aria-label="Expandir Recuperação de carrinho"]').click();
        await page.waitForFunction(selector=>{
            const editor=document.querySelector(selector);
            return editor && !editor.closest("[inert]");
        },{},cartEditor);
        assert.equal(saveCount,0,"Loading and expanding settings must not save");
        await Promise.all([
            page.waitForResponse(response=>response.url().includes("/api/automations") && response.request().method()==="PUT"),
            (async()=>{
                await page.locator(cartEditor).click();
                await page.keyboard.down("Control");
                try {await page.keyboard.press("a");} finally {await page.keyboard.up("Control");}
                await page.keyboard.sendCharacter("Oi, {{nome}}! Seu pedido favorito está esperando.");
            })(),
        ]);
        await page.waitForFunction(()=>document.querySelector('[data-ui="save-status"]')?.textContent.includes("Tudo salvo"));
        assert.equal(saved.cart.message,"Oi, {{nome}}! Seu pedido favorito está esperando.");
        assert.equal(saved.cart.enabled,false,"Editing a message must not enable sending");
        assert.deepEqual(saved.loyalty,settings.loyalty,"Editing cart recovery must preserve loyalty settings");
        await screenshot(page,"automacoes-desktop");
        await page.setViewport({width:390,height:844});
        await screenshot(page,"automacoes-mobile");
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Mobile automation page must not overflow horizontally");
        plusResponse={active:true,periodEndsAt:paidPeriodEnd};
        await page.goto(BASE+"/painel/clientes",{waitUntil:"networkidle2"});
        await page.waitForFunction(()=>document.body.textContent.includes("Cliente CRM"));
        await page.waitForSelector('[aria-label="iMenu Plus ativo"]');
        await screenshot(page,"clientes-mobile");
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"Mobile customer page must not overflow horizontally");
        plusResponse={active:false,periodEndsAt:null};
        await page.goto(BASE+"/painel/cardapio#configuracoes",{waitUntil:"networkidle2"});
        await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent.includes("Desbloquear exportação") && b.offsetWidth>0));
        await page.evaluate(()=>Array.from(document.querySelectorAll("button")).find(b=>b.textContent.includes("Desbloquear exportação"))?.scrollIntoView({block:"center",behavior:"instant"}));
        await screenshot(page,"pdf-locked-mobile");
        await click(page,"Desbloquear exportação");
        await page.waitForFunction(()=>document.body.textContent.includes("Com o iMenu Plus, exporte seu cardápio em PDF"));
        await screenshot(page,"pdf-sales-mobile");
        plusResponse={active:true,periodEndsAt:paidPeriodEnd};
        await page.reload({waitUntil:"networkidle2"});
        await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.textContent.trim()==="Exportar PDF" && !b.disabled && b.offsetWidth>0));
        await page.setViewport({width:1280,height:900});
    page.on("pageerror",error=>console.error("BROWSER_ERROR",error.message));
        await page.evaluate(()=>Array.from(document.querySelectorAll("button")).find(b=>b.textContent.trim()==="Exportar PDF")?.scrollIntoView({block:"center",behavior:"instant"}));
        await screenshot(page,"pdf-active-desktop");
        assert.equal(usageRequests,0,"Non-AI panel pages must not request AI quotas");
        console.log("PASS CRM list/detail, Marketing autosave, Plus PDF lock/context/active access, desktop/mobile (isolated API fixtures)");
    } catch(error) {
        console.error("PANEL_FIXTURE",page.url(),await page.evaluate(()=>({text:document.body.innerText.slice(-2000),keys:Object.keys(localStorage)})));
        if(screenshotDir)await page.screenshot({path:path.join(screenshotDir,"panel-failure.png")});
        throw error;
    } finally {await context.close();}
}


async function landingPlanSpacing(browser) {
    const context=await browser.createBrowserContext(),page=await context.newPage();
    try {
        await page.setRequestInterception(true);
        page.on("request",request=>{
            if(request.url()===BASE+"/api/restaurants/best-sellers") {
                return request.respond({status:200,contentType:"application/json",body:JSON.stringify({
                    restaurants:[],stats:{total_restaurants:0,total_orders:0,total_gmv_cents:0}
                })});
            }
            return request.continue();
        });
        for(const width of [1280,390]) {
            await page.setViewport({width,height:900});
            await page.goto(BASE+"/#planos",{waitUntil:"networkidle2"});
            await page.waitForSelector('#planos [role="article"] button');
            const rects=await page.$$eval('#planos [role="article"]',cards=>cards.map(card=>{
                const button=card.querySelector("button");
                const price=button?.previousElementSibling;
                if(!button || !price) throw new Error("Expected a plan CTA immediately after its price");
                const rect=button.getBoundingClientRect(),priceRect=price.getBoundingClientRect();
                return {height:rect.height,bottom:rect.bottom,gap:rect.top-priceRect.bottom};
            }));
            assert.equal(rects.length,2);
            assert.ok(Math.abs(rects[0].height-rects[1].height)<1,"Both plan buttons must have the same height");
            assert.ok(rects.every(r=>r.gap>=11),"Both plan buttons must keep 12px spacing above the CTA");
            if(width===1280)assert.ok(Math.abs(rects[0].bottom-rects[1].bottom)<1,"Desktop plan buttons must align at the bottom");
            if(screenshotDir)await page.$("#planos").then(e=>e.screenshot({path:path.join(screenshotDir,"landing-plans-"+width+".png")}));
            console.log("PASS landing plan button spacing "+width+"px "+JSON.stringify(rects));
        }
    } finally {await context.close();}
}

// Limit concurrent browser work to two isolated contexts. Wait for both lanes
// before teardown or any mutation of the shared restaurant fixture.
async function runParallel(...lanes) {
    const results = await Promise.allSettled(lanes.map(async lane => {
        for (const task of lane) await task();
    }));
    const failures = results.filter(result => result.status === "rejected");
    if (failures.length) throw new AggregateError(failures.map(result => result.reason), "Browser E2E failed");
}

async function seedMenuDatabase(databaseUrl) {
    const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 5000 });
    try {
        await client.connect();
        // The other menu data comes from the mock Supabase server. These queries use PostgreSQL directly.
        await client.query(`
            CREATE TABLE public.items (id uuid PRIMARY KEY, restaurant_id uuid, price_cents integer, is_available boolean);
            CREATE TABLE public.item_subcategories (
                id uuid PRIMARY KEY, item_id uuid, min_select integer, max_select integer,
                allow_multiple_units boolean, max_per_option integer
            );
            CREATE TABLE public.subitems (id uuid PRIMARY KEY, item_subcategory_id uuid, price_cents integer, is_available boolean);
            CREATE TABLE public.loyalty_programs (
                restaurant_id uuid, active boolean, closing boolean, goal_count integer, min_order_value_cents integer,
                reward_item_id uuid, reward_subitem_ids uuid[], completion_expiry_days integer, reward_expiry_days integer
            );
            CREATE TABLE public.loyalty_balances (id uuid PRIMARY KEY, restaurant_id uuid, current_count integer, expiry_managed boolean);
            CREATE TABLE public.loyalty_cycles (
                id uuid PRIMARY KEY, balance_id uuid, stamp_count integer, redeemed_count integer,
                started_at timestamptz, earned_at timestamptz, progress_expires_at timestamptz, reward_expires_at timestamptz
            );
            CREATE SCHEMA imenu_private;
            CREATE TABLE imenu_private.menu_order_settings (restaurant_id uuid, pinned text[], revision text, enabled boolean);
            CREATE TABLE public.restaurant_addons (restaurant_id uuid, product_key text);
            CREATE FUNCTION public.imenu_plus_has_access(public.restaurant_addons, timestamptz)
                RETURNS boolean LANGUAGE sql AS 'SELECT false';
        `);
        const item = data.items[0];
        await client.query("INSERT INTO public.items VALUES ($1,$2,$3,$4)",
            [item.id, restaurantId, item.price_cents, item.is_available]);
    } finally {
        await client.end();
    }
}

async function run() {
    const databaseUrl = new URL(process.env.CHECKOUT_TEST_DATABASE_URL);
    if (databaseUrl.protocol !== "postgresql:" ||
        !["127.0.0.1", "localhost"].includes(databaseUrl.hostname) || databaseUrl.pathname !== "/ci") {
        throw new Error("Browser E2E requires the local disposable 'ci' database.");
    }
    const admin = new Client({ connectionString: databaseUrl.href, connectionTimeoutMillis: 5000 });
    const databaseName = "checkout_e2e_" + randomUUID().replaceAll("-", "");
    let created = false;
    try {
        await admin.connect();
        await admin.query(`CREATE DATABASE ${databaseName}`);
        created = true;
        databaseUrl.pathname = "/" + databaseName;
        await seedMenuDatabase(databaseUrl.href);
        await runBrowser(databaseUrl.href);
    } finally {
        try {
            if (created) await admin.query(`DROP DATABASE ${databaseName} WITH (FORCE)`);
        } finally {
            await admin.end();
        }
    }
}

async function runBrowser(databaseUrl) {
    const mock = server();
    await new Promise((resolve, reject) => mock.once("error", reject)
        .listen(SUPABASE_PORT, "127.0.0.1", resolve));
    const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start",
        "-H", "127.0.0.1", "-p", "39202"], {
        env: { ...process.env, DATABASE_URL: databaseUrl, DATABASE_SSL: "false" },
        stdio: ["ignore", "pipe", "pipe"]
    });
    let lastLogs = "";
    next.stdout.on("data", chunk => { lastLogs = (lastLogs + chunk).slice(-4000); });
    next.stderr.on("data", chunk => { lastLogs = (lastLogs + chunk).slice(-4000); });
    let browser;
    try {
        await ready(BASE + "/e2e-restaurant", 30000);
        await checkoutOrigin();
        browser = await puppeteer.launch({
            headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
            args: ["--no-sandbox", "--disable-dev-shm-usage"]
        });
        await runParallel(
            [
                () => landingPlanSpacing(browser),
                () => cachedPanelSession(browser),
                () => flow(browser, "dinheiro"),
                () => panelOrders(browser),
                () => menuEditorLayout(browser),
            ],
            [
                () => signup(browser),
                () => flow(browser, "pix"),
                () => flow(browser, "credito-entrega"),
                () => flow(browser, "debito-entrega", "only", 390),
                () => crmPanels(browser),
            ],
        );
        const restaurant = data.restaurants[0];
        const originalRestaurant = { ...restaurant };
        try {
            restaurant.delivery_disabled = false;
            // These cases share a fixture state and are safe to run together.
            // Preserve serial screenshot writes when exporting the same names.
            if (screenshotDir) {
                await flow(browser, "dinheiro", "automatic");
                await flow(browser, "dinheiro", "automatic", 390);
            } else {
                await runParallel(
                    [() => flow(browser, "dinheiro", "automatic")],
                    [() => flow(browser, "dinheiro", "automatic", 390)],
                );
            }
            Object.assign(restaurant, {
                address: { street: "Rua E2E", city: "Rio Claro", state: "SP" },
                latitude: -22.41, longitude: -47.56,
                delivery_fee_json: [{ radius_km: 3, fee_cents: 800, time_minutes: 40 }],
            });
            await flow(browser, "dinheiro", "optional");
        } finally {
            Object.assign(restaurant, originalRestaurant);
        }
    } catch (error) {
        console.error(lastLogs);
        throw error;
    } finally {
        await browser?.close();
        next.kill("SIGTERM");
        await new Promise(resolve => mock.close(resolve));
    }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
