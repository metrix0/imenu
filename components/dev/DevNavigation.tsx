"use client";

import { useState, type ReactNode } from "react";

import PanelNavigation, { type PanelMenuItem } from "@/components/common/PanelNavigation";
import { supabase } from "@/lib/database/supabaseClient";
import { House as LucideHouse, HeartPulse as LucideHeartPulse, Users as LucideUsers, Megaphone as LucideMegaphone, DollarSign as LucideDollarSign, Banknote as LucideBanknote, Headset as LucideHeadset, ChartNoAxesCombined as LucideChartNoAxesCombined, ShieldCheck as LucideShieldCheck, TrendingDown as LucideTrendingDown, Handshake as LucideHandshake, FlaskConical as LucideFlaskConical, LogOut as LucideLogOut } from "lucide-react";

const sections: PanelMenuItem[] = [
    { label: "Dashboard", href: "/dev", icon: LucideHouse },
    { label: "Health", href: "/dev/health", icon: LucideHeartPulse },
    { label: "CRM", href: "/dev/crm", icon: LucideUsers },
    { label: "Blast", href: "/dev/blast", icon: LucideMegaphone },
    { label: "Revenue", href: "/dev/revenue", icon: LucideDollarSign },
    { label: "Payouts", href: "/dev/payouts", icon: LucideBanknote },
    { label: "Support", href: "/dev/support", icon: LucideHeadset },
    { label: "Analytics", href: "/dev/analytics", icon: LucideChartNoAxesCombined },
    { label: "Quality Assurance", href: "/dev/quality-assurance", icon: LucideShieldCheck },
    { label: "Referências visuais", href: "/dev/ai", icon: LucideFlaskConical },
    { label: "Churn", href: "/dev/churn", icon: LucideTrendingDown },
    { label: "A/B Testing", href: "/dev/ab", icon: LucideFlaskConical },
    { label: "Affiliates", href: "/dev/affiliates", icon: LucideHandshake },
];

export default function DevNavigation({ children }: { children: ReactNode }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function signOut() {
        setBusy(true);
        try {
            const { error } = await supabase.auth.signOut({ scope: "local" });
            if (error) setError("Não foi possível sair.");
        } catch { setError("Não foi possível sair."); }
        finally { setBusy(false); }
    }
    return <PanelNavigation base="/dev" menuItems={sections} contentAs="div"
        footerAction={{ label: busy ? "Saindo…" : "Sair da conta", icon: LucideLogOut, disabled: busy, error, onClick: () => void signOut() }}>
        {children}
    </PanelNavigation>;
}
