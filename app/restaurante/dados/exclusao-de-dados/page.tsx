import type { Metadata } from "next";
import Link from "next/link";
import InstagramDataDeletionInstructions from "../InstagramDataDeletionInstructions";

const canonical = "https://www.imenuapp.com.br/dados/exclusao-de-dados";
const title = "Exclusão de Dados do Instagram | iMenu";
const description = "Como solicitar a exclusão dos dados do Instagram armazenados pelo iMenu.";

export const metadata: Metadata = {
    title,
    description,
    alternates: { canonical },
    openGraph: {
        title,
        description,
        url: canonical,
        siteName: "iMenu",
        type: "website",
        images: [{ url: "/logos/LogoMark_Background_Brand_White.png", width: 500, height: 500, alt: "iMenu" }],
    },
};

export default function ExclusaoDeDadosPage() {
    return (
        <main className="max-w-3xl mx-auto p-8">
            <h1 className="text-3xl font-bold mb-4">Exclusão de Dados do Instagram – iMenu</h1>
            <InstagramDataDeletionInstructions />
            <p className="mt-6">
                Consulte também a{" "}
                <Link className="underline" href="/dados/privacidade">Política de Privacidade do iMenu</Link>.
            </p>
        </main>
    );
}
