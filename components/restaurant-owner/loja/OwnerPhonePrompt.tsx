"use client";

import { useState } from "react";
import Modal from "@/components/ui/Modal";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { TriangleAlert } from "lucide-react";
import { formatContactPhone, normalizeContactPhone, ownerPhoneIssue, type ContactPhones } from "@/lib/utils/contactPhones";
import { restaurantContactPhones, OWNER_PHONE_UPDATED_EVENT } from "@/lib/api/restaurantContactPhones";

export function ownerPhonePromptKey(contact: ContactPhones) {
    return `${contact.storeWhatsapp || ""}:${contact.ownerPhone || ""}`;
}

export function ownerPhonePromptDismissed(restaurantId: string, contact: ContactPhones) {
    try {
        return localStorage.getItem(`imenu:owner-phone-prompt:${restaurantId}`) === ownerPhonePromptKey(contact);
    } catch { return false; }
}

export default function OwnerPhonePrompt({ restaurantId, contact, onClose }: {
    restaurantId: string;
    contact: ContactPhones;
    onClose: () => void;
}) {
    const issue = ownerPhoneIssue(contact);
    const [value, setValue] = useState(() => formatContactPhone(contact.ownerPhone));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const phone = normalizeContactPhone(value);
    const valid = phone?.length === 11 && phone !== contact.storeWhatsapp;

    const close = () => {
        if (saving) return;
        try { localStorage.setItem(`imenu:owner-phone-prompt:${restaurantId}`, ownerPhonePromptKey(contact)); } catch {}
        onClose();
    };
    const save = async () => {
        if (!valid || !phone || saving) return;
        setSaving(true);
        setError("");
        try {
            const updated = await restaurantContactPhones(restaurantId, { field: "phone", value: phone });
            if (updated.ownerPhone !== phone) throw new Error("Não foi possível confirmar o celular do responsável.");
            window.dispatchEvent(new CustomEvent(OWNER_PHONE_UPDATED_EVENT, { detail: { restaurantId, phone } }));
            onClose();
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : "Não foi possível salvar o celular.");
        } finally { setSaving(false); }
    };

    return <Modal open={Boolean(issue)} onClose={close} height={400} className="max-w-md">
        <div className="space-y-5 p-5 sm:p-7">
            <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-orange-100 text-brand panel-accent">
                    <PanelIcon icon={TriangleAlert} className="text-xl" />
                </div>
                <div>
                    <h2 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">Celular do responsável</h2>
                    <p className="mt-1 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                        {issue === "same" ? "O WhatsApp da loja é igual ao celular do responsável." : "O celular do responsável ainda não foi informado."}
                    </p>
                </div>
            </div>
            <p className="text-sm panel-type-sm text-gray-600 panel-text-secondary">É muito importante termos seu número pessoal para falar diretamente com você sobre suporte, pagamentos e avisos importantes, sem depender do WhatsApp da loja.</p>
            <Input label="Celular do responsável" type="tel" inputMode="tel" autoComplete="tel" maxLength={15}
                placeholder="(00) 00000-0000" value={value} disabled={saving}
                onChange={event => { setValue(formatContactPhone(event.target.value.replace(/\D/g, "").slice(0, 11))); setError(""); }} />
            {error && <p role="alert" className="text-sm panel-type-sm text-red-600">{error}</p>}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <Button type="button" variant="secondary" onClick={close} disabled={saving}>{issue === "same" ? "Manter mesmo número" : "Agora não"}</Button>
                <Button type="button" onClick={save} disabled={!valid} loading={saving}>Atualizar número</Button>
            </div>
        </div>
    </Modal>;
}
