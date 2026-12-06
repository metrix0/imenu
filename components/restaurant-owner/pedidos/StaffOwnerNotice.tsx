"use client";

import { useState } from "react";
import { TriangleAlert as LucideTriangleAlert, Copy as LucideCopy, Check as LucideCheck } from "lucide-react";
import Button from "@/components/ui/Button";
import WarningBox from "@/components/ui/WarningBox";
import { PanelIcon } from "@/components/ui/PanelIcon";

export default function StaffOwnerNotice({ onCopy, copied }: { onCopy: () => Promise<void>; copied: boolean }) {
    const [dismissed, setDismissed] = useState(false);
    if (dismissed) return null;

    return (
        <WarningBox icon={LucideTriangleAlert} className="mb-5 !items-start [&>span]:shrink-0 [&>span]:!self-start [&>span]:!mt-0.5 [&>div]:min-w-0 [&>div]:flex-1" role="note">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <p className="font-semibold panel-weight-medium leading-5">Você está acessando pela conta do restaurante</p>
                    <p className="mt-0.5 leading-5">Compartilhe o link com sua equipe, sem dar acesso à sua conta.</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1">
                    <Button type="button" variant="warning" onClick={() => void onCopy()} leftIcon={<PanelIcon icon={copied ? LucideCheck : LucideCopy} />}>
                        <span aria-live="polite">{copied ? "Link copiado!" : "Copiar link"}</span>
                    </Button>
                    <Button type="button" variant="warning" subtle onClick={() => setDismissed(true)}>OK</Button>
                </div>
            </div>
        </WarningBox>
    );
}
