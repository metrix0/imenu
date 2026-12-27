"use client";

import { useEffect, useState } from "react";
import { Copy, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Dropdown from "@/components/ui/Dropdown";
import { devJson } from "@/lib/dev/client";
import DevDialog from "./DevDialog";
import { SUPPORT_COUPON_DEFAULT_DAYS, SUPPORT_COUPON_MAX_DAYS } from "@/lib/addons/promoQr";

type Restaurant = { id: string; name: string; owner_email?: string | null };

export default function SupportCouponDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const [search, setSearch] = useState("");
    const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
    const [restaurantId, setRestaurantId] = useState("");
    const [discount, setDiscount] = useState("50");
    const [validity, setValidity] = useState(String(SUPPORT_COUPON_DEFAULT_DAYS));
    const [link, setLink] = useState("");
    const [error, setError] = useState("");
    const [searching, setSearching] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [copied, setCopied] = useState(false);
    const percent = Number(discount);
    const validDiscount = Number.isInteger(percent) && percent >= 1 && percent <= 98;
    const validityDays = Number(validity);
    const validDuration = Number.isInteger(validityDays) && validityDays >= 1 && validityDays <= SUPPORT_COUPON_MAX_DAYS;

    useEffect(() => {
        const term = search.trim();
        if (!open || !term) return;
        const controller = new AbortController();
        const timer = setTimeout(() => {
            void devJson<{ restaurants: Restaurant[] }>("/api/dev/restaurants?q=" + encodeURIComponent(term), { signal: controller.signal })
                .then(result => { if (!controller.signal.aborted) setRestaurants(result.restaurants); })
                .catch(cause => { if (!controller.signal.aborted) setError(cause.message); })
                .finally(() => { if (!controller.signal.aborted) setSearching(false); });
        }, 300);
        return () => { clearTimeout(timer); controller.abort(); };
    }, [open, search]);

    function resetLink() { setLink(""); setCopied(false); setError(""); }
    async function generate() {
        if (!restaurantId || !validDiscount || !validDuration || generating) return;
        resetLink();
        setGenerating(true);
        try {
            const { coupon } = await devJson<{ coupon: string }>("/api/dev/support/coupon", {
                method: "POST", body: JSON.stringify({ restaurantId, discount: percent, validityDays }),
            });
            const url = new URL("/painel/planos", "https://www.imenuapp.com.br");
            url.searchParams.set("cupom", coupon);
            setLink(url.toString());
        } catch (cause) {
            setError((cause as Error).message);
        } finally {
            setGenerating(false);
        }
    }

    return <DevDialog open={open} onClose={onClose} title="Gerar cupom" footer={
        <Button onClick={() => void generate()} loading={generating} disabled={!restaurantId || !validDiscount || !validDuration}>Gerar cupom</Button>
    }>
        <div className="space-y-4">
            <Input label="Buscar restaurante" icon={<Search size={16} />} placeholder="Nome, e-mail ou celular" value={search} disabled={generating}
                onChange={event => { const value = event.target.value; setSearch(value); setRestaurants([]); setRestaurantId(""); setSearching(Boolean(value.trim())); resetLink(); }} />
            <Dropdown label="Restaurante" value={restaurantId} disabled={searching || generating || !restaurants.length}
                onChange={event => { setRestaurantId(event.target.value); resetLink(); }}
                options={[{ value: "", label: searching ? "Buscando..." : "Selecione o restaurante" }, ...restaurants.map(r => ({ value: r.id, label: r.owner_email ? r.name + " — " + r.owner_email : r.name }))]} />
            <Input label="Desconto (%)" type="number" min={1} max={98} step={1} value={discount} disabled={generating}
                onChange={event => { setDiscount(event.target.value); resetLink(); }} />
            <Input label="Validade (dias)" type="number" min={1} max={SUPPORT_COUPON_MAX_DAYS} step={1} value={validity} disabled={generating}
                onChange={event => { setValidity(event.target.value); resetLink(); }} />
            {link && <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1"><Input label="Link do cupom" value={link} readOnly /></div>
                <Button variant="secondary" leftIcon={<Copy size={16}/>} onClick={async () => {
                    try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setError("Não foi possível copiar o link."); }
                }}>{copied ? "Copiado" : "Copiar"}</Button>
            </div>}
            {error && <p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p>}
        </div>
    </DevDialog>;
}
