"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    faStar,
    faTrophy,
    faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import Button from "@/components/ui/Button";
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

function loyaltyRules(program: LoyaltyOffer, goal: number) {
    const days = (count: number) => count === 1 ? "1 dia" : `${count} dias`;
    const minimum = program.min_order_value_cents > 0 ? ` de pelo menos ${formatPrice(program.min_order_value_cents)}` : "";
    const rules = [`Cada pedido concluído${minimum} vale 1 selo.`];
    if (program.closing) {
        rules.unshift("Só quem já tem selos válidos pode concluir a meta e resgatar a recompensa.");
    }
    if (goal === 1) {
        rules.push("Com 1 selo, você ganha a recompensa.");
    } else {
        const deadline = program.completion_expiry_days ? ` em até ${days(program.completion_expiry_days)} a partir do primeiro selo` : "";
        rules.push(`Junte ${goal} selos${deadline} para ganhar a recompensa.`);
    }
    if (program.reward_expiry_days) {
        rules.push(`Depois, você tem ${days(program.reward_expiry_days)} para resgatá-la.`);
    }
    return rules.join(" ");
}

const loyaltyTitle = "Peça e Ganhe com Fidelidade";

function LoyaltyTitle() {
    const fullTitle = useRef<HTMLSpanElement>(null);
    const [compact, setCompact] = useState(false);

    useLayoutEffect(() => {
        const text = fullTitle.current;
        const container = text?.parentElement;
        if (!text || !container) return;

        const measure = () => setCompact(text.getBoundingClientRect().width > container.getBoundingClientRect().width);
        const observer = new ResizeObserver(measure);
        measure();
        observer.observe(container);
        observer.observe(text);
        return () => observer.disconnect();
    }, []);

    return (
        <span className="relative block overflow-hidden whitespace-nowrap">
            <span ref={fullTitle} aria-hidden="true" className="invisible absolute w-max">{loyaltyTitle}</span>
            {compact ? "Peça e Ganhe!" : loyaltyTitle}
        </span>
    );
}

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

    const changeNumber = (
        <button type="button" onClick={reset} disabled={checkingReward}
            className="min-h-7 shrink-0 cursor-pointer text-xs font-medium text-[var(--im-menu-link,#f14400)] hover:underline md:text-sm">
            Trocar número
        </button>
    );

    return (
        <ModalMobile
            open={open}
            onClose={onClose}
            title={program ? program.closing ? "Fidelidade" : loyaltyTitle : "Histórico"}
            height={0.93}
            className={program ? "flex flex-col md:!h-[85dvh]" : "!h-auto max-h-[93dvh] flex flex-col md:!max-w-lg md:!max-h-[86dvh]"}
            xPadding={false}
            contentClassName={program ? "!h-auto flex-1 min-h-0 !pb-0" : "!h-auto min-h-0 !pb-0"}
        >
            <div className={program ? "relative space-y-6 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 md:px-6 md:pt-0" : "relative space-y-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 md:px-6 md:pt-0 md:pb-6"}>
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
                    <div className="sticky top-0 z-10 flex items-start justify-between gap-3 bg-[var(--im-menu-surface,#fff)] py-1 md:mb-0 md:min-h-[60px] md:items-center md:pr-10 md:py-3">
                        <h2 className={program ? "min-w-0 flex-1 text-[22px]/7 font-semibold" : "text-base/7 font-semibold md:text-lg"}>
                            {program ? program.closing ? "Fidelidade em encerramento" : <LoyaltyTitle /> : "Histórico recente"}
                        </h2>
                        {!program && changeNumber}
                    </div>
                )}

                {program && (program.rewards.length > 0 || canRedeem) && (
                    <section className="space-y-3">
                        <h3 className="text-base font-semibold">Recompensa grátis com {goal} {goal === 1 ? "pedido" : "pedidos"}</h3>
                        {program.rewards.length > 0 && (
                            <ul className="space-y-2">
                                {program.rewards.map(reward => (
                                    <li key={reward.id} className="flex items-center gap-3 text-sm font-medium">
                                        {reward.image && <img src={reward.image} alt="" className="size-12 shrink-0 rounded-lg object-cover" />}
                                        <span className="min-w-0 flex-1 break-words">{reward.name}{reward.complements.length > 0 ? " + Complementos" : ""}</span>
                                        <RewardBadge />
                                    </li>
                                ))}
                            </ul>
                        )}

                        {canRedeem && <div className="space-y-2 animate-fadeUp">
                            <Button variant="primary" onClick={handleRedeem} loading={checkingReward} className="w-full">
                                <FontAwesomeIcon icon={faTrophy} className="mr-2" />
                                Resgatar recompensa
                            </Button>
                            <p className="text-center text-xs text-[var(--im-menu-muted,#6b7280)]">A recompensa será adicionada à sua sacola gratuitamente.</p>
                        </div>}
                    </section>
                )}

                {program && visibleStep === "view_history" && (
                    <section className="space-y-3 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] p-4" aria-label="Sua fidelidade">
                        <h3 className="flex items-center justify-between gap-2 text-base font-semibold">
                            Seus selos <span className="text-lg tabular-nums">{current}/{goal}</span>
                        </h3>
                        <LoyaltyStampRows goal={goal} current={current} />
                        <div className="space-y-1 text-center">
                            {canRedeem ? <p className="font-semibold text-[var(--im-menu-success-text,#16a34a)]">Meta atingida! Você ganhou um prêmio.</p>
                                : <p className="text-sm font-medium">{goal - current === 1 ? "Falta 1 pedido" : `Faltam ${Math.max(goal - current, 0)} pedidos`} para sua recompensa.</p>}
                            {current > 0 && expiryDate && <p className="text-xs text-[var(--im-menu-muted,#6b7280)]">
                                {current >= goal ? "Resgate até" : "Complete até"} {new Date(expiryDate).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
                            </p>}
                        </div>
                    </section>
                )}

                {program && (
                    <section className="space-y-1">
                        <h3 className="text-sm font-semibold">Como funciona</h3>
                        <p className="text-[13px]/5 text-[var(--im-menu-muted,#4b5563)]">{loyaltyRules(program, goal)}</p>
                    </section>
                )}

                {visibleStep === "input_phone" && (
                    <div className={program ? undefined : "md:pt-6"}>
                        <HistoryPhoneLookup restaurantId={restaurantId} loyalty={Boolean(program)} />
                    </div>
                )}

                {visibleStep === "view_history" && (
                    <div className="animate-fadeIn">
                        {program && (
                            <div className="mb-3 flex items-center justify-between gap-2">
                                <h3 className="text-base font-semibold">Histórico recente</h3>
                                {changeNumber}
                            </div>
                        )}
                        <HistoryOrderList orders={orders} showLoyalty={Boolean(activeOffer)} />
                    </div>
                )}
            </div>
        </ModalMobile>
    );
}
