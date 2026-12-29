"use client";

import { useState } from "react";
import Tabs from "@/components/ui/Tabs";

const tips = {
    Foto: [
        "Fotografe uma página por vez",
        "Enquadre os nomes e os preços sem reflexos. Envie até 8 imagens por vez, na ordem das páginas.",
    ],
    PDF: [
        "Use o PDF original",
        "Amplie o arquivo e confira se os preços estão legíveis. Envie o PDF direto, sem tirar prints de cada página.",
    ],
    Link: [
        "Teste o link em uma aba anônima",
        "Se os produtos e preços aparecerem sem login, tente a opção Link do cardápio. Se a leitura falhar, envie fotos ou um PDF.",
    ],
    iFood: [
        "Use capturas de tela do cardápio",
        "O iFood bloqueia a leitura pelo link. Capture os itens com os preços visíveis e envie as imagens em grupos de até 8.",
    ],
};
type Source = keyof typeof tips;
const sources = Object.keys(tips) as Source[];

export default function MenuImportGuide() {
    const [source, setSource] = useState<Source>("Foto");

    return (
        <section aria-labelledby="origem-cardapio" className="min-w-0 rounded-3xl border border-orange-200 bg-white p-5 shadow-[0_24px_70px_-38px_rgba(234,88,12,0.55)] sm:p-6">
            <h2 id="origem-cardapio" className="text-xl font-bold text-gray-950">
                Onde está seu cardápio?
            </h2>
            <Tabs
                tabs={sources}
                active={source}
                onChange={setSource}
                className="mt-2 justify-between gap-2"
                childClassName="flex-1 !transition-none focus-visible:outline-offset-[-3px]"
            />
            <div className="mt-5 grid" aria-live="polite" aria-atomic="true">
                {sources.map(key => (
                    <div key={key} className={`col-start-1 row-start-1 ${source === key ? "" : "invisible"}`}>
                        <h3 className="font-bold text-gray-950">{tips[key][0]}</h3>
                        <p className="mt-2 text-sm leading-6 text-gray-600">{tips[key][1]}</p>
                    </div>
                ))}
            </div>
        </section>
    );
}
