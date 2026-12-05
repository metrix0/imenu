"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PanelIcon, MotorRacingHelmet, iconVariants as badgeIconVariants } from "@/components/ui/PanelIcon";

import Badge from "@/components/ui/Badge";
import { faCheck as faBadgeCheck } from "@fortawesome/free-solid-svg-icons";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { PageLoader } from "@/components/ui/Loader";
import { supabase } from "@/lib/database/supabaseClient";
import { Check as LucideCheck, Copy as LucideCopy, ConciergeBell as LucideConciergeBell, Check as BadgeCheckIcon } from "lucide-react";

type StaffPanel = "garcom" | "motoboy";

export default function StaffPanelsPage() {
    const router = useRouter();
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [copyFeedback, setCopyFeedback] = useState<{ panel: StaffPanel; success: boolean } | null>(null);
    const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const loadAccess = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const { data: { session } } = await supabase.auth.getSession();
            if (!session) {
                router.replace("/restaurante/login");
                return;
            }
            const { data: restaurant, error: restaurantError } = await supabase
                .from("restaurants").select("id").eq("user_id", session.user.id).maybeSingle();
            if (restaurantError) throw restaurantError;
            if (!restaurant) throw new Error("Restaurante não encontrado.");
        } catch {
            setError("Não foi possível carregar os painéis.");
        } finally {
            setLoading(false);
        }
    }, [router]);

    useEffect(() => { void loadAccess(); }, [loadAccess]);
    useEffect(() => () => {
        if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    }, []);

    const copyPanelLink = async (panel: StaffPanel) => {
        if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
        try {
            await navigator.clipboard.writeText(new URL(`/${panel}`, window.location.origin).href);
            setCopyFeedback({ panel, success: true });
            copyTimeoutRef.current = setTimeout(() => setCopyFeedback(null), 2000);
        } catch {
            setCopyFeedback({ panel, success: false });
        }
    };

    const renderCopyButton = (panel: StaffPanel, label: string) => {
        return (
            <div className="mt-2">
                <Button variant="secondary" className="w-full gap-2" aria-label={`Copiar link do ${label}`} onClick={() => void copyPanelLink(panel)}>
                    <PanelIcon icon={copyFeedback?.panel === panel && copyFeedback.success ? LucideCheck : LucideCopy} />
                    <span aria-live="polite">{copyFeedback?.panel === panel && copyFeedback.success ? "Link copiado!" : "Copiar link"}</span>
                </Button>
                {copyFeedback?.panel === panel && !copyFeedback.success && <p role="alert" className="mt-2 text-xs panel-type-xs text-red-700">Não foi possível copiar o link. Tente novamente.</p>}
            </div>
        );
    };

    if (loading) return <PageLoader />;

    return (
        <div className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6">
            <PageHeader className="panel-page-heading mb-8" title="Motoboy e Garçom" description="Cada pedido no lugar certo. Escolha o painel para acompanhar as entregas ou atender suas mesas." />
            {error ? <Card><p role="alert" className="text-sm panel-type-sm text-red-700">{error}</p><Button className="mt-4" onClick={() => void loadAccess()}>Tentar novamente</Button></Card> : (
                <div className="grid gap-5 lg:grid-cols-2">
                    <Card className="flex min-w-0 flex-col !p-6 sm:!p-7">
                        <div className="mb-6 flex items-center justify-between gap-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl panel-radius-card bg-orange-50 text-brand panel-accent" aria-hidden="true">
                                <PanelIcon icon={LucideConciergeBell} className="text-xl panel-type-xl" />
                            </span>
                            <Badge variant="success" icon={badgeIconVariants(BadgeCheckIcon, faBadgeCheck)}>Grátis</Badge>
                        </div>
                        <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Painel Garçom</h2>
                        <p className="mt-2 text-sm panel-type-sm leading-relaxed text-gray-500 panel-text-secondary">
                            Da chegada do cliente ao fechamento da mesa, organize o atendimento em um só lugar.
                        </p>
                        <ul className="my-6 flex-1 space-y-3 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                            {[
                                "Veja suas mesas e os pedidos em aberto",
                                "Adicione novos pedidos direto na mesa",
                                "Finalize a mesa ao concluir o atendimento",
                            ].map((feature) => (
                                <li key={feature} className="flex items-start gap-3">
                                    <PanelIcon icon={LucideCheck} className="mt-1 shrink-0 text-brand panel-accent" aria-hidden="true" />
                                    <span>{feature}</span>
                                </li>
                            ))}
                        </ul>
                        <div>
                            <Button className="w-full gap-2" onClick={() => window.open("/garcom", "_blank", "noopener,noreferrer")}>Abrir Painel Garçom</Button>
                            {renderCopyButton("garcom", "Painel Garçom")}
                        </div>
                    </Card>
                    <Card className="flex min-w-0 flex-col !p-6 sm:!p-7">
                        <div className="mb-6 flex items-center justify-between gap-3">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl panel-radius-card bg-orange-50 text-brand panel-accent" aria-hidden="true">
                                <PanelIcon icon={MotorRacingHelmet} className="text-xl panel-type-xl" />
                            </span>
                            <Badge variant="success" icon={badgeIconVariants(BadgeCheckIcon, faBadgeCheck)}>Grátis</Badge>
                        </div>
                        <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Painel Motoboy</h2>
                        <p className="mt-2 text-sm panel-type-sm leading-relaxed text-gray-500 panel-text-secondary">
                            Saiba o que está pronto para sair e registre cada entrega assim que chegar ao cliente.
                        </p>
                        <ul className="my-6 flex-1 space-y-3 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                            {[
                                "Veja somente os pedidos prontos para entrega",
                                "Endereço, telefone e informações de pagamento",
                                "Marque como Entregue e consulte os últimos 3 dias",
                            ].map((feature) => (
                                <li key={feature} className="flex items-start gap-3">
                                    <PanelIcon icon={LucideCheck} className="mt-1 shrink-0 text-brand panel-accent" aria-hidden="true" />
                                    <span>{feature}</span>
                                </li>
                            ))}
                        </ul>
                        <div>
                            <Button className="w-full gap-2" onClick={() => window.open("/motoboy", "_blank", "noopener,noreferrer")}>
                                Abrir Painel Motoboy
                            </Button>
                            {renderCopyButton("motoboy", "Painel Motoboy")}
                        </div>
                    </Card>
                </div>
            )}
            {!error && <p className="mt-5 text-center text-xs panel-type-xs leading-relaxed text-gray-500 panel-text-secondary">Os painéis dos motoboys e garçons são separados do painel principal.</p>}
        </div>
    );
}
