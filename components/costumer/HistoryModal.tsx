"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
    faStar,
    faTrophy,
    faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import Button from "@/components/ui/Button";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import RewardBadge from "@/components/common/RewardBadge";
import { HistoryOrderList, HistoryPhoneLookup } from "./OrderHistory";
import ModalMobile from "@/components/ui/HybridModal";
import Toast from "@/components/ui/Toast";
import WarningBox from "@/components/ui/WarningBox";
import RestaurantWhatsappBadge, { type RestaurantWhatsapp } from "./RestaurantWhatsappBadge";
import { redeemLoyaltyRewards, useCartStore } from "@/lib/stores/costumer/cartStore";
import { formatPrice } from "@/lib/utils/formatPrice";
import type { LoyaltyOffer } from "@/lib/types/types";
import { useHistoryStore } from "@/lib/stores/costumer/historyStore";

type Props = {
    open: boolean;
    showLoyalty: boolean;
    onClose: () => void;
    restaurantId: string;
    offer: LoyaltyOffer | null;
    restaurantWhatsapp?: RestaurantWhatsapp | null;
};

type ToastState = {
    message: string;
    type: "success" | "error" | "info";
};

function LoyaltyStampRows({ goal, current }: { goal: number; current: number }) {
    const container = useRef<HTMLDivElement>(null);
    const [capacity, setCapacity] = useState(5);

    useEffect(() => {
        const element = container.current;
        if (!element) return;

        const measure = () => {
            const row = element.firstElementChild;
            const stamp = row?.firstElementChild;
            if (!(stamp instanceof HTMLElement) || !row || !element.clientWidth) return;
            const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
            setCapacity(Math.max(1, Math.floor((element.clientWidth + gap) / (stamp.offsetWidth + gap))));
        };

        const observer = new ResizeObserver(measure);
        measure();
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const rowCount = Math.ceil(goal / capacity);
    const stampsPerRow = Math.floor(goal / rowCount);
    const extraStamps = goal % rowCount;

    return (
        <div ref={container} className="flex w-full min-w-0 flex-col gap-2.5 py-2" aria-hidden="true">
            {Array.from({ length: rowCount }, (_, rowIndex) => {
                const start = rowIndex * stampsPerRow + Math.min(rowIndex, extraStamps);
                const length = stampsPerRow + (rowIndex < extraStamps ? 1 : 0);

                return (
                    <div key={rowIndex} className="flex justify-center gap-2.5">
                        {Array.from({ length }, (_, index) => {
                            const position = start + index + 1;
                            const filled = position <= current;

                            return (
                                <div
                                    key={position}
                                    className={`flex size-9 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 sm:size-10 ${
                                        filled
                                            ? "scale-110 border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)] text-white"
                                            : "border-[var(--im-menu-border,#e5e7eb)] text-[var(--im-menu-subtle,#e5e7eb)]"
                                    }`}
                                >
                                    <FontAwesomeIcon icon={faStar} className="text-sm" />
                                </div>
                            );
                        })}
                    </div>
                );
            })}
        </div>
    );
}

export default function HistoryModal({
    open,
    showLoyalty,
    onClose,
    restaurantId,
    offer,
    restaurantWhatsapp,
}: Props) {
    const {
        step,
        loyaltyBalance,
        program: loadedOffer,
        restaurantId: loadedRestaurantId,
        orders,
        fetchHistory,
        reset,
    } = useHistoryStore();

    const cartItems = useCartStore((state) => state.items);

    const [toast, setToast] =
        useState<ToastState | null>(null);

    const [rewardWarning, setRewardWarning] = useState(false);
    const [checkingReward, setCheckingReward] = useState(false);
    const rewardCheck = useRef<AbortController | null>(null);
    const { expanded: rulesExpanded, contentId: rulesId, triggerProps: rulesTrigger } = useCollapsible();

    useEffect(() => {
        if (open) {
            setToast(null);
            setRewardWarning(false);
            setCheckingReward(false);
        }
        return () => {
            rewardCheck.current?.abort();
            rewardCheck.current = null;
        };
    }, [open, restaurantId]);

    const rewardAlreadyInCart = useMemo(
        () => cartItems.some((item) => item.is_reward),
        [cartItems]
    );

    const activeOffer = loadedRestaurantId === restaurantId ? loadedOffer : offer;
    const program = showLoyalty ? activeOffer : null;
    const visibleStep = loadedRestaurantId === restaurantId ? step : "input_phone";

    const handleRedeem = async () => {
        if (!program || !canRedeem || rewardCheck.current) return;

        if (rewardAlreadyInCart) {
            setToast({
                message:
                    "Uma recompensa já está na sua sacola.",
                type: "info",
            });
            return;
        }

        const request = new AbortController();
        rewardCheck.current = request;
        setCheckingReward(true);
        try {
            const result = await redeemLoyaltyRewards(restaurantId, current, request.signal);
            if (request.signal.aborted || result === "aborted") return;
            if (result === "unavailable") {
                setRewardWarning(true);
                return;
            }
            if (result === "insufficient") {
                await fetchHistory(restaurantId);
                return;
            }
            if (result === "already_added") {
                setToast({ message: "Uma recompensa já está na sua sacola.", type: "info" });
                return;
            }
        } catch {
            if (!request.signal.aborted) {
                setToast({ message: "Não foi possível consultar a recompensa. Tente novamente.", type: "error" });
            }
            return;
        } finally {
            if (rewardCheck.current === request) {
                rewardCheck.current = null;
                setCheckingReward(false);
            }
        }

        setToast({
            message:
                "Recompensa adicionada à sacola!",
            type: "success",
        });

        window.setTimeout(() => {
            onClose();
        }, 1200);
    };

    const goal = Math.max(
        1,
        Number(program?.goal_count) || 10
    );
    const expiryDate = loadedRestaurantId === restaurantId ? loyaltyBalance?.expires_at : null;
    const current = Math.max(0, Number(loadedRestaurantId === restaurantId &&
        (!expiryDate || Date.parse(expiryDate) > Date.now()) ? loyaltyBalance?.current_count : 0) || 0);
    const canRedeem =
        program?.active === true &&
        current >= goal &&
        visibleStep === "view_history" && (program.rewards.length > 0 || program.reward_unavailable);

    if (rewardWarning) {
        return (
            <ModalMobile open={open} onClose={onClose} title="Recompensa indisponível" height={0.45} xPadding={false}>
                <div className="space-y-4 p-4">
                    <WarningBox icon={faTriangleExclamation} role="alert">
                        Um ou mais produtos da recompensa estão indisponíveis. Seus selos continuam salvos.
                    </WarningBox>
                    {restaurantWhatsapp && <RestaurantWhatsappBadge whatsapp={restaurantWhatsapp} />}
                    <Button variant="secondary" onClick={() => setRewardWarning(false)} className="w-full">
                        Voltar
                    </Button>
                </div>
            </ModalMobile>
        );
    }

    return (
        <ModalMobile
            open={open}
            onClose={onClose}
            title={program ? program.closing ? "Fidelidade" : "Peça e Ganhe com Fidelidade" : "Histórico"}
            height={0.93}
            className={program ? "flex flex-col md:!h-[85dvh]" : "!h-auto max-h-[93dvh] flex flex-col md:!max-w-lg md:!max-h-[86dvh]"}
            xPadding={false}
            contentClassName={program ? "!h-auto flex-1 min-h-0 !pb-0" : "!h-auto min-h-0 !pb-0"}
        >
            <div className={program ? "relative space-y-6 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 md:p-6" : "relative space-y-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 md:p-6"}>
                {toast && (
                    <div className="absolute left-0 right-0 top-0 z-50 flex justify-center">
                        <Toast
                            message={toast.message}
                            type={toast.type}
                            onClose={() =>
                                setToast(null)
                            }
                        />
                    </div>
                )}

                {(program || visibleStep === "view_history") && (
                    <div className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-[var(--im-menu-surface,#fff)] py-1 md:pr-9">
                        <h2 className={program ? "text-[22px]/7 font-semibold" : "text-base/7 font-semibold"}>
                            {program ? program.closing ? "Fidelidade em encerramento" : "Peça e Ganhe com Fidelidade" : "Histórico recente"}
                        </h2>
                        {visibleStep === "view_history" && (
                            <button type="button" onClick={reset} disabled={checkingReward}
                                className="min-h-7 shrink-0 cursor-pointer text-xs font-medium text-[var(--im-menu-link,#f14400)] hover:underline">
                                Trocar número
                            </button>
                        )}
                    </div>
                )}

                {program && (
                    <section className="space-y-4 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] p-4" aria-label="Sua fidelidade">
                        {visibleStep === "view_history" ? (
                            <div className="space-y-3">
                                <h3 className="flex items-center justify-between gap-2 text-base font-semibold">
                                    Seus selos <span className="text-lg tabular-nums">{current}/{goal}</span>
                                </h3>
                                <LoyaltyStampRows goal={goal} current={current} />
                                <div className="space-y-1 text-center">
                                    {canRedeem ? <p className="font-semibold text-[var(--im-menu-success-text,#16a34a)]">Meta atingida! Você ganhou um prêmio.</p>
                                        : <p className="text-sm font-medium">Faltam {Math.max(goal - current, 0)} pedidos para sua recompensa.</p>}
                                    {current > 0 && expiryDate && <p className="text-xs text-[var(--im-menu-muted,#6b7280)]">
                                        {current >= goal ? "Resgate até" : "Complete até"} {new Date(expiryDate).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
                                    </p>}
                                </div>
                            </div>
                        ) : <p className="text-base font-semibold">{program.closing ? "Consulte seus selos" : `Junte ${goal} ${goal === 1 ? "selo" : "selos"} para ganhar sua recompensa`}</p>}

                        {program.closing && <p className="text-sm text-[var(--im-menu-muted,#4b5563)]">Novos ciclos não serão iniciados. Clientes com selos válidos podem concluir seu ciclo e resgatar a recompensa.</p>}

                        {program.rewards.length > 0 && <div className="space-y-3 border-t border-[var(--im-menu-border,#e5e7eb)] pt-4">
                            <h4 className="text-sm font-semibold">Sua recompensa</h4>
                            <ul className="space-y-2">
                                {program.rewards.map(reward => (
                                    <li key={reward.id} className="flex items-center gap-3 text-sm font-medium">
                                        {reward.image && <img src={reward.image} alt="" className="size-12 shrink-0 rounded-lg object-cover" />}
                                        <span className="min-w-0 flex-1 break-words">{reward.name}{reward.complements.length > 0 ? " + Complementos" : ""}</span>
                                        <RewardBadge />
                                    </li>
                                ))}
                            </ul>
                        </div>}

                        {canRedeem && <div className="space-y-2 animate-fadeUp">
                            <Button variant="primary" onClick={handleRedeem} loading={checkingReward} className="w-full">
                                <FontAwesomeIcon icon={faTrophy} className="mr-2" />
                                Resgatar recompensa
                            </Button>
                            <p className="text-center text-xs text-[var(--im-menu-muted,#6b7280)]">A recompensa será adicionada à sua sacola gratuitamente.</p>
                        </div>}
                    </section>
                )}

                {program && <section className="rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)]">
                    <button {...rulesTrigger} className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left font-semibold">
                        Como funciona
                        <CollapsibleChevron expanded={rulesExpanded} size="md" className="text-[var(--im-menu-muted,#6b7280)]" />
                    </button>
                    <CollapsibleContent id={rulesId} expanded={rulesExpanded}>
                        <p className="px-4 pb-4 text-sm leading-relaxed text-[var(--im-menu-text-soft,#374151)]">
                            {program.closing ? "Clientes com selos válidos ganham 1 selo por pedido concluído" : "Ganhe 1 selo por pedido concluído"}{program.min_order_value_cents > 0
                                ? ` a partir de ${formatPrice(program.min_order_value_cents)}` : ""}.
                            {" "}Junte {goal} {goal === 1 ? "selo" : "selos"}{program.completion_expiry_days ? ` em até ${program.completion_expiry_days} dias a partir do primeiro selo` : ""} e ganhe a recompensa completa.
                            {program.reward_expiry_days ? ` Resgate em até ${program.reward_expiry_days} dias após conquistá-la.` : ""}
                        </p>
                    </CollapsibleContent>
                </section>}

                {visibleStep === "input_phone" && (
                    <HistoryPhoneLookup restaurantId={restaurantId} loyalty={Boolean(program)} />
                )}

                {visibleStep === "view_history" && (
                    <div className="animate-fadeIn">
                        {program && <h3 className="mb-3 text-base font-semibold">Histórico recente</h3>}
                        <HistoryOrderList orders={orders} showLoyalty={Boolean(activeOffer)} />
                    </div>
                )}
            </div>
        </ModalMobile>
    );
}
