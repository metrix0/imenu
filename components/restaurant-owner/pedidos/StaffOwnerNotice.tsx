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
        <WarningBox icon={LucideTriangleAlert} className="mb-5 [&>div]:min-w-0 [&>div]:flex-1" role="note">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p>Você está acessando este painel pela conta do restaurante. Compartilhe o link deste painel com sua equipe, sem dar acesso à sua conta.</p>
                <div className="flex shrink-0 flex-wrap gap-2">
                    <Button type="button" variant="secondary" onClick={() => void onCopy()} leftIcon={<PanelIcon icon={copied ? LucideCheck : LucideCopy} />}>
                        {copied ? "Link copiado!" : "Copiar link"}
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setDismissed(true)}>OK</Button>
                </div>
            </div>
        </WarningBox>
    );
}
