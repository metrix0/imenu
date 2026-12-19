import type { Category, Item } from "@/lib/types/types";

type MenuGroup = { category: Category; items: Item[] };

const CONNECTORS = new Set(["a", "o", "as", "os", "de", "da", "do", "das", "dos", "e", "com"]);
const TYPO_PENALTY = 40;

function normalize(value: string) {
    return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function words(value: string) {
    return value ? [...new Set(value.split(" "))] : [];
}

// A single insertion, deletion, substitution or adjacent transposition.
function isOneEditAway(left: string, right: string) {
    if (Math.abs(left.length - right.length) > 1) return false;
    let mismatch = 0;
    while (mismatch < left.length && left[mismatch] === right[mismatch]) mismatch++;

    if (left.length === right.length) {
        return left.slice(mismatch + 1) === right.slice(mismatch + 1) ||
            (left[mismatch] === right[mismatch + 1] && left[mismatch + 1] === right[mismatch] &&
                left.slice(mismatch + 2) === right.slice(mismatch + 2));
    }

    const [longer, shorter] = left.length > right.length ? [left, right] : [right, left];
    return longer.slice(mismatch + 1) === shorter.slice(mismatch);
}

function createWordMatcher(term: string) {
    const cache = new Map<string, number>();
    const allowTypo = term.length >= 4 && !/\d/.test(term);

    return (word: string) => {
        const cached = cache.get(word);
        if (cached !== undefined) return cached;

        let match = 0;
        if (word === term) match = 4;
        else if (word.startsWith(term)) match = 3;
        else if (word.includes(term)) match = 2;
        else if (allowTypo && !/\d/.test(word) && isOneEditAway(term, word)) match = 1;
        cache.set(word, match);
        return match;
    };
}

function bestMatch(tokens: string[], matchWord: (word: string) => number) {
    let best = 0;
    for (const token of tokens) {
        best = Math.max(best, matchWord(token));
        if (best === 4) break;
    }
    return best;
}

function indexItem(item: Item) {
    const name = normalize(item.name);
    return { item, name, nameWords: words(name), descriptionWords: words(normalize(item.description ?? "")) };
}

// Prepare the catalogue only when a search is made, then reuse it for each keystroke.
export function createMenuSearch(groups: MenuGroup[]) {
    let indexedGroups: { category: Category; items: ReturnType<typeof indexItem>[] }[] | undefined;

    return (query: string): MenuGroup[] => {
        if (!query.trim()) return groups;
        const phrase = normalize(query);
        if (!phrase) return [];
        const allTerms = words(phrase);
        const keywords = allTerms.filter(term => !CONNECTORS.has(term));
        const terms = keywords.length ? keywords : allTerms;
        const matchers = terms.map(term => ({ matchWord: createWordMatcher(term), short: term.length < 3 }));
        indexedGroups ??= groups.map(group => ({ category: group.category, items: group.items.map(indexItem) }));

        const ranked = [];
        for (const group of indexedGroups) {
            const matches: { item: Item; score: number }[] = [];
            for (const entry of group.items) {
                let score = 0;
                let matched = true;
                for (const { matchWord, short } of matchers) {
                    const name = bestMatch(entry.nameWords, matchWord);
                    if (name >= 2) {
                        score += name * 2 + 4;
                        continue;
                    }
                    const description = bestMatch(entry.descriptionWords, matchWord);
                    if (description === 4 || (!short && description >= 2)) {
                        score += description + 2;
                    } else if (name === 1 || description === 1) {
                        score += (name === 1 ? 2 : 1) - TYPO_PENALTY;
                    } else {
                        matched = false;
                        break;
                    }
                }
                if (!matched) continue;

                if (entry.name === phrase) score += 100;
                else if (entry.name.startsWith(phrase)) score += 20;
                else if (entry.name.includes(phrase)) score += 10;
                matches.push({ item: entry.item, score });
            }
            if (!matches.length) continue;
            matches.sort((a, b) => b.score - a.score);
            ranked.push({ category: group.category, items: matches.map(match => match.item), score: matches[0].score });
        }
        // Preserve the category sections and catalogue order for equally relevant results.
        return ranked.sort((a, b) => b.score - a.score)
            .map(({ category, items }) => ({ category, items }));
    };
}
