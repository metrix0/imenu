"use client";

import { useRef, useState } from "react";
import { faImages, faWandMagicSparkles } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import type { ReactNode } from "react";
import { getBlockedMenuLinkProvider, guestMaxBytes, guestMaxPages, saveGuestMenu, type GuestDraft } from "@/lib/menu/guestMenuDraft";
import { menuScanMimeTypeFromName, invalidMenuScanFileMessage } from "@/lib/menu/scanFileFormats";

const price = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export default function MenuImportGuide({ children }: { children: ReactNode }) {
    const picker = useRef<HTMLInputElement>(null);
    const [files, setFiles] = useState<File[]>([]);
    const [link, setLink] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [draft, setDraft] = useState<GuestDraft | null>(null);

    function select(selected: FileList | null) {
        if (!selected?.length || busy) return;
        const next = Array.from(selected);
        const message = next.some(file => !menuScanMimeTypeFromName(file.name)) ? invalidMenuScanFileMessage
            : next.length > guestMaxPages || next.reduce((sum, file) => sum + file.size, 0) > guestMaxBytes
                ? "Envie até 8 páginas e 8 MB no total." : "";
        setFiles(message ? [] : next);
        setLink("");
        setError(message);
    }

    async function scan() {
        if (busy) return;
        if (!files.length && !link.trim()) return setError("Escolha uma foto ou PDF ou cole o link do cardápio.");
        const blocked = getBlockedMenuLinkProvider(link);
        if (blocked) return setError(`Não é possível importar pelo link do ${blocked}. Envie capturas de tela ou um PDF.`);
        const body = new FormData();
        if (link.trim()) body.set("link", link.trim());
        else files.forEach(file => body.append("files", file));
        setError("");
        setBusy(true);
        try {
            const response = await fetch("/api/scan-menu", {
                method: "POST", headers: { "x-imenu-scan": "preview" }, body, signal: AbortSignal.timeout(150_000),
            });
            const result = await response.json();
            if (!response.ok || !result.items?.length) {
                setError(result.error || "Não encontramos produtos. Tente uma foto mais nítida.");
                return;
            }
            setDraft(result);
            setFiles([]);
            setLink("");
        } catch {
            setError("Não foi possível concluir a leitura. Tente novamente.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <section id="scanner" aria-labelledby="scanner-title" className="min-w-0 scroll-mt-6 rounded-3xl border border-orange-200 bg-white p-5 shadow-[0_24px_70px_-38px_rgba(234,88,12,0.55)] sm:p-6">
            <h2 id="scanner-title" className="text-lg font-bold text-gray-950 sm:text-xl" aria-live="polite">
                {draft ? "Prévia do cardápio" : "Escaneie seu cardápio"}
            </h2>
            {draft ? (
                <div className="mt-4 flex min-h-[19rem] flex-col" data-seo-signup="scanner">
                    <div className="ph-no-capture h-52 grow space-y-3 overflow-y-auto rounded-xl border border-gray-200 p-3 text-sm" tabIndex={0} aria-label="Produtos encontrados">
                        {draft.categories.map(category => (
                            <div key={category.name} className="break-words">
                                <h3 className="font-bold text-[#b63500]">{category.name}</h3>
                                {draft.items.filter(item => item.category_name === category.name).map((item, i) => (
                                    <div key={i} className="flex justify-between gap-2 border-b border-gray-100 py-2 last:border-none">
                                        <span className="min-w-0">{item.name}</span>
                                        <span className="shrink-0 font-semibold">{item.price_cents === null ? "A conferir" : price.format(item.price_cents / 100)}</span>
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>
                    <div className="mt-4" onClickCapture={event => {
                        try { saveGuestMenu(draft); }
                        catch {
                            event.preventDefault();
                            setError("Permita o armazenamento nesta aba para continuar com a prévia.");
                        }
                    }}>
                        {children}
                    </div>
                    <button type="button" className="mt-3 w-full cursor-pointer text-sm font-semibold text-gray-600 underline" onClick={() => { setDraft(null); setError(""); }}>
                        Escanear outro cardápio
                    </button>
                </div>
            ) : (
                <form className="mt-4 grid min-h-[19rem] grid-rows-[8rem_1fr_auto] grid-cols-[minmax(0,1fr)]" onSubmit={event => { event.preventDefault(); void scan(); }}>
                    <input ref={picker} type="file" hidden multiple accept=".jpg,.jpeg,.png,.webp,.gif,.pdf" onChange={event => {
                        select(event.target.files);
                        event.target.value = "";
                    }} />
                    <button type="button" disabled={busy} onClick={() => picker.current?.click()}
                        onDragOver={event => event.preventDefault()}
                        onDrop={event => { event.preventDefault(); select(event.dataTransfer.files); }}
                        className="flex h-32 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-orange-300 bg-orange-50/50 px-3 text-sm hover:border-brand focus-visible:outline-brand">
                        <FontAwesomeIcon icon={faImages} className="text-2xl text-brand" />
                        <span className="ph-no-capture w-full truncate font-semibold text-gray-950">
                            {files.length > 1 ? `${files.length} arquivos selecionados` : files[0]?.name || "Escolher fotos ou PDF"}
                        </span>
                        <span className="text-xs text-gray-600">{files.length ? "Clique para trocar" : "Até 8 páginas e 8 MB no total"}</span>
                    </button>
                    <div className="my-4 self-center">
                        <Input label="Ou cole o link público do cardápio" inputMode="url" placeholder="https://" maxLength={2048} disabled={busy}
                            className="ph-no-capture" value={link} onChange={event => {
                                setLink(event.target.value);
                                setFiles([]);
                                setError("");
                            }} />
                    </div>
                    <Button type="submit" size="field" disabled={busy} aria-busy={busy} className="w-full !text-sm !transition-none" leftIcon={<FontAwesomeIcon icon={faWandMagicSparkles} />}>
                        {busy ? "Lendo o cardápio…" : "Escanear grátis com IA"}
                    </Button>
                </form>
            )}
            {error && <p role="alert" className="mt-3 text-sm leading-5 text-red-700">{error}</p>}
        </section>
    );
}
