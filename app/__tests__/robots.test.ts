import robots from "../robots";
import type { NextFetchEvent } from "next/server";
import { proxy } from "@/proxy";

jest.mock("@/lib/database/sql", () => ({ query: jest.fn() }));

const rules = robots().rules;
const groups = Array.isArray(rules) ? rules : [rules];

function groupFor(agent: string) {
    return groups.find(group =>
        (Array.isArray(group.userAgent) ? group.userAgent : [group.userAgent])
            .some(value => value?.toLowerCase() === agent.toLowerCase())
    );
}

test.each([
    "Googlebot",
    "Googlebot-Image",
    "Google-InspectionTool",
    "AdsBot-Google",
    "Mediapartners-Google",
    "GoogleOther",
    "OAI-SearchBot",
    "ChatGPT-User",
    "PerplexityBot",
    "Perplexity-User",
    "Claude-SearchBot",
    "Claude-User",
    "bingbot",
    "BingPreview",
    "MicrosoftPreview",
    "AdIdxBot",
    "DuckDuckBot",
    "Applebot",
    "DuckAssistBot",
    "Slurp",
    "Baiduspider",
    "YandexBot",
    "YandexImages",
    "Yeti",
    "PetalBot",
    "QwantBot",
    "Qwantify",
    "SeznamBot",
    "Sogou web spider",
    "MistralAI-Index",
    "MistralAI-User",
    "Meta-WebIndexer",
    "Meta-ExternalFetcher",
    "Amzn-SearchBot",
    "Amzn-User",
    "YouBot",
    "AhrefsBot",
    "AhrefsSiteAudit",
    "SemrushBot",
    "SiteAuditBot",
])("allows search, ads and SEO crawler %s", agent => {
    expect(groupFor(agent)?.allow).toBe("/");
});

test.each([
    "GPTBot",
    "ClaudeBot",
    "Google-Extended",
    "Applebot-Extended",
    "MistralAI-Training",
    "Meta-ExternalAgent",
    "Amazonbot",
])("explicitly blocks training crawler %s", agent => {
    expect(groupFor(agent)?.disallow).toBe("/");
});

test.each([
    "facebookexternalhit", "Facebot", "Twitterbot", "LinkedInBot", "WhatsApp",
    "TelegramBot", "Discordbot", "Slackbot-LinkExpanding", "Slack-ImgProxy",
    "Pinterestbot", "Pinterest", "redditbot",
])("allows social link preview crawler %s", agent => {
    expect(groupFor(agent)?.allow).toBe("/");
    expect(groupFor(agent)?.disallow).toBeUndefined();
});

const allowedAgents = groups
    .filter(group => group.allow === "/")
    .flatMap(group => Array.isArray(group.userAgent) ? group.userAgent : [group.userAgent])
    .filter((agent): agent is string => Boolean(agent));

function requestFromCrawler(agent: string) {
    return new Request("https://www.imenuapp.com.br/", {
        headers: { host: "www.imenuapp.com.br", "user-agent": `Mozilla/5.0 (compatible; ${agent}/1.0)` },
    });
}

test.each(allowedAgents)("the request filter permits every robots.txt-allowed crawler: %s", async agent => {
    const event = { waitUntil: jest.fn() } as unknown as NextFetchEvent;
    const response = await proxy(requestFromCrawler(agent), event);
    expect(response?.status ?? 200).toBe(200);
});

test.each(["GPTBot", "ClaudeBot", "Applebot-Extended", "CCBot", "Amazonbot"])("the request filter still rejects blocked crawler %s", async agent => {
    const event = { waitUntil: jest.fn() } as unknown as NextFetchEvent;
    const response = await proxy(requestFromCrawler(agent), event);
    expect(response?.status).toBe(403);
});

test("allows only the homepage and public legal pages for unclassified review crawlers", () => {
    expect(groupFor("*")?.disallow).toBe("/");
    expect(groupFor("*")?.allow).toEqual(["/$", "/restaurante/dados/", "/dados/privacidade$", "/dados/exclusao-de-dados$"]);
    expect(groupFor("facebookexternalhit")?.userAgent).toBe("facebookexternalhit");
    expect(groupFor("Facebot")?.userAgent).toBe("Facebot");
    expect(robots().sitemap).toBe("https://www.imenuapp.com.br/sitemap.xml");
});
