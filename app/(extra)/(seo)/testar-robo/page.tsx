import type { Metadata } from "next";
import Link from "next/link";
import PublicWhatsAppDemo from "@/components/landing/PublicWhatsAppDemo";
import { getPublicWhatsAppDemoRestaurant } from "@/lib/services/whatsappPublicDemo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Teste o Robô WhatsApp com IA | iMenu",
    description: "Experimente o robô WhatsApp com inteligência artificial do iMenu Plus. Teste dúvidas sobre o cardápio e pedidos, sem cadastro.",
    alternates: { canonical: "https://www.imenuapp.com.br/testar-robo" },
};

export default async function Page() {
    const restaurant = await getPublicWhatsAppDemoRestaurant();
    return <section className="mx-auto w-full max-w-3xl px-4 pb-12 pt-6 sm:px-6 md:pt-12">
        <div className="mb-6 text-center">
            <h1 className="text-3xl font-bold text-text md:text-4xl">Teste o Robô WhatsApp <span className="text-brand">com IA</span></h1>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-gray-500 md:text-base">Converse com o robô da Pizzaria La Grucia. Faça perguntas sobre o cardápio ou simule um pedido.</p>
        </div>
        {restaurant ? <PublicWhatsAppDemo name={restaurant.name || "Pizzaria La Grucia"} logoPath={restaurant.logo_url} />
            : <p role="status" className="py-12 text-center text-gray-500">Demonstração temporariamente indisponível.</p>}
        <div className="mt-6 flex justify-center">
            <Link href="/restaurante/registrar" className="inline-flex items-center justify-center rounded-lg bg-brand px-5 py-3 font-medium text-white hover:opacity-90">Criar meu cardápio grátis</Link>
        </div>
    </section>;
}
