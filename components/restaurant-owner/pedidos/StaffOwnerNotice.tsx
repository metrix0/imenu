"use client";

import { useState } from "react";
import { TriangleAlert as LucideTriangleAlert } from "lucide-react";
import Button from "@/components/ui/Button";
import WarningBox from "@/components/ui/WarningBox";

export default function StaffOwnerNotice() {
    const [dismissed, setDismissed] = useState(false);
    if (dismissed) return null;

    return (
        <WarningBox icon={LucideTriangleAlert} className="mb-5 !items-center max-sm:!items-start [&>span]:shrink-0 max-sm:[&>span]:!self-start max-sm:[&>span]:!mt-0.5 [&>div]:min-w-0 [&>div]:flex-1" role="note">
            <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 leading-5">Você está usando a conta do restaurante. Compartilhe pelo ícone de link acima, sem dar acesso à sua conta.</p>
                <Button type="button" variant="warning" className="shrink-0" onClick={() => setDismissed(true)}>OK</Button>
            </div>
        </WarningBox>
    );
}
