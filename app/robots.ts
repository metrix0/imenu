import type { MetadataRoute } from "next";

const SITE_URL = "https://www.imenuapp.com.br";

export default function robots(): MetadataRoute.Robots {
    return {
        rules: [
            // Meta link-preview crawlers also validate the app's public legal URLs.
            { userAgent: "facebookexternalhit", allow: "/" },
            { userAgent: "Facebot", allow: "/" },
            {
                userAgent: [
                    "Googlebot",
                    "Googlebot-Image",
                    "Google-InspectionTool",
                    "AdsBot-Google",
                    "Mediapartners-Google",
                    "GoogleOther",
                ],
                allow: "/",
            },
            {
                // Search discovery and user-initiated AI page retrieval.
                userAgent: [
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
                ],
                allow: "/",
            },
            {
                // Social link previews.
                userAgent: [
                    "Twitterbot",
                    "LinkedInBot",
                    "WhatsApp",
                    "TelegramBot",
                    "Discordbot",
                    "Slackbot-LinkExpanding",
                    "Slack-ImgProxy",
                    "Pinterestbot",
                    "Pinterest",
                    "redditbot",
                ],
                allow: "/",
            },
            {
                // SEO analysis and site audits.
                userAgent: ["AhrefsBot", "AhrefsSiteAudit", "SemrushBot", "SiteAuditBot"],
                allow: "/",
            },
            {
                // AI training must stay excluded independently of search.
                userAgent: [
                    "GPTBot",
                    "ClaudeBot",
                    "Google-Extended",
                    "Applebot-Extended",
                    "MistralAI-Training",
                    "Meta-ExternalAgent",
                    "Amazonbot",
                ],
                disallow: "/",
            },
            {
                userAgent: "*",
                // Public legal information must also be reachable by unclassified review crawlers.
                allow: ["/$", "/restaurante/dados/", "/dados/privacidade$", "/dados/exclusao-de-dados$"],
                disallow: "/",
            },
        ],
        sitemap: `${SITE_URL}/sitemap.xml`,
    };
}
