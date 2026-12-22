import type { Metadata } from "next";
import Link from "next/link";
import InstagramDataDeletionInstructions from "../InstagramDataDeletionInstructions";

export const metadata: Metadata = {
    title: "Exclusão de Dados do Instagram | iMenu",
    description: "Como solicitar a exclusão dos dados do Instagram armazenados pelo iMenu.",
    alternates: { canonical: "https://www.imenuapp.com.br/restaurante/dados/exclusao-de-dados" },
};

export default function ExclusaoDeDadosPage() {
    return (
        <main className="max-w-3xl mx-auto p-8">
            <h1 className="text-3xl font-bold mb-4">Exclusão de Dados do Instagram – iMenu</h1>
            <InstagramDataDeletionInstructions />
            <p className="mt-6">
                Consulte também a{" "}
                <Link className="underline" href="/restaurante/dados/privacidade">Política de Privacidade do iMenu</Link>.
            </p>
        </main>
    );
}
