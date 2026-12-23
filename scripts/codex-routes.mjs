import { setTimeout as sleep } from 'node:timers/promises';

// Compare both sides of renames. Moving a file between route groups can keep
// the same public URL, in which case only the new entry should be checked.
export function changedRoutes(diff) {
    const routes = new Map();
    for (let i = 0; i < diff.length; i += 2) {
        const file = diff[i + 1];
        const match = /^app\/(.*?)(page|route)\.[jt]sx?$/.exec(file);
        if (!match || (match[1] && !match[1].endsWith('/'))) continue;
        const segments = match[1].split('/').filter(s => s && !/^\(.*\)$/.test(s) && !s.startsWith('@'));
        if (segments.some(s => s.startsWith('_') || s === '.' || s === '..')) continue;
        const pattern = '/' + segments.join('/');
        const removed = diff[i] === 'D';
        if (removed && routes.has(pattern)) continue;
        const handler = match[2] === 'route';
        const samples = { slug: 'pizzaria-la-grucia', city: 'sao-paulo-sp', tool: 'calculadora-taxas-ifood' };
        const pathname = '/' + segments.map(segment => {
            const param = /^\[+([^\]]+)\]+$/.exec(segment);
            if (!param) return encodeURIComponent(segment);
            return Object.hasOwn(samples, param[1]) ? samples[param[1]] : '00000000-0000-4000-8000-000000000000';
        }).join('/');
        routes.set(pattern, { pathname, handler, removed });
    }
    return [...routes.values()];
}

async function probe({ pathname, handler, removed }, request, delay) {
    // Next handles OPTIONS without executing GET (which can run cron jobs).
    const method = handler ? 'OPTIONS' : 'HEAD';
    const url = 'http://localhost:3000' + pathname;
    let detail;
    for (const wait of [0, 300, 900]) {
        if (wait) await delay(wait);
        try {
            const response = await request(url, { method, redirect: 'manual', signal: AbortSignal.timeout(4000) });
            await response.body?.cancel();
            const { status, headers } = response;
            const type = headers.get('content-type') || '';
            // Next dev returns 400 to OPTIONS on an unmatched path.
            if (removed ? status === 404 || (handler && status === 400)
                : handler ? response.ok && !type.includes('text/html') && /\bOPTIONS\b/i.test(headers.get('allow') || '')
                : response.ok || [301, 302, 303, 307, 308].includes(status)) return;
            detail = 'HTTP ' + status + ' ' + type;
        } catch (error) {
            detail = error.cause?.code || error.message;
        }
    }
    return method + ' ' + url + ' expected ' + (removed ? 'removed' : 'registered') + ', got ' + detail;
}

export async function checkRoutes(routes, request = fetch, delay = sleep) {
    const failures = [];
    // Limit parallel compilation on a cold local server.
    for (let i = 0; i < routes.length; i += 2) {
        const results = await Promise.all(routes.slice(i, i + 2).map(route => probe(route, request, delay)));
        failures.push(...results.filter(Boolean));
    }
    if (failures.length) throw new Error(failures.join('\n'));
}
