export type MenuClickCandidate = { id: number; label: string; kind: "menu" | "more" | "choice" };

export function collectMenuClickCandidates(token: string): MenuClickCandidate[] {
    const result: MenuClickCandidate[] = [];
    const clean = (text: string) => text.trim().replace(/\s+/g, " ");
    const chooser = /escolh[ae]\s+(?:de onde pedir|(?:a |uma )?(?:loja|unidade|marca|restaurante))|selecione\s+(?:a |uma )?(?:loja|unidade|marca|restaurante)|(?:choose|select)\s+(?:a |your )?(?:store|location|restaurant|brand)/i;
    const more = /(?:ver|mostrar|carregar|exibir)\s+(?:mais|todos? os?)\s+(?:produtos|itens|pratos|categorias)|(?:show|load|view|see)\s+(?:all|more)\s+(?:items|products|dishes|categories)/i;
    const menu = /^(?:(?:ver|abrir|acessar|explorar|consultar|veja|conheça)\s+(?:o |nosso )?)?(?:cardápio|menu|catálogo)(?:\s+(?:completo|digital))?$|^(?:view|see|open|browse)\s+(?:the |our )?menu$/i;
    const choiceContainers = [...document.querySelectorAll("h1,h2,h3,h4,[role='heading']")]
        .filter(element => chooser.test(element.textContent || ""))
        .map(element => element.closest("section,[role='dialog'],main") || element.parentElement?.parentElement)
        .filter(Boolean);
    for (const element of document.querySelectorAll<HTMLElement>("a[href],button,[role='button'],[role='link'],[tabindex='0'],div,li,article")) {
        if (result.length >= 12) break;
        const semantic = element.matches("a[href],button,[role='button'],[role='link'],[tabindex='0']");
        if (!semantic && (getComputedStyle(element).cursor !== "pointer" ||
            getComputedStyle(element.parentElement || element).cursor === "pointer")) continue;
        const label = clean(element.getAttribute("aria-label") || element.innerText || "");
        if (!label || label.length > 110 || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
            element.matches(":disabled,[aria-disabled='true'],[download]") || element.closest("form,[aria-hidden='true']") ||
            /\b(?:checkout|carrinho|pagamento|finalizar|comprar|adicionar|login|entrar|cupom|cashback|cart|payment|order now)\b/i.test(label)) continue;
        const href = element.getAttribute("href");
        if (href && !/^https?:$/.test(URL.parse(href, document.baseURI)?.protocol || "")) continue;
        const kind = more.test(label) ? "more" : menu.test(label) ? "menu" :
            choiceContainers.some(container => container?.contains(element)) ? "choice" : null;
        if (!kind || result.some(candidate => candidate.label === label)) continue;
        const id = result.length + 1;
        element.setAttribute("data-imenu-menu-click", `${token}:${id}`);
        result.push({ id, label, kind });
    }
    return result;
}

// Reader starts a new browser for each request. Replay only previously selected
// labels and kinds, and rediscover their actual elements on every page.
async function runReaderMenuNavigation(
    token: string, allowedHosts: string[], selected: MenuClickCandidate[], collect: typeof collectMenuClickCandidates,
) {
    if (!allowedHosts.includes(location.hostname)) return;
    const markerId = `imenu-reader-${token}`;
    const state = window as unknown as Record<string, unknown>;
    if (state[markerId]) return;
    state[markerId] = true;

    const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    let step = 0;
    try { step = Number(sessionStorage.getItem(markerId)) || 0; } catch { /* Storage may be disabled. */ }
    let sequence = 0;
    const snapshot = async (expected?: MenuClickCandidate) => {
        const deadline = Date.now() + 6_000;
        let lastText = "";
        let stableSince = Date.now();
        let result = { candidates: [] as MenuClickCandidate[], tag: "" };
        do {
            if (document.body && document.readyState !== "loading") {
                const tag = `${token}-${++sequence}`;
                const candidates = collect(tag);
                result = { candidates, tag };
                const text = document.body.innerText;
                if (expected && candidates.some(candidate => candidate.label === expected.label && candidate.kind === expected.kind)) return result;
                if (text !== lastText) {
                    lastText = text;
                    stableSince = Date.now();
                }
                if (!expected && text.trim().length >= 80 && Date.now() - stableSince >= 1_500) return result;
            }
            await pause(250);
        } while (Date.now() < deadline);
        return result;
    };

    while (step < selected.length) {
        const expected = selected[step];
        const { candidates, tag } = await snapshot(expected);
        const candidate = candidates.find(value => value.label === expected.label && value.kind === expected.kind);
        if (!candidate) break;
        const element = document.querySelector<HTMLElement>(`[data-imenu-menu-click="${tag}:${candidate.id}"]`);
        if (!element || (element.getAttribute("aria-label") || element.innerText || "").trim().replace(/\s+/g, " ") !== candidate.label) break;
        const href = element.closest("a[href]")?.getAttribute("href");
        if (href) {
            const target = URL.parse(href, document.baseURI);
            if (!target || !/^https?:$/.test(target.protocol) || target.username || target.password ||
                (target.port && !["80", "443"].includes(target.port)) || !allowedHosts.includes(target.hostname)) break;
        }
        // A reload on the same origin reruns this script. Resume afterwards
        // instead of clicking the same choice a second time.
        const before = document.body.innerText;
        step++;
        try { sessionStorage.setItem(markerId, String(step)); } catch { /* Same-document navigation still works. */ }
        element.click();
        const deadline = Date.now() + 4_000;
        while (document.body?.innerText === before && Date.now() < deadline) await pause(250);
        if (document.body?.innerText === before) {
            step--;
            break;
        }
    }

    const { candidates } = await snapshot();
    if (!document.body) return;
    const marker = document.createElement("pre");
    marker.id = markerId;
    marker.textContent = `${markerId}:${JSON.stringify({ applied: step, candidates })}`;
    document.body.append(marker);
}

export function readerMenuNavigationScript(token: string, allowedHosts: string[], selected: MenuClickCandidate[]) {
    return `(${runReaderMenuNavigation.toString()})(${JSON.stringify(token)},${JSON.stringify(allowedHosts)},${JSON.stringify(selected)},${collectMenuClickCandidates.toString()})`;
}

export function parseReaderMenuNavigation(text: string, token: string, expectedClicks: number) {
    const marker = `imenu-reader-${token}:`;
    const offset = text.lastIndexOf(marker);
    if (offset < 0) return null;
    try {
        const result = JSON.parse(text.slice(offset + marker.length).trim()) as { applied?: number; candidates?: MenuClickCandidate[] };
        if (result.applied !== expectedClicks || !Array.isArray(result.candidates)) return null;
        const candidates = result.candidates.slice(0, 12).filter(candidate =>
            Number.isInteger(candidate?.id) && candidate.id > 0 && candidate.id <= 12 &&
            typeof candidate.label === "string" && candidate.label.length > 0 && candidate.label.length <= 110 &&
            ["menu", "more", "choice"].includes(candidate.kind));
        return { text: text.slice(0, offset).trim(), candidates };
    } catch {
        return null;
    }
}
