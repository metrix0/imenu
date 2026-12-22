import type { Metadata } from "next";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import RestaurantDirectoryProvider from "@/components/common/RestaurantDirectoryProvider";
import { getRestaurantCityLinks } from "@/lib/seo/restaurantDirectory";
import RestaurantCityList from "./RestaurantCityList";

export const revalidate = 3600;

export const metadata: Metadata = {
    title: "Restaurantes por cidade | iMenu",
    description: "Encontre cardápios de restaurantes por cidade e faça seu pedido online pelo iMenu.",
    alternates: { canonical: "https://www.imenuapp.com.br/restaurantes" },
};

export default async function RestaurantDirectoryPage() {
    const cities = await getRestaurantCityLinks();

    return (
        <article className="mx-auto min-h-[60vh] w-full max-w-6xl px-6 py-14 md:py-20">
            <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 md:text-5xl">
                Restaurantes por cidade
            </h1>

            <RestaurantDirectoryProvider cities={cities}>
                <RestaurantCityList />
            </RestaurantDirectoryProvider>

            {cities.length > 0 && (
                <details className="group mt-8 border-t border-gray-200">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-5 font-semibold focus-visible:outline-[#d93d00] [&::-webkit-details-marker]:hidden">
                        Todas as cidades em ordem alfabética
                        <ChevronDown aria-hidden="true" className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <nav aria-label="Todas as cidades" className="columns-1 gap-6 text-sm sm:columns-2 lg:columns-3">
                        {cities.map(city => (
                            <Link key={city.slug} href={`/restaurantes/${city.slug}`} prefetch={false}
                                className="block break-inside-avoid py-2 text-gray-700 hover:text-brand hover:underline">
                                {city.name}{city.state ? `, ${city.state}` : ""} ({city.menuCount})
                            </Link>
                        ))}
                    </nav>
                </details>
            )}
        </article>
    );
}
