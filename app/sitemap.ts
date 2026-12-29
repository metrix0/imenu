import type { MetadataRoute } from "next";
import { unstable_cache } from "next/cache";
import { createSupabaseServerClient } from "@/lib/database/supabaseServerClient";
import { getRestaurantDirectory } from "@/lib/seo/restaurantDirectory";
import {
    getRestaurantToolPath,
    RESTAURANT_TOOLS,
} from "@/lib/seo/restaurantTools";
import {
    BLOG_ARTICLES,
    getBlogArticlePath,
} from "@/lib/seo/blogArticles";
import { COMPARISON_PAGES } from "@/lib/seo/comparisonPages";

// Generate at request time, when the production Supabase credentials are available.
export const revalidate = 0;

const SITE_URL = "https://www.imenuapp.com.br";
const PAGE_SIZE = 1000;

const STATIC_ROUTES: MetadataRoute.Sitemap = [
    { url: SITE_URL + "/", priority: 1 },
    { url: SITE_URL + "/cardapio-digital", lastModified: "2026-12-29", priority: 0.9 },
    { url: SITE_URL + "/restaurantes", changeFrequency: "daily", priority: 0.8 },
    { url: SITE_URL + "/anota-ai", priority: 0.8 },
    { url: SITE_URL + "/cardapio-digital-gratuito", lastModified: "2026-12-29", priority: 0.9 },
    { url: SITE_URL + "/saipos", priority: 0.7 },
    { url: SITE_URL + "/goomer", priority: 0.7 },
    { url: SITE_URL + "/gestor-de-pedidos", priority: 0.7 },
    ...COMPARISON_PAGES.map((page) => ({
        url: SITE_URL + `/${page.slug}`,
        changeFrequency: "monthly" as const,
        priority: 0.7,
    })),
    {
        url: SITE_URL + "/blog",
        changeFrequency: "weekly",
        priority: 0.9,
    },
    ...BLOG_ARTICLES.map((article) => ({
        url: SITE_URL + getBlogArticlePath(article.slug),
        lastModified: article.updatedAt,
        changeFrequency: "monthly" as const,
        priority: 0.8,
    })),
    {
        url: SITE_URL + "/ferramentas",
        changeFrequency: "weekly",
        priority: 0.9,
    },
    ...RESTAURANT_TOOLS.map((tool) => ({
        url: SITE_URL + getRestaurantToolPath(tool.slug),
        changeFrequency: "monthly" as const,
        priority: 0.8,
    })),
];

const getRestaurantSlugsWithAvailableItems = unstable_cache(
async function loadRestaurantSlugsWithAvailableItems(): Promise<string[]> {
    const supabase = createSupabaseServerClient();
    const slugs = new Set<string>();

    for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await supabase
            .from("restaurants")
            .select("url_slug, items!inner(id)")
            .eq("first_time", false)
            .is("paused_at", null)
            .eq("items.is_available", true)
            .not("url_slug", "is", null)
            .limit(1, { foreignTable: "items" })
            .order("url_slug", { ascending: true })
            .range(from, from + PAGE_SIZE - 1);

        if (error) throw error;

        const batch = Array.isArray(data) ? data : [];
        for (const row of batch) {
            if (typeof row.url_slug === "string" && row.url_slug.trim()) {
                slugs.add(row.url_slug);
            }
        }

        if (batch.length < PAGE_SIZE) break;
    }

    return [...slugs];
},
    ["public-sitemap-eligible-restaurant-slugs-v1"],
    { revalidate: 3600, tags: ["public-restaurant-discovery"] }
);

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    try {
        const [cities, eligibleSlugs] = await Promise.all([
            getRestaurantDirectory(),
            getRestaurantSlugsWithAvailableItems(),
        ]);
        const restaurantSlugsWithAvailableItems = new Set(eligibleSlugs);
        const staticUrls = new Set(
            STATIC_ROUTES.map((route) => route.url)
        );

        const cityRoutes: MetadataRoute.Sitemap = cities.map((city) => ({
            url:
                SITE_URL +
                "/restaurantes/" +
                encodeURIComponent(city.slug),
            lastModified: city.updatedAt || undefined,
            changeFrequency: "daily" as const,
            priority: 0.8,
        }));

        const restaurantRoutes: MetadataRoute.Sitemap = cities.flatMap(
            (city) =>
                city.restaurants
                    .filter((restaurant) =>
                        restaurantSlugsWithAvailableItems.has(restaurant.slug)
                    )
                    .map((restaurant) => ({
                        url:
                            SITE_URL +
                            "/" +
                            encodeURIComponent(restaurant.slug),
                        lastModified: restaurant.updatedAt || undefined,
                        changeFrequency: "daily" as const,
                        priority: 0.7,
                    }))
        );

        const seenUrls = new Set(staticUrls);
        const publicRoutes = [...cityRoutes, ...restaurantRoutes].filter(
            (route) => {
                if (seenUrls.has(route.url)) return false;
                seenUrls.add(route.url);
                return true;
            }
        );

        return [...STATIC_ROUTES, ...publicRoutes];
    } catch (error) {
        console.error(
            "[SITEMAP] Failed to load restaurant directory:",
            error
        );
        return STATIC_ROUTES;
    }
}
