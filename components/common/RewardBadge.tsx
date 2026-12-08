"use client";

import { Gift } from "lucide-react";
import Badge from "@/components/ui/Badge";

const rewardMarker = /^\s*\(pr[êe]mio\)\s*|\s*\(pr[êe]mio\)\s*$/gi;

export default function RewardBadge({ className, title }: { className?: string; title?: string } = {}) {
    return <Badge variant="pink" icon={Gift} className={className} title={title}>Prêmio</Badge>;
}

export function isRewardItemName(name: string) {
    return name.replace(rewardMarker, "").trim() !== name.trim();
}

export function RewardItemName({ name, isReward, nameClassName }: { name: string; isReward?: boolean; nameClassName?: string }) {
    const displayName = name.replace(rewardMarker, "").trim();
    if (!isReward && displayName === name.trim()) return <span className={nameClassName}>{name}</span>;

    return (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
            <span className={nameClassName}>{displayName || name}</span>
            <RewardBadge />
        </span>
    );
}
