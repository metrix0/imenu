"use client";

import { useEffect, useState } from "react";
import { TriangleAlert as LucideTriangleAlert, Copy as LucideCopy, Check as LucideCheck } from "lucide-react";
import Button from "@/components/ui/Button";
import WarningBox from "@/components/ui/WarningBox";
import { PanelIcon } from "@/components/ui/PanelIcon";

const DISMISSED_KEY = "imenu:staff-owner-notice-dismissed";

export default function StaffOwnerNotice({ onCopy, copied }: { onCopy: () => Promise<void>; copied: boolean }) {
    const [dismissed, setDismissed] = useState<boolean | null>(null);

    useEffect(() => {
        try {
            setDismissed(window.localStorage.getItem(DISMISSED_KEY) === "true");
        } catch {
            setDismissed(false);
        }
    }, []);

    const dismiss = () => {
        setDismissed(true);
        try {
            window.localStorage.setItem(DISMISSED_KEY, "true");
        } catch {
            // Keep the notice hidden for this visit if storage is unavailable.
        }
    };

    if (dismissed !== false) return null;

    return (
        <WarningBox icon={LucideTriangleAlert} className="mb-5 md:w-fit max-w-full [&>div]:min-w-0 [&>div]:flex-1" role="note">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <p className="font-semibold panel-weight-medium leading-5">Você está acessando pela conta do restaurante</p>
                    <p className="mt-0.5 leading-5">Compartilhe o link com sua equipe, sem dar acesso à sua conta.</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <Button type="button" variant="warning" onClick={() => void onCopy()} leftIcon={<PanelIcon icon={copied ? LucideCheck : LucideCopy} />}>
                        <span aria-live="polite">{copied ? "Link copiado!" : "Copiar link"}</span>
                    </Button>
                    <Button type="button" variant="warning" onClick={dismiss}>Não mostrar aviso</Button>
                </div>
            </div>
        </WarningBox>
    );
}
