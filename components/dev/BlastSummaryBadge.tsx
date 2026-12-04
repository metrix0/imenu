"use client";

import type { ReactNode } from "react";
import { Info } from "lucide-react";
import Badge from "@/components/ui/Badge";
import Tooltip from "@/components/ui/Tooltip";

export default function BlastSummaryBadge({ complete, details }: { complete: boolean; details: ReactNode }) {
    return <Tooltip text={<div className="space-y-1">{details}</div>}>
        <Badge variant={complete ? "success" : "warning"} className={!complete ? "gap-1" : ""}>{complete ? "Completa" : <>Parcial <Info size={12} aria-hidden="true" /></>}</Badge>
    </Tooltip>;
}
