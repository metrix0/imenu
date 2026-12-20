"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
        <div ref={container} className="flex w-full min-w-0 flex-col gap-2 py-6" aria-hidden="true">
            {Array.from({ length: rowCount }, (_, rowIndex) => {
                const start = rowIndex * stampsPerRow + Math.min(rowIndex, extraStamps);
                const length = stampsPerRow + (rowIndex < extraStamps ? 1 : 0);

                return (
                    <div key={rowIndex} className="flex justify-center gap-2">
                        {Array.from({ length }, (_, index) => {
                            const position = start + index + 1;
                            const filled = position <= current;

                            return (
                                <div
                                    key={position}
                                    className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-300 ${
                                        filled
                                            ? "scale-110 border-[var(--im-menu-action,#f14400)] bg-[var(--im-menu-action,#f14400)] text-white"
                                            : "border-[var(--im-menu-border,#e5e7eb)] text-[var(--im-menu-subtle,#e5e7eb)]"
                                    }`}
                                >
                                    <FontAwesomeIcon icon={faStar} className="text-xs" />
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

    const program = loadedRestaurantId === restaurantId ? loadedOffer : offer;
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

    const renderProgress = () => {
        return (
            <div className="flex flex-col items-center">
                <LoyaltyStampRows goal={goal} current={current} />
                {current > 0 && expiryDate && (
                    <p className="mt-2 text-sm font-medium text-[var(--im-menu-text,#1d1d1d)]">
                        {current >= goal ? "Resgate até" : "Complete até"} {new Date(expiryDate).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
                    </p>
                )}

                {canRedeem ? (
                    <div className="w-full animate-fadeUp">
                        <p className="mb-3 font-bold text-[var(--im-menu-success-text,#16a34a)]">
                            🎉 Meta atingida! Você ganhou um
                            prêmio.
                        </p>

                        <Button variant="primary" onClick={handleRedeem} loading={checkingReward} className="w-full">
                            <FontAwesomeIcon icon={faTrophy} className="mr-2" />
                            Resgatar recompensa
                        </Button>

                        <p className="mt-2 text-[10px] text-[var(--im-menu-subtle,#9ca3af)]">
                            A recompensa será adicionada à sua sacola
                            gratuitamente.
                        </p>
                    </div>
                ) : (
                    <p className="mt-2 text-xs text-[var(--im-menu-subtle,#9ca3af)]">
                        Faltam{" "}
                        {Math.max(goal - current, 0)}{" "}
                        pedidos para sua recompensa.
                    </p>
                )}
            </div>
        );
    };

    if (rewardWarning) {
        return (
            <ModalMobile open={open} onClose={onClose} title="Recompensa indisponível" height={0.45}>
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
            className={program ? "md:!h-[85dvh]" : "!h-auto max-h-[93dvh] flex flex-col md:!max-w-lg md:!max-h-[86dvh]"}
            xPadding={Boolean(program)}
            contentClassName={program ? undefined : "!h-auto min-h-0 !pb-0"}
        >
            <div className={program ? "relative space-y-6 p-4 md:p-6" : "relative space-y-4 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1 md:p-6"}>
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

                {program && (
                    <h2 className="text-[22px]/7 font-semibold text-[var(--im-menu-text,#111827)]">{program.closing ? "Fidelidade em encerramento" : "Peça e Ganhe com Fidelidade"}</h2>
                )}

                {program && (
                    <div className="space-y-3 rounded-xl border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] p-4">
                        <h3 className="font-semibold">Como funciona</h3>
                        {program.closing && <p className="text-sm">Novos ciclos não serão iniciados. Clientes com selos válidos podem concluir seu ciclo e resgatar a recompensa.</p>}
                        <p className="text-sm">
                            {program.closing ? "Clientes com selos válidos ganham 1 selo por pedido concluído" : "Ganhe 1 selo por pedido concluído"}{program.min_order_value_cents > 0
                                ? ` a partir de ${formatPrice(program.min_order_value_cents)}` : ""}.
                            {" "}Junte {goal} {goal === 1 ? "selo" : "selos"}{program.completion_expiry_days ? ` em até ${program.completion_expiry_days} dias a partir do primeiro selo` : ""} e ganhe a recompensa completa.
                            {program.reward_expiry_days ? ` Resgate em até ${program.reward_expiry_days} dias após conquistá-la.` : ""}
                        </p>
                        <ul className="space-y-2">
                            {program.rewards.map(reward => (
                                <li key={reward.id} className="flex items-center gap-3 text-sm font-medium">
                                    {reward.image && <img src={reward.image} alt="" className="size-10 shrink-0 rounded-lg object-cover" />}
                                    <span className="min-w-0 flex-1 break-words">{reward.name}{reward.complements.length > 0 ? " + Complementos" : ""}</span>
                                    <RewardBadge />
                                </li>
                            ))}
                        </ul>
                    </div>
                )}

                {visibleStep === "input_phone" && (
                    <HistoryPhoneLookup restaurantId={restaurantId} loyalty={Boolean(program)} />
                )}

                {visibleStep === "view_history" && (
                    <div className={program ? "space-y-8 animate-fadeIn" : "space-y-4 animate-fadeIn"}>
                        {program && (
                            <div className="rounded-xl border border-[var(--im-menu-border,#e5e7eb)] p-4 text-center">
                                <h3 className="font-semibold">Seus selos · {current}/{goal}</h3>
                                {renderProgress()}
                            </div>
                        )}

                        <div>
                            <h3 className={program ? "mb-3 ml-1 text-sm font-bold uppercase tracking-wider text-[var(--im-menu-subtle,#9ca3af)]" : "mb-3 text-base font-semibold"}>
                                Histórico recente
                            </h3>

                            <HistoryOrderList orders={orders} showLoyalty={Boolean(program)} />
                        </div>

                        <Button
                            variant="secondary"
                            onClick={reset}
                            className="w-full text-xs text-[var(--im-menu-subtle,#9ca3af)] hover:text-[var(--im-menu-muted,#4b5563)]"
                        >
                            Sair / Trocar número
                        </Button>
                    </div>
                )}
            </div>
        </ModalMobile>
    );
}
