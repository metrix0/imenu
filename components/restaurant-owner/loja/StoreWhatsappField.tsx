"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import Input from "@/components/ui/Input";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import { useAutoSave } from "@/lib/utils/useAutoSave";
import { supabase } from "@/lib/database/supabaseClient";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { localContactPhone, matchingContactPhones } from "@/lib/utils/contactPhones";
import ConfirmModal from "@/components/ui/ConfirmModal";

function formatPhone(value: string, field: PhoneField): string {
    let digits = value.replace(/\D/g, "");
    if (field === "store_whatsapp" && digits.startsWith("55") && digits.length > 11) digits = digits.slice(2);
    digits = digits.slice(0, 11);
    if (digits.length <= 2) return digits ? `(${digits}` : "";
    if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

type Props = {
    restaurantId: string;
    initialValue: string | null;
    onSaveStatusChange?: (status: SaveState) => void;
    labelAction?: ReactNode;
};

type PhoneField = "store_whatsapp" | "phone";

const phoneFields = {
    store_whatsapp: {
        label: "WhatsApp da loja",
        invalidMessage: "Informe o DDD e o número do WhatsApp.",
        saveError: "Não foi possível salvar o WhatsApp da loja.",
    },
    phone: {
        label: "Celular do responsável",
        invalidMessage: "Informe o DDD e o celular do responsável.",
        saveError: "Não foi possível salvar o celular do responsável.",
    },
};

function RestaurantPhoneField({ restaurantId, initialValue, onSaveStatusChange, labelAction, field }: Props & { field: PhoneField }) {
    const feedbackId = useId();
    const { label, invalidMessage, saveError } = phoneFields[field];
    const [value, setValue] = useState(() => formatPhone(initialValue || "", field));
    const [invalid, setInvalid] = useState(false);
    const [showInvalid, setShowInvalid] = useState(false);
    const [promptPhone, setPromptPhone] = useState<string | null>(null);
    const latestDigits = useRef(value.replace(/\D/g, ""));
    const save = useCallback(async (digits: string) => {
        const send = field === "phone" ? qrTableAuthenticatedFetch : fetch;
        const response = await send(`/api/restaurants/${restaurantId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ [field]: digits }),
        });
        if (!response.ok) throw new Error(saveError);
        if (field === "phone") {
            window.dispatchEvent(new CustomEvent("imenu:responsible-phone-saved", { detail: { restaurantId, digits } }));
        } else if (digits) {
            // The advisory check is independent of autosave success.
            void (async () => {
                const { data } = await supabase.from("restaurants").select("phone, store_whatsapp").eq("id", restaurantId).maybeSingle();
                if (latestDigits.current === digits && data &&
                    localContactPhone(data.store_whatsapp) === localContactPhone(digits) &&
                    matchingContactPhones(data.store_whatsapp, data.phone)) {
                    setPromptPhone(localContactPhone(data.phone));
                }
            })().catch(() => {});
        }
    }, [field, restaurantId, saveError]);
    const { error, status, schedule, reset } = useAutoSave(restaurantId, save);

    useEffect(() => {
        onSaveStatusChange?.(status);
    }, [onSaveStatusChange, status]);

    useEffect(() => {
        if (field !== "phone") return;
        const update = (event: Event) => {
            const { restaurantId: id, digits } = (event as CustomEvent<{restaurantId: string; digits: string}>).detail;
            if (id !== restaurantId || digits === latestDigits.current) return;
            latestDigits.current = digits;
            setValue(formatPhone(digits, field));
            setInvalid(false);
            setShowInvalid(false);
        };
        window.addEventListener("imenu:responsible-phone-saved", update);
        return () => window.removeEventListener("imenu:responsible-phone-saved", update);
    }, [field, restaurantId]);

    const changeValue = (rawValue: string) => {
        const formatted = formatPhone(rawValue, field);
        if (formatted === value) return;
        const digits = formatted.replace(/\D/g, "");
        latestDigits.current = digits;
        setValue(formatted);
        const isInvalid = field === "phone" ? digits.length !== 11 : digits.length > 0 && digits.length < 10;
        setInvalid(isInvalid);
        if (isInvalid) {
            reset("error");
        } else {
            setShowInvalid(false);
            schedule(digits);
        }
    };

    const feedback = showInvalid ? invalidMessage : error;

    return (
        <div className="min-w-0">
            <Input
                label={label}
                labelAction={labelAction}
                placeholder="(00) 00000-0000"
                type="tel"
                inputMode="tel"
                value={value}
                onChange={(event) => changeValue(event.target.value)}
                onBlur={() => setShowInvalid(invalid)}
                maxLength={15}
                autoComplete="tel"
                aria-invalid={showInvalid || undefined}
                aria-describedby={feedback ? feedbackId : undefined}
            />
            {feedback && <p id={feedbackId} className="mt-1 text-sm panel-type-sm text-red-600">{feedback}</p>}
            {!onSaveStatusChange && <SaveStatus status={status} />}
            {promptPhone && <OwnerPhonePrompt restaurantId={restaurantId} phone={promptPhone} onClose={() => setPromptPhone(null)} />}
        </div>
    );
}

export function ResponsiblePhoneField(props: Props) {
    return <RestaurantPhoneField {...props} field="phone" />;
}

export default function StoreWhatsappField(props: Props) {
    return <RestaurantPhoneField {...props} field="store_whatsapp" />;
}

function OwnerPhonePrompt({ restaurantId, phone, onClose }: {restaurantId: string; phone: string; onClose: () => void}) {
    const [value, setValue] = useState(() => formatPhone(phone, "phone"));
    const [open, setOpen] = useState(true);
    const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const digits = value.replace(/\D/g, "");

    useEffect(() => () => {
        if (closeTimer.current !== null) clearTimeout(closeTimer.current);
    }, []);

    const close = () => {
        if (closeTimer.current !== null) return;
        setOpen(false);
        // Let Modal finish its 200 ms exit transition before unmounting it.
        closeTimer.current = setTimeout(onClose, 220);
    };

    const save = async () => {
        if (!open || saving || digits.length !== 11) return;
        setSaving(true);
        setError("");
        try {
            const response = await qrTableAuthenticatedFetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ phone: digits }),
            });
            if (!response.ok) throw new Error(phoneFields.phone.saveError);
            window.dispatchEvent(new CustomEvent("imenu:responsible-phone-saved", { detail: { restaurantId, digits } }));
            close();
        } catch {
            setError(phoneFields.phone.saveError);
        } finally {
            setSaving(false);
        }
    };

    return (
        <ConfirmModal
            open={open}
            onClose={() => { if (!saving) close(); }}
            onConfirm={() => void save()}
            title="Celulares da Loja e Responsável iguais"
            description="Seu celular pessoal é importante para receber avisos críticos sobre o sistema, e para poder requisitar suporte mais rapidamente."
            variant="primary"
            cancelLabel="Manter assim"
            confirmLabel="Salvar"
            isLoading={saving}
            confirmDisabled={digits.length !== 11 || digits === phone}
            content={
                <>
                    <Input
                        label="Celular do responsável"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder="(00) 00000-0000"
                        maxLength={15}
                        value={value}
                        disabled={saving}
                        onChange={(event) => { setValue(formatPhone(event.target.value, "phone")); setError(""); }}
                    />
                    {error && <p role="alert" className="mt-1 text-sm panel-type-sm text-red-600">{error}</p>}
                </>
            }
        />
    );
}

// Called only when the connection flow started with an empty store number.
// No modal for an unchanged, previously configured store number.
export function ConnectedStorePhonePrompt({ restaurantId, storeWasEmpty, connection }: {
    restaurantId: string | null | undefined;
    storeWasEmpty: boolean;
    connection: { restaurant_id: string; status: string; desired_state: string; phone: string | null } | null;
}) {
    const [prompt, setPrompt] = useState<{ restaurantId: string; phone: string } | null>(null);
    useEffect(() => {
        if (!restaurantId || !storeWasEmpty || connection?.restaurant_id !== restaurantId ||
            connection.status !== "WORKING" || connection.desired_state !== "connected") return;
        const connected = localContactPhone(connection.phone);
        if (!connected) return;
        let active = true;
        void (async () => {
            const { data } = await supabase.from("restaurants").select("phone, store_whatsapp").eq("id", restaurantId).maybeSingle();
            if (active && data && localContactPhone(data.store_whatsapp) === connected &&
                matchingContactPhones(data.store_whatsapp, data.phone)) {
                setPrompt({ restaurantId, phone: localContactPhone(data.phone) });
            }
        })().catch(() => {});
        return () => { active = false; };
    }, [restaurantId, storeWasEmpty, connection?.restaurant_id, connection?.status, connection?.desired_state, connection?.phone]);
    return prompt && prompt.restaurantId === restaurantId && storeWasEmpty
        ? <OwnerPhonePrompt restaurantId={prompt.restaurantId} phone={prompt.phone} onClose={() => setPrompt(null)} />
        : null;
}
