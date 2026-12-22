import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import "@/lib/utils/fontawesome";
import PosthogProvider from "@/components/common/PosthogProvider";
import { AutoPopupProvider } from "@/components/common/AutoPopupProvider";
import RestaurantDirectoryProvider from "@/components/common/RestaurantDirectoryProvider";
import AddonPaymentSuccess from "@/components/payments/AddonPaymentSuccess";
import { ToastProvider } from "@/components/ui/Toast";
import { getRestaurantCityLinks } from "@/lib/seo/restaurantDirectory";

export async function generateMetadata(): Promise<Metadata> {
    const h = await headers();
    const host = h.get("host");

    const baseUrl = host
        ? "https://" + host
        : "https://www.imenuapp.com.br";

    const title = "Cardápio Digital Gratuito para Restaurantes e Delivery | iMenu";
    const description =
        "Crie seu cardápio digital gratuito para restaurantes e delivery. Receba pedidos online, sem taxas, sem mensalidades e sem pegadinhas.";
    const shareImage = "/logos/LogoMark_Background_Brand_White.png";

    return {
        title,
        description,
        metadataBase: new URL(baseUrl),
        openGraph: {
            title,
            description,
            type: "website",
            siteName: "iMenu",
            images: [{ url: shareImage, width: 500, height: 500, alt: "iMenu" }],
        },
        twitter: {
            card: "summary",
            title,
            description,
            images: [shareImage],
        },
        manifest: "/manifest.webmanifest",
        appleWebApp: {
            capable: true,
            title: "iMenu",
            statusBarStyle: "default",
        },
        icons: {
            icon: "/icons/favicon.ico",
            apple: "/icons/appIcon.png",
        },
        alternates: {
            canonical: "https://www.imenuapp.com.br",
        },
    };
}

export default async function RootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    const restaurantCities = await getRestaurantCityLinks();
    const host = (await headers()).get("host")?.split(":")[0].toLowerCase();
    const isVerificationHost = ["imenuapp.com.br", "www.imenuapp.com.br", "preview.imenuapp.com.br", "localhost", "127.0.0.1"].includes(host ?? "");

    return (
        <html lang="pt-BR">
            <head>
                <meta name="color-scheme" content="light" />
                {isVerificationHost && <meta name="facebook-domain-verification" content="fsuivmif07bhejar23bprqvbcb9b1o" />}
            </head>
            <body
                className="min-h-screen bg-white text-gray-900"
                suppressHydrationWarning
            >
                <AutoPopupProvider>
                    <AddonPaymentSuccess />
                    <PosthogProvider>
                        <RestaurantDirectoryProvider cities={restaurantCities}>
                            <ToastProvider>{children}</ToastProvider>
                        </RestaurantDirectoryProvider>
                    </PosthogProvider>
                </AutoPopupProvider>
            </body>
        </html>
    );
}
