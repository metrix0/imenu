"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import Button from "@/components/ui/Button";
import styles from "@/components/dev/dashboard.module.css";
import Card from "@/components/ui/Card";
import Dropdown from "@/components/ui/Dropdown";
import { PageLoader } from "@/components/ui/Loader";
import Modal from "@/components/ui/Modal";
import PayoutRetryDialog from "@/components/dev/PayoutRetryDialog";
import { PAYOUT_RETRY_CONFIRMATION_REQUIRED } from "@/lib/services/payoutAutomation";
import { supabase } from "@/lib/database/supabaseClient";

const ALLOWED_DEV_EMAIL = "joaovralmeida@hotmail.com";
const HISTORY_PAGE_SIZE = 10;
const AUTOMATION_HISTORY_PAGE_SIZE = 5;

type AccessState = "checking" | "allowed" | "forbidden" | "signed-out";
type PixKeyType = "CPF" | "CNPJ" | "EMAIL" | "PHONE" | "EVP";

type Payable = {
    restaurantId: string;
    restaurantName: string;
    grossCents: number;
    payzuFeeCents: number;
    pixKey: string | null;
    pixKeyType: PixKeyType | null;
    pixKeyTypeStored: PixKeyType | null;
    canSend: boolean;
    waitingGrossCents: number;
    nextEligibleAt: string | null;
};

type HistoryItem = {
    id: string;
    restaurant_id: string;
    restaurant_name: string;
    amount_cents: number;
    gross_cents: number | null;
    payzu_fee_cents: number | null;
    discount_cents: number | null;
    status: string;
    created_at: string;
    paid_at: string | null;
};

type AutomationRun = {
    id: string;
    run_date: string;
    status: string;
    started_at: string;
    finished_at: string | null;
    payzu_step_status: string;
    adjustment_step_status: string;
    comparison_step_status: string;
    payout_step_status: string;
    payzu_balance_before_cents: number | null;
    payzu_reserve_cents: number | null;
    transferred_cents: number | null;
    asaas_balance_before_payout_cents: number | null;
    gross_cents: number | null;
    payzu_fee_cents: number | null;
    discount_cents: number | null;
    paid_profit_cents: number;
    payout_cents: number | null;
    difference_cents: number | null;
    restaurant_count: number;
    paid_count: number;
    processing_count: number;
    failed_count: number;
    payzu_transaction_status: string | null;
    error_message: string | null;
};

type DashboardPayload = {
    asaasConfigured: boolean;
    asaasBalanceCents: number | null;
    asaasError: string | null;
    generatedAt: string;
    cutoffAt: string;
    payables: Payable[];
    history: HistoryItem[];
    automationRuns: AutomationRun[];
    ownerPhones: Record<string, string>;
    error?: string;
};

type SendResult = {
    paidCount: number;
    processingCount: number;
    failedCount: number;
    results: Array<{
        restaurantId: string;
        restaurantName: string;
        amountCents: number;
        status: "paid" | "processing" | "failed";
        message?: string;
    }>;
};

type MercadoPagoFundingResult = {
    success: boolean;
    skipped: boolean;
    amountCents?: number;
    requiredCents?: number;
    asaasBalanceBeforeCents?: number;
    transactionStatus?: string | null;
    error?: string;
};

const PIX_KEY_TYPE_OPTIONS = [
    { value: "", label: "Selecionar tipo" },
    { value: "CPF", label: "CPF" },
    { value: "CNPJ", label: "CNPJ" },
    { value: "EMAIL", label: "E-mail" },
    { value: "PHONE", label: "Telefone" },
    { value: "EVP", label: "Chave aleatória" },
];

const money = (cents: number) =>
    (cents / 100).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
    });

const amountInput = (cents: number) =>
    (cents / 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });

const parseAmountInput = (value: string) => {
    const normalized = value.trim().replace(/\./g, "").replace(",", ".");
    if (!normalized) return null;
    const number = Number(normalized);
    if (!Number.isFinite(number)) return null;
    return Math.round(number * 100);
};

const whatsappMoney = (cents: number) =>
    `R$ ${(cents / 100).toLocaleString("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;

const dateTime = (value: string) =>
    new Date(value).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });

const runDate = (value: string) => value.split("-").reverse().join("/");

const STEP_LABELS: Record<string, string> = {
    pending: "Pendente",
    running: "Executando",
    processing: "Processando",
    completed: "Concluído",
    skipped: "Não executado",
    blocked: "Bloqueado",
    partial: "Parcial",
    failed: "Falhou",
};

function StatusBadge({ status }: { status: string }) {
    const className =
        status === "completed"
            ? "bg-green-50 text-green-700"
            : status === "running" || status === "processing"
              ? "bg-blue-50 text-blue-700"
              : status === "blocked" || status === "failed" || status === "partial"
                ? "bg-red-50 text-red-700"
                : "bg-gray-100 panel-bg-soft text-gray-600 panel-text-secondary";

    return (
        <span className={`inline-flex rounded-full px-2 py-1 text-xs panel-type-xs font-semibold panel-weight-medium ${className}`}>
            {STEP_LABELS[status] || status}
        </span>
    );
}

function formatPhone(value: string | undefined) {
    let digits = String(value || "").replace(/\D/g, "");
    if (digits.startsWith("55") && digits.length >= 12) digits = digits.slice(2);
    if (digits.length === 11) {
        return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    }
    if (digits.length === 10) {
        return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
    return value || "";
}

function normalizeWhatsappNumber(value: string | undefined) {
    const digits = String(value || "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("55") && digits.length >= 12) return digits;
    if (digits.length === 10 || digits.length === 11) return `55${digits}`;
    return digits;
}

function getDiscountCents(
    item: Payable,
    discountPercent: number,
    onePercentNet: boolean
) {
    const totalDiscountCents = onePercentNet
        ? Math.round(item.grossCents * 0.01)
        : Math.round(item.grossCents * (discountPercent / 100));
    return totalDiscountCents - item.payzuFeeCents;
}

function getNetCents(
    item: Payable,
    discountPercent: number,
    onePercentNet: boolean
) {
    const discountCents = getDiscountCents(
        item,
        discountPercent,
        onePercentNet
    );
    return Math.max(
        0,
        item.grossCents - item.payzuFeeCents - discountCents
    );
}

export default function DevPayoutPage() {
    const router = useRouter();
    const [accessState, setAccessState] = useState<AccessState>("checking");
    const [data, setData] = useState<DashboardPayload | null>(null);
    const [restaurantPhones, setRestaurantPhones] = useState<Record<string, string>>({});
    const [restaurantPixInfo, setRestaurantPixInfo] = useState<
        Record<string, { pixKey: string; pixKeyType: string }>
    >({});
    const [manualAmounts, setManualAmounts] = useState<Record<string, string>>({});
    const [selectedRestaurantIds, setSelectedRestaurantIds] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [sending, setSending] = useState(false);
    const [sendRestaurantId, setSendRestaurantId] = useState<string | null>(null);
    const [retryingPayoutId, setRetryingPayoutId] = useState<string | null>(null);
    const [retryConfirmation, setRetryConfirmation] = useState<{
        payout: HistoryItem;
        warnAboutLaterPayout?: boolean;
    } | null>(null);
    const [transferringPayzu, setTransferringPayzu] = useState(false);
    const [savingPixTypeId, setSavingPixTypeId] = useState<string | null>(null);
    const [error, setError] = useState("");
    const [discountPercent, setDiscountPercent] = useState("0.75");
    const [onePercentNet, setOnePercentNet] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [historyPage, setHistoryPage] = useState(1);
    const [automationHistoryPage, setAutomationHistoryPage] = useState(1);
    const [lastResult, setLastResult] = useState<SendResult | null>(null);
    const [lastPayzuTransfer, setLastPayzuTransfer] =
        useState<MercadoPagoFundingResult | null>(null);

    const numericDiscount = useMemo(() => {
        const value = Number(discountPercent.replace(",", "."));
        return Number.isFinite(value) ? value : 0;
    }, [discountPercent]);

    const loadDashboard = async () => {
        setLoading(true);
        setError("");

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();

            if (!session?.access_token) {
                setAccessState("signed-out");
                setData(null);
                return;
            }

            const response = await fetch("/api/dev/payout", {
                headers: { Authorization: `Bearer ${session.access_token}` },
                cache: "no-store",
            });
            const payload = (await response.json()) as DashboardPayload;

            if (response.status === 401) {
                setAccessState("signed-out");
                setData(null);
                return;
            }
            if (response.status === 403) {
                setAccessState("forbidden");
                setData(null);
                return;
            }
            if (!response.ok) {
                throw new Error(payload.error || "Erro ao carregar repasses.");
            }

            const restaurantIds = Array.from(
                new Set([
                    ...payload.payables.map((item) => item.restaurantId),
                    ...payload.history.map((item) => item.restaurant_id),
                ])
            );
            const restaurantEntries = await Promise.all(
                restaurantIds.map(async (restaurantId) => {
                    try {
                        const restaurantResponse = await fetch(
                            `/api/restaurants/${restaurantId}`,
                            { cache: "no-store" }
                        );
                        if (!restaurantResponse.ok) {
                            return [
                                restaurantId,
                                { pixKey: "", pixKeyType: "" },
                            ] as const;
                        }
                        const restaurant = await restaurantResponse.json();
                        return [
                            restaurantId,
                            {
                                pixKey: String(restaurant?.payment_info || ""),
                                pixKeyType: String(restaurant?.payment_info_type || ""),
                            },
                        ] as const;
                    } catch {
                        return [
                            restaurantId,
                            { pixKey: "", pixKeyType: "" },
                        ] as const;
                    }
                })
            );

            setRestaurantPhones(payload.ownerPhones || {});
            setRestaurantPixInfo(
                Object.fromEntries(
                    restaurantEntries.map(([restaurantId, details]) => [
                        restaurantId,
                        {
                            pixKey: details.pixKey,
                            pixKeyType: details.pixKeyType,
                        },
                    ])
                )
            );
            setManualAmounts({});
            setSelectedRestaurantIds(payload.payables.filter((item) => item.grossCents > 0).map((item) => item.restaurantId));
            setHistoryPage(1);
            setAutomationHistoryPage(1);
            setAccessState("allowed");
            setData(payload);
        } catch (caught) {
            setAccessState("allowed");
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Erro ao carregar repasses."
            );
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadDashboard();
    }, []);

    const payables = data?.payables || [];
    const history = data?.history || [];
    const failedHistory = history.filter((item) => item.status === "failed");
    const automationRuns = data?.automationRuns || [];
    const historyPageCount = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
    const currentHistoryPage = Math.min(historyPage, historyPageCount);
    const paginatedHistory = history.slice(
        (currentHistoryPage - 1) * HISTORY_PAGE_SIZE,
        currentHistoryPage * HISTORY_PAGE_SIZE
    );
    const automationHistoryPageCount = Math.max(
        1,
        Math.ceil(automationRuns.length / AUTOMATION_HISTORY_PAGE_SIZE)
    );
    const currentAutomationHistoryPage = Math.min(
        automationHistoryPage,
        automationHistoryPageCount
    );
    const paginatedAutomationRuns = automationRuns.slice(
        (currentAutomationHistoryPage - 1) * AUTOMATION_HISTORY_PAGE_SIZE,
        currentAutomationHistoryPage * AUTOMATION_HISTORY_PAGE_SIZE
    );
    const eligiblePayables = payables.filter((item) => item.grossCents > 0);
    const sendable = useMemo(
        () => data?.payables.filter((item) => item.canSend) || [],
        [data]
    );
    const selectedSendable = sendable.filter((item) => selectedRestaurantIds.includes(item.restaurantId));
    const missingPix = useMemo(
        () => data?.payables.filter((item) => item.grossCents > 0 && !item.pixKey) || [],
        [data]
    );
    const ambiguousPix = useMemo(
        () => data?.payables.filter((item) => item.grossCents > 0 && item.pixKey && !item.pixKeyType) || [],
        [data]
    );

    const getSendCents = (item: Payable) => {
        const manual = manualAmounts[item.restaurantId];
        if (manual === undefined) {
            return getNetCents(item, numericDiscount, onePercentNet);
        }
        return parseAmountInput(manual) ?? 0;
    };

    const hasInvalidManualAmount = (item: Payable) => {
        const manual = manualAmounts[item.restaurantId];
        if (manual === undefined) return false;
        const cents = parseAmountInput(manual);
        return cents === null || cents <= 0 || cents > item.grossCents;
    };
    const invalidManualAmounts = selectedSendable.some(hasInvalidManualAmount);

    const grossOwedCents = payables.reduce(
        (sum, item) => sum + item.grossCents,
        0
    );
    const payzuOwedCents = payables.reduce(
        (sum, item) => sum + item.payzuFeeCents,
        0
    );
    const owedDiscountCents = payables.reduce(
        (sum, item) =>
            sum + getDiscountCents(item, numericDiscount, onePercentNet),
        0
    );
    const netOwedCents = payables.reduce(
        (sum, item) => sum + getNetCents(item, numericDiscount, onePercentNet),
        0
    );

    const netSendableCents = selectedSendable.reduce(
        (sum, item) => sum + getSendCents(item),
        0
    );
    const confirmSendable = sendRestaurantId
        ? sendable.filter((item) => item.restaurantId === sendRestaurantId)
        : selectedSendable;
    const confirmNetSendableCents = confirmSendable.reduce(
        (sum, item) => sum + getSendCents(item),
        0
    );

    const handleAdjustToOnePercent = () => {
        setManualAmounts({});
        setOnePercentNet(true);
    };

    const handleCopyRestaurantWhatsapps = async () => {
        const numbers = payables
            .map((item) =>
                normalizeWhatsappNumber(restaurantPhones[item.restaurantId])
            )
            .filter(Boolean);

        await navigator.clipboard.writeText(numbers.join("\n"));
    };

    const handlePixTypeChange = async (
        restaurantId: string,
        pixKeyType: PixKeyType
    ) => {
        setSavingPixTypeId(restaurantId);
        setError("");

        try {
            const response = await fetch(`/api/restaurants/${restaurantId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ payment_info_type: pixKeyType }),
            });
            const payload = await response.json();

            if (!response.ok) {
                throw new Error(payload?.error || "Erro ao salvar tipo da chave PIX.");
            }

            setData((current) =>
                current
                    ? {
                          ...current,
                          payables: current.payables.map((item) =>
                              item.restaurantId === restaurantId
                                  ? {
                                        ...item,
                                        pixKeyType,
                                        pixKeyTypeStored: pixKeyType,
                                        canSend: Boolean(item.pixKey),
                                    }
                                  : item
                          ),
                      }
                    : current
            );
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Erro ao salvar tipo da chave PIX."
            );
        } finally {
            setSavingPixTypeId(null);
        }
    };

    const handlePayzuTransfer = async () => {
        setTransferringPayzu(true);
        setError("");
        setLastPayzuTransfer(null);

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session?.access_token) {
                setAccessState("signed-out");
                return;
            }

            const response = await fetch("/api/dev/payout", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${session.access_token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ action: "fund_asaas" }),
            });
            const payload = (await response.json()) as MercadoPagoFundingResult;
            if (!response.ok) {
                throw new Error(payload.error || "Falha ao transferir saldo Mercado Pago.");
            }

            setLastPayzuTransfer(payload);
            await loadDashboard();
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Falha ao transferir saldo Mercado Pago."
            );
        } finally {
            setTransferringPayzu(false);
        }
    };

    const handleSend = async () => {
        setSending(true);
        setError("");
        setLastResult(null);

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session?.access_token) {
                setAccessState("signed-out");
                return;
            }

            const response = await fetch("/api/dev/payout", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${session.access_token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    discountPercent: numericDiscount,
                    adjustToOnePercent: onePercentNet,
                    amounts: Object.fromEntries(
                        confirmSendable.map((item) => [
                            item.restaurantId,
                            getSendCents(item),
                        ])
                    ),
                    restaurantIds: confirmSendable.map((item) => item.restaurantId),
                    cutoffAt: data?.cutoffAt,
                }),
            });
            const payload = await response.json();
            if (!response.ok) {
                const blocked = Array.isArray(payload.blocked)
                    ? ` (${payload.blocked.map((item: any) => item.restaurantName).join(", ")})`
                    : "";
                throw new Error((payload.error || "Falha ao enviar repasses.") + blocked);
            }

            setLastResult(payload as SendResult);
            setConfirmOpen(false);
            setSendRestaurantId(null);
            await loadDashboard();
        } catch (caught) {
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Falha ao enviar repasses."
            );
        } finally {
            setSending(false);
        }
    };

    const handleRetryPayout = async (confirmedLaterPayout: boolean) => {
        if (!retryConfirmation || retryingPayoutId) return;
        const { payout } = retryConfirmation;
        setRetryingPayoutId(payout.id);
        setError("");
        setLastResult(null);

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();
            if (!session?.access_token) {
                setAccessState("signed-out");
                return;
            }

            const response = await fetch("/api/dev/payout", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${session.access_token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ retryPayoutId: payout.id, confirmedLaterPayout }),
            });
            const payload = await response.json();
            if (!response.ok) {
                if (payload.code === PAYOUT_RETRY_CONFIRMATION_REQUIRED) {
                    setRetryConfirmation({ payout, warnAboutLaterPayout: true });
                    return;
                }
                throw new Error(payload.error || "Falha ao reenviar repasse.");
            }

            setLastResult(payload as SendResult);
            setRetryConfirmation(null);
            await loadDashboard();
        } catch (caught) {
            setRetryConfirmation(null);
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Falha ao reenviar repasse."
            );
        } finally {
            setRetryingPayoutId(null);
        }
    };

    if (accessState === "checking" || (loading && !data)) {
        return (
            <PageLoader />
        );
    }

    if (accessState === "signed-out") {
        return (
            <CenteredMessage
                title="Faça login primeiro"
                description={`Entre com ${ALLOWED_DEV_EMAIL} para acessar esta página.`}
                actionLabel="Ir para o login"
                onAction={() => router.push("/restaurante/login")}
            />
        );
    }

    if (accessState === "forbidden") {
        return (
            <CenteredMessage
                title="Acesso negado"
                description={`Esta página é restrita a ${ALLOWED_DEV_EMAIL}.`}
            />
        );
    }

    return (
        <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <h1 className="text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Repasses</h1>
                    <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Automação diária e envio manual via Asaas para as chaves PIX cadastradas dos restaurantes.
                    </p>
                </div>
                <Button
                    variant="secondary"
                    onClick={() => void loadDashboard()}
                    disabled={loading || sending || transferringPayzu}
                >
                    {loading ? "Atualizando..." : "Atualizar"}
                </Button>
            </div>

            {error && (
                <div className="rounded-xl panel-radius-card border panel-control-border border-red-200 bg-red-50 px-4 py-3 text-sm panel-type-sm font-medium text-red-700">
                    {error}
                </div>
            )}

            {lastResult && (
                <div className="rounded-xl panel-radius-card border panel-control-border border-green-200 bg-green-50 px-4 py-3 text-sm panel-type-sm text-green-900">
                    <b>Último envio:</b> {lastResult.paidCount} concluído(s), {lastResult.processingCount} processando, {lastResult.failedCount} falhou(aram).
                </div>
            )}

            {lastPayzuTransfer && (
                <div className="rounded-xl panel-radius-card border panel-control-border border-green-200 bg-green-50 px-4 py-3 text-sm panel-type-sm text-green-900">
                    {lastPayzuTransfer.skipped
                        ? "O saldo atual do Asaas já cobre os repasses pendentes."
                        : `Transferidos ${money(lastPayzuTransfer.amountCents || 0)} do Mercado Pago para o Asaas${lastPayzuTransfer.transactionStatus ? ` · ${lastPayzuTransfer.transactionStatus}` : ""}.`}
                </div>
            )}

            <Card>
                <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Histórico da automação diária</h2>
                <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Executa todos os dias às 12h. O Mercado Pago envia o valor que falta para os repasses ao Asaas. A transferência e o saldo são confirmados antes de pagar os restaurantes.
                </p>

                <div className={`mt-5 ${styles.fitLegacyTable}`}>
                    <table className="w-full text-left text-sm panel-type-sm">
                        <thead className="border-b border-gray-100 panel-border-standard text-xs panel-type-xs uppercase text-gray-400">
                            <tr>
                                <th className="px-3 py-3.5">Data</th>
                                <th className="px-3 py-3.5">Transferir saldo</th>
                                <th className="px-3 py-3.5">Ajustar p/ 1% líquido</th>
                                <th className="px-3 py-3.5">Comparação</th>
                                <th className="px-3 py-3.5">Enviar p/ todos</th>
                                <th className="px-3 py-3.5 text-right">Bruto</th>
                                <th className="px-3 py-3.5 text-right">Gateway</th>
                                <th className="px-3 py-3.5 text-right">Desconto</th>
                                <th className="px-3 py-3.5 text-right">Lucro líquido</th>
                                <th className="px-3 py-3.5">Erro</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {paginatedAutomationRuns.map((run) => {
                                const comparisonSafe = run.comparison_step_status === "completed";
                                const asaasDifferenceCents =
                                    run.asaas_balance_before_payout_cents != null &&
                                    run.payout_cents != null
                                        ? run.asaas_balance_before_payout_cents - run.payout_cents
                                        : null;
                                const transferDifferenceCents =
                                    run.transferred_cents != null && run.payout_cents != null
                                        ? run.transferred_cents - run.payout_cents
                                        : null;
                                const finalProfitCents =
                                    run.status === "completed"
                                        ? run.discount_cents
                                        : run.status === "partial"
                                          ? run.paid_profit_cents
                                          : null;

                                return (
                                    <tr key={run.id}>
                                        <td data-label="Data" className="whitespace-nowrap px-3 py-3.5 align-top">
                                            <div className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">{runDate(run.run_date)}</div>
                                            <div className="mt-2"><StatusBadge status={run.status} /></div>
                                        </td>
                                        <td data-label="Transferir saldo" className="px-3 py-3.5 align-top">
                                            <StatusBadge status={run.payzu_step_status} />
                                            <div className="mt-2 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                {run.transferred_cents == null ? "—" : money(run.transferred_cents)}
                                            </div>
                                            {run.payzu_balance_before_cents != null && (
                                                <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    Saldo {money(run.payzu_balance_before_cents)} · Reserva {money(run.payzu_reserve_cents || 0)}
                                                </div>
                                            )}
                                            {run.payzu_transaction_status && (
                                                <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">Gateway: {run.payzu_transaction_status}</div>
                                            )}
                                        </td>
                                        <td data-label="Ajustar p/ 1% líquido" className="px-3 py-3.5 align-top">
                                            <StatusBadge status={run.adjustment_step_status} />
                                            <div className="mt-2 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                {run.payout_cents == null ? "—" : money(run.payout_cents)} para enviar
                                            </div>
                                        </td>
                                        <td data-label="Comparação" className="px-3 py-3.5 align-top">
                                            <StatusBadge status={run.comparison_step_status} />
                                            {asaasDifferenceCents == null ? (
                                                <>
                                                    <div className={`mt-2 font-semibold panel-weight-medium ${comparisonSafe ? "text-green-700" : "text-gray-900 panel-text-primary"}`}>
                                                        {run.difference_cents == null
                                                            ? "—"
                                                            : `${money(run.difference_cents)} · ${comparisonSafe ? "Dentro da faixa" : "Fora da faixa"}`}
                                                    </div>
                                                    <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">Transferido − Enviar</div>
                                                </>
                                            ) : (
                                                <>
                                                    <div className={`mt-2 font-semibold panel-weight-medium ${comparisonSafe ? "text-green-700" : "text-gray-900 panel-text-primary"}`}>
                                                        {money(asaasDifferenceCents)} · {comparisonSafe ? "Saldo suficiente" : "Saldo insuficiente"}
                                                    </div>
                                                    <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">Saldo Asaas − Enviar</div>
                                                    {transferDifferenceCents != null && (
                                                        <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                            Transferido − Enviar: {money(transferDifferenceCents)}
                                                        </div>
                                                    )}
                                                </>
                                            )}
                                        </td>
                                        <td data-label="Enviar p/ todos" className="px-3 py-3.5 align-top">
                                            <StatusBadge status={run.payout_step_status} />
                                            <div className="mt-2 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                {run.payout_cents == null ? "—" : money(run.payout_cents)} · {run.restaurant_count} restaurante(s)
                                            </div>
                                            <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                {run.paid_count} pagos · {run.processing_count} processando · {run.failed_count} falhas
                                            </div>
                                            {run.asaas_balance_before_payout_cents != null && (
                                                <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                    Saldo Asaas: {money(run.asaas_balance_before_payout_cents)}
                                                </div>
                                            )}
                                        </td>
                                        <td data-label="Bruto" className="whitespace-nowrap px-3 py-3.5 text-right align-top">
                                            {run.gross_cents == null ? "—" : money(run.gross_cents)}
                                        </td>
                                        <td data-label="Gateway" className="whitespace-nowrap px-3 py-3.5 text-right align-top text-gray-500 panel-text-secondary">
                                            {run.payzu_fee_cents == null ? "—" : money(run.payzu_fee_cents)}
                                        </td>
                                        <td data-label="Desconto" className="whitespace-nowrap px-3 py-3.5 text-right align-top text-gray-500 panel-text-secondary">
                                            {run.discount_cents == null ? "—" : money(run.discount_cents)}
                                        </td>
                                        <td data-label="Lucro líquido" className={`whitespace-nowrap px-3 py-3.5 text-right align-top font-bold panel-weight-medium ${
                                            (finalProfitCents || 0) >= 0 ? "text-green-700" : "text-red-700"
                                        }`}>
                                            {finalProfitCents == null ? "—" : money(finalProfitCents)}
                                        </td>
                                        <td data-label="Erro" className="max-w-72 px-3 py-3.5 align-top text-xs panel-type-xs text-red-700">
                                            {run.error_message || "—"}
                                        </td>
                                    </tr>
                                );
                            })}
                            {automationRuns.length === 0 && (
                                <tr>
                                    <td colSpan={10} className="px-3 py-10 text-center text-gray-400">
                                        Nenhuma execução automática registrada.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {automationHistoryPageCount > 1 && (
                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={() =>
                                setAutomationHistoryPage((page) => Math.max(1, page - 1))
                            }
                            disabled={currentAutomationHistoryPage === 1}
                            className="h-9 cursor-pointer rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-40"
                        >
                            Anterior
                        </button>
                        {Array.from(
                            { length: automationHistoryPageCount },
                            (_, index) => index + 1
                        ).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setAutomationHistoryPage(page)}
                                className={`h-9 min-w-9 cursor-pointer rounded-lg panel-radius-card border panel-control-border px-3 text-sm panel-type-sm font-semibold panel-weight-medium transition ${
                                    page === currentAutomationHistoryPage
                                        ? "border-brand bg-brand panel-primary-action text-white"
                                        : "border-gray-200 panel-border-standard text-gray-600 panel-text-secondary hover:bg-gray-50"
                                }`}
                            >
                                {page}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() =>
                                setAutomationHistoryPage((page) =>
                                    Math.min(automationHistoryPageCount, page + 1)
                                )
                            }
                            disabled={
                                currentAutomationHistoryPage === automationHistoryPageCount
                            }
                            className="h-9 cursor-pointer rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-40"
                        >
                            Próxima
                        </button>
                    </div>
                )}
            </Card>

            <div className="grid gap-4 md:grid-cols-3">
                <MetricCard
                    label="Saldo no Asaas"
                    value={
                        data?.asaasBalanceCents == null
                            ? data?.asaasConfigured
                                ? "Indisponível"
                                : "Não configurado"
                            : money(data.asaasBalanceCents)
                    }
                    detail={data?.asaasError || undefined}
                />
                <MetricCard
                    label="Total que devo aos restaurantes"
                    value={money(netOwedCents)}
                    detail={`${money(grossOwedCents)} bruto · Gateway ${money(payzuOwedCents)} · Desconto ${money(owedDiscountCents)} · ${onePercentNet ? "1%" : `${numericDiscount.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%`} total`}
                />
                <MetricCard
                    label="Restaurantes com valor a receber"
                    value={String(payables.length)}
                    detail={`${sendable.length} prontos · ${missingPix.length} sem PIX · ${ambiguousPix.length} com tipo pendente · ${payables.filter((item) => item.grossCents === 0).length} aguardando 1h30`}
                />
            </div>

            <Card>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Saldo Mercado Pago → Asaas</h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Transfere do Mercado Pago para o Asaas o valor necessário para cobrir os repasses pendentes (mínimo de R$ 1,00).
                        </p>
                    </div>
                    <Button
                        onClick={() => void handlePayzuTransfer()}
                        loading={transferringPayzu}
                        disabled={transferringPayzu || sending}
                        className="min-w-52"
                    >
                        Transferir saldo
                    </Button>
                </div>
            </Card>

            <Card>
                <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                    <div className="max-w-2xl">
                        <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Enviar repasses</h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            O botão só envia quando você confirmar. Um repasse só entra no histórico do restaurante após ser confirmado pelo Asaas.
                        </p>
                    </div>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                        <label className="block">
                            <span className="mb-1 block text-xs panel-type-xs font-semibold panel-weight-medium text-gray-600 panel-text-secondary">Desconto (%)</span>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={discountPercent}
                                onChange={(event) => {
                                    setManualAmounts({});
                                    setOnePercentNet(false);
                                    setDiscountPercent(event.target.value);
                                }}
                                className="h-10 w-32 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-3 text-sm panel-type-sm font-semibold panel-weight-medium outline-none transition focus:border-brand"
                            />
                        </label>
                        <Button
                            variant="secondary"
                            onClick={handleAdjustToOnePercent}
                            disabled={sendable.length === 0}
                        >
                            {onePercentNet
                                ? "1% líquido aplicado"
                                : "Ajustar p/ 1% líquido"}
                        </Button>
                        <Button
                            onClick={() => {
                                setSendRestaurantId(null);
                                setConfirmOpen(true);
                            }}
                            disabled={
                                sending ||
                                transferringPayzu ||
                                !data?.asaasConfigured ||
                                selectedSendable.length === 0 ||
                                invalidManualAmounts ||
                                (!onePercentNet &&
                                    (numericDiscount < 0 || numericDiscount > 100))
                            }
                            className="min-w-52 bg-green-600 text-white hover:opacity-90 disabled:opacity-40"
                        >
                            Enviar selecionados — {money(netSendableCents)}
                        </Button>
                    </div>
                </div>

                {!data?.asaasConfigured && (
                    <div className="mt-5 rounded-lg panel-radius-card border panel-control-border border-amber-200 bg-amber-50 px-4 py-3 text-sm panel-type-sm text-amber-900">
                        Configure <b>ASAAS_API_KEY</b> no ambiente antes de enviar.
                    </div>
                )}

                {ambiguousPix.length > 0 && (
                    <div className="mt-5 rounded-lg panel-radius-card border panel-control-border border-amber-200 bg-amber-50 px-4 py-3 text-sm panel-type-sm text-amber-900">
                        Será ignorado neste envio até definir o tipo da chave PIX: {ambiguousPix.map((item) => item.restaurantName).join(", ")}.
                    </div>
                )}

                {invalidManualAmounts && (
                    <div className="mt-5 rounded-lg panel-radius-card border panel-control-border border-red-200 bg-red-50 px-4 py-3 text-sm panel-type-sm text-red-700">
                        O valor manual deve ser maior que R$ 0,00 e não pode ultrapassar o bruto do restaurante.
                    </div>
                )}
            </Card>

            <Card>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Valores por restaurante</h2>
                        <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                            Pedidos PIX Online com pelo menos 1h30 de margem podem ser repassados. Selecione os restaurantes para o envio em lote.
                        </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                        <span className="text-sm panel-type-sm font-medium text-gray-500 panel-text-secondary">
                            {payables.length} restaurante(s)
                        </span>
                        <Button
                            variant="secondary"
                            onClick={() => void handleCopyRestaurantWhatsapps()}
                            disabled={
                                !payables.some((item) =>
                                    normalizeWhatsappNumber(
                                        restaurantPhones[item.restaurantId]
                                    )
                                )
                            }
                        >
                            Copiar WhatsApps
                        </Button>
                    </div>
                </div>

                <div className={`mt-5 ${styles.fitLegacyTable}`}>
                    <table className="w-full text-left text-sm panel-type-sm">
                        <thead className="border-b border-gray-100 panel-border-standard text-xs panel-type-xs uppercase text-gray-400">
                            <tr>
                                <th className="px-3 py-3.5" data-table-select-all>
                                    <input
                                        type="checkbox"
                                        aria-label="Selecionar todos os restaurantes elegíveis"
                                        checked={eligiblePayables.length > 0 && eligiblePayables.every((item) => selectedRestaurantIds.includes(item.restaurantId))}
                                        disabled={eligiblePayables.length === 0}
                                        onChange={(event) => setSelectedRestaurantIds(event.target.checked ? eligiblePayables.map((item) => item.restaurantId) : [])}
                                        className="h-4 w-4 cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-40"
                                    />
                                </th>
                                <th className="px-3 py-3.5">Restaurante</th>
                                <th className="px-3 py-3.5">Telefone</th>
                                <th className="px-3 py-3.5">PIX</th>
                                <th className="px-3 py-3.5 text-right">Bruto</th>
                                <th className="px-3 py-3.5 text-right">Gateway</th>
                                <th className="px-3 py-3.5 text-right">Desconto</th>
                                <th className="px-3 py-3.5 text-right">Enviar</th>
                                <th className="px-3 py-3.5 text-right">Ação</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {payables.map((item) => {
                                const discountCents = getDiscountCents(
                                    item,
                                    numericDiscount,
                                    onePercentNet
                                );
                                const calculatedNet = getNetCents(
                                    item,
                                    numericDiscount,
                                    onePercentNet
                                );
                                return (
                                    <Fragment key={item.restaurantId}>
                                        {item.grossCents > 0 && (
                                    <tr>
                                        <td data-label="Selecionar" className="px-3 py-3.5">
                                            <input
                                                type="checkbox"
                                                aria-label={`Selecionar ${item.restaurantName}`}
                                                checked={selectedRestaurantIds.includes(item.restaurantId)}
                                                disabled={item.grossCents <= 0}
                                                onChange={(event) => setSelectedRestaurantIds((current) =>
                                                    event.target.checked
                                                        ? [...current, item.restaurantId]
                                                        : current.filter((id) => id !== item.restaurantId)
                                                )}
                                                className="h-4 w-4 cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-40"
                                            />
                                        </td>
                                        <td data-label="Restaurante" className="px-3 py-3.5 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                            {item.restaurantName}
                                        </td>
                                        <td data-label="Telefone" className="px-3 py-3.5 text-gray-500 panel-text-secondary">
                                            {formatPhone(restaurantPhones[item.restaurantId]) || "—"}
                                        </td>
                                        <td data-label="PIX" className="px-3 py-3.5 text-gray-500 panel-text-secondary">
                                            {item.pixKey ? (
                                                item.pixKeyType ? (
                                                    <span>
                                                        {item.pixKeyType} · {item.pixKey}
                                                    </span>
                                                ) : (
                                                    <div className="flex min-w-0 flex-col gap-2">
                                                        <span className="break-all text-amber-700">
                                                            Tipo pendente · {item.pixKey}
                                                        </span>
                                                        <Dropdown
                                                            aria-label={`Tipo da chave PIX de ${item.restaurantName}`}
                                                            options={PIX_KEY_TYPE_OPTIONS}
                                                            value=""
                                                            disabled={savingPixTypeId === item.restaurantId}
                                                            onChange={(event) => {
                                                                const value = event.target.value as PixKeyType;
                                                                if (value) {
                                                                    void handlePixTypeChange(item.restaurantId, value);
                                                                }
                                                            }}
                                                            className="py-2 text-sm panel-type-sm"
                                                        />
                                                    </div>
                                                )
                                            ) : (
                                                <span className="text-amber-700">Não cadastrado</span>
                                            )}
                                        </td>
                                        <td data-label="Bruto" className="px-3 py-3.5 text-right">{money(item.grossCents)}</td>
                                        <td data-label="Gateway" className="px-3 py-3.5 text-right text-gray-500 panel-text-secondary">{money(item.payzuFeeCents)}</td>
                                        <td data-label="Desconto" className="px-3 py-3.5 text-right text-gray-500 panel-text-secondary">
                                            {money(discountCents)}
                                        </td>
                                        <td data-label="Enviar" className="px-3 py-3.5 text-right font-bold panel-weight-medium">
                                            {item.canSend ? (
                                                <div className="ml-auto flex w-full max-w-32 items-center rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white px-2 focus-within:border-brand">
                                                    <span className="mr-1 text-xs panel-type-xs font-medium text-gray-400">R$</span>
                                                    <input
                                                        type="text"
                                                        inputMode="decimal"
                                                        value={
                                                            manualAmounts[item.restaurantId] ??
                                                            amountInput(calculatedNet)
                                                        }
                                                        onChange={(event) =>
                                                            setManualAmounts((current) => ({
                                                                ...current,
                                                                [item.restaurantId]: event.target.value,
                                                            }))
                                                        }
                                                        className="h-9 w-full bg-transparent text-right font-bold panel-weight-medium outline-none"
                                                        aria-label={`Valor a enviar para ${item.restaurantName}`}
                                                    />
                                                </div>
                                            ) : (
                                                "—"
                                            )}
                                        </td>
                                        <td data-label="Ação" className="px-3 py-3.5 text-right">
                                            {item.canSend ? (
                                                <Button
                                                    variant="secondary"
                                                    disabled={
                                                        sending ||
                                                        transferringPayzu ||
                                                        !data?.asaasConfigured ||
                                                        hasInvalidManualAmount(item) ||
                                                        (!onePercentNet &&
                                                            (numericDiscount < 0 ||
                                                                numericDiscount > 100))
                                                    }
                                                    onClick={() => {
                                                        setSendRestaurantId(item.restaurantId);
                                                        setConfirmOpen(true);
                                                    }}
                                                    className="px-3 py-1.5 text-xs panel-type-xs"
                                                >
                                                    Enviar
                                                </Button>
                                            ) : (
                                                "—"
                                            )}
                                        </td>
                                    </tr>
                                        )}
                                        {item.waitingGrossCents > 0 && (
                                            <tr className="bg-amber-50/40">
                                                <td data-label="Selecionar" className="px-3 py-3.5">
                                                    <input
                                                        type="checkbox"
                                                        aria-label={`Aguardando margem de 1h30: ${item.restaurantName}`}
                                                        checked={false}
                                                        disabled
                                                        className="h-4 w-4 accent-brand opacity-40"
                                                    />
                                                </td>
                                                <td data-label="Restaurante" className="px-3 py-3.5 font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                    {item.restaurantName}
                                                    <p className="mt-1 text-xs panel-type-xs font-normal text-amber-700">
                                                        Aguardando 1h30
                                                        {item.nextEligibleAt && ` · até ${new Date(item.nextEligibleAt).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}`}
                                                    </p>
                                                </td>
                                                <td data-label="Telefone" className="px-3 py-3.5 text-gray-500 panel-text-secondary">
                                                    {formatPhone(restaurantPhones[item.restaurantId]) || "—"}
                                                </td>
                                                <td data-label="PIX" className="px-3 py-3.5 text-gray-500 panel-text-secondary">
                                                    {item.pixKey
                                                        ? `${item.pixKeyType ? `${item.pixKeyType} · ` : ""}${item.pixKey}`
                                                        : "Não cadastrado"}
                                                </td>
                                                <td data-label="Bruto" className="px-3 py-3.5 text-right">{money(item.waitingGrossCents)}</td>
                                                <td data-label="Gateway" className="px-3 py-3.5 text-right text-gray-500 panel-text-secondary">—</td>
                                                <td data-label="Desconto" className="px-3 py-3.5 text-right text-gray-500 panel-text-secondary">—</td>
                                                <td data-label="Enviar" className="px-3 py-3.5 text-right font-bold panel-weight-medium">—</td>
                                                <td data-label="Ação" className="px-3 py-3.5 text-right">—</td>
                                            </tr>
                                        )}
                                    </Fragment>
                                );
                            })}
                            {payables.length === 0 && (
                                <tr>
                                    <td colSpan={9} className="px-3 py-10 text-center text-gray-400">
                                        Nada a repassar agora.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            <Card>
                <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Repasses com falha</h2>
                <div className={`mt-5 ${styles.fitLegacyTable}`}>
                    <table className="w-full text-left text-sm panel-type-sm">
                        <thead className="border-b border-gray-100 panel-border-standard text-xs panel-type-xs uppercase text-gray-400">
                            <tr>
                                <th className="px-3 py-3.5">Restaurante</th>
                                <th className="px-3 py-3.5">Data</th>
                                <th className="px-3 py-3.5">Telefone</th>
                                <th className="px-3 py-3.5">PIX atual</th>
                                <th className="px-3 py-3.5 text-right">Bruto</th>
                                <th className="px-3 py-3.5 text-right">Gateway</th>
                                <th className="px-3 py-3.5 text-right">Desconto</th>
                                <th className="px-3 py-3.5 text-right">Valor</th>
                                <th className="px-3 py-3.5 text-right">Ação</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {failedHistory.map((item) => {
                                const phone = restaurantPhones[item.restaurant_id];
                                const pixInfo = restaurantPixInfo[item.restaurant_id];
                                const pixLabel = pixInfo?.pixKey
                                    ? `${pixInfo.pixKeyType ? `${pixInfo.pixKeyType} · ` : ""}${pixInfo.pixKey}`
                                    : "—";
                                const effectiveDiscountCents =
                                    item.gross_cents == null
                                        ? item.discount_cents
                                        : item.gross_cents -
                                          item.amount_cents -
                                          (item.payzu_fee_cents ?? 0);

                                return (
                                    <tr key={item.id}>
                                        <td data-label="Restaurante"
                                            className="truncate whitespace-nowrap px-3 py-3.5 font-semibold panel-weight-medium text-gray-900 panel-text-primary"
                                            title={item.restaurant_name}
                                        >
                                            {item.restaurant_name}
                                        </td>
                                        <td data-label="Data" className="whitespace-nowrap px-3 py-3.5 text-gray-500 panel-text-secondary">
                                            {dateTime(item.created_at)}
                                        </td>
                                        <td data-label="Telefone" className="whitespace-nowrap px-3 py-3.5 text-gray-500 panel-text-secondary">
                                            {formatPhone(phone) || "—"}
                                        </td>
                                        <td data-label="PIX atual"
                                            className="truncate whitespace-nowrap px-3 py-3.5 text-gray-500 panel-text-secondary"
                                            title={pixLabel}
                                        >
                                            {pixLabel}
                                        </td>
                                        <td data-label="Bruto" className="whitespace-nowrap px-3 py-3.5 text-right">
                                            {item.gross_cents == null ? "—" : money(item.gross_cents)}
                                        </td>
                                        <td data-label="Gateway" className="whitespace-nowrap px-3 py-3.5 text-right text-gray-500 panel-text-secondary">
                                            {item.payzu_fee_cents == null
                                                ? "—"
                                                : money(item.payzu_fee_cents)}
                                        </td>
                                        <td data-label="Desconto" className="whitespace-nowrap px-3 py-3.5 text-right text-gray-500 panel-text-secondary">
                                            {effectiveDiscountCents == null
                                                ? "—"
                                                : money(effectiveDiscountCents)}
                                        </td>
                                        <td data-label="Valor" className="whitespace-nowrap px-3 py-3.5 text-right font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                            {money(item.amount_cents)}
                                        </td>
                                        <td data-label="Ação" className="whitespace-nowrap px-3 py-3.5 text-right">
                                            <Button
                                                variant="secondary"
                                                loading={retryingPayoutId === item.id}
                                                disabled={
                                                    Boolean(retryingPayoutId) ||
                                                    sending ||
                                                    transferringPayzu ||
                                                    !data?.asaasConfigured
                                                }
                                                onClick={() => setRetryConfirmation({ payout: item })}
                                                className="px-3 py-1.5 text-xs panel-type-xs"
                                            >
                                                Tentar novamente
                                            </Button>
                                        </td>
                                    </tr>
                                );
                            })}
                            {failedHistory.length === 0 && (
                                <tr>
                                    <td colSpan={9} className="px-3 py-10 text-center text-gray-400">
                                        Nenhum repasse com falha.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </Card>

            <Card>
                <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">Histórico de envios</h2>
                <div className={`mt-5 ${styles.fitLegacyTable}`}>
                    <table className="w-full text-left text-sm panel-type-sm">
                        <thead className="border-b border-gray-100 panel-border-standard text-xs panel-type-xs uppercase text-gray-400">
                            <tr>
                                <th className="px-3 py-3.5">Restaurante</th>
                                <th className="px-3 py-3.5">Data</th>
                                <th className="px-3 py-3.5">Telefone</th>
                                <th className="px-3 py-3.5">PIX</th>
                                <th className="px-3 py-3.5 text-right">Bruto</th>
                                <th className="px-3 py-3.5 text-right">Gateway</th>
                                <th className="px-3 py-3.5 text-right">Desconto</th>
                                <th className="px-3 py-3.5 text-right">Enviado</th>
                                <th className="px-3 py-3.5">Status</th>
                                <th className="px-3 py-3.5 text-right">Ação</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {paginatedHistory.map((item) => {
                                const phone = restaurantPhones[item.restaurant_id];
                                const whatsappNumber = normalizeWhatsappNumber(phone);
                                const pixInfo = restaurantPixInfo[item.restaurant_id];
                                const pixLabel = pixInfo?.pixKey
                                    ? `${pixInfo.pixKeyType ? `${pixInfo.pixKeyType} · ` : ""}${pixInfo.pixKey}`
                                    : "—";
                                const effectiveDiscountCents =
                                    item.gross_cents == null
                                        ? item.discount_cents
                                        : item.gross_cents -
                                          item.amount_cents -
                                          (item.payzu_fee_cents ?? 0);

                                return (
                                    <tr key={item.id}>
                                        <td data-label="Restaurante"
                                            className="truncate whitespace-nowrap px-3 py-3.5 font-semibold panel-weight-medium text-gray-900 panel-text-primary"
                                            title={item.restaurant_name}
                                        >
                                            {item.restaurant_name}
                                        </td>
                                        <td data-label="Data" className="truncate whitespace-nowrap px-3 py-3.5 text-gray-500 panel-text-secondary">
                                            {dateTime(item.created_at)}
                                        </td>
                                        <td data-label="Telefone"
                                            className="truncate whitespace-nowrap px-3 py-3.5 text-gray-500 panel-text-secondary"
                                            title={formatPhone(phone) || "—"}
                                        >
                                            {formatPhone(phone) || "—"}
                                        </td>
                                        <td data-label="PIX"
                                            className="truncate whitespace-nowrap px-3 py-3.5 text-gray-500 panel-text-secondary"
                                            title={pixLabel}
                                        >
                                            {pixLabel}
                                        </td>
                                        <td data-label="Bruto" className="whitespace-nowrap px-3 py-3.5 text-right">
                                            {item.gross_cents == null ? "—" : money(item.gross_cents)}
                                        </td>
                                        <td data-label="Gateway" className="whitespace-nowrap px-3 py-3.5 text-right text-gray-500 panel-text-secondary">
                                            {item.payzu_fee_cents == null ? "—" : money(item.payzu_fee_cents)}
                                        </td>
                                        <td data-label="Desconto" className="whitespace-nowrap px-3 py-3.5 text-right text-gray-500 panel-text-secondary">
                                            {effectiveDiscountCents == null
                                                ? "—"
                                                : money(effectiveDiscountCents)}
                                        </td>
                                        <td data-label="Enviado" className="whitespace-nowrap px-3 py-3.5 text-right font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                            {money(item.amount_cents)}
                                        </td>
                                        <td data-label="Status" className="whitespace-nowrap px-3 py-3.5">
                                            {item.status === "processing" ? (
                                                <span className="rounded-full bg-amber-50 px-2 py-1 text-xs panel-type-xs font-semibold panel-weight-medium text-amber-700">
                                                    Processando
                                                </span>
                                            ) : item.status === "paid" ? (
                                                <span className="rounded-full bg-green-50 px-2 py-1 text-xs panel-type-xs font-semibold panel-weight-medium text-green-700">
                                                    Pago
                                                </span>
                                            ) : (
                                                <span className="text-xs panel-type-xs font-semibold panel-weight-medium text-gray-500 panel-text-secondary">
                                                    {item.status}
                                                </span>
                                            )}
                                        </td>
                                        <td data-label="Ação" className="whitespace-nowrap px-3 py-3.5 text-right">
                                            <Button
                                                variant="secondary"
                                                disabled={!whatsappNumber}
                                                onClick={() => {
                                                    if (!whatsappNumber) return;
                                                    const message = `Repasse iMenu - ${item.restaurant_name}: ${whatsappMoney(item.amount_cents)}`;
                                                    window.open(
                                                        `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}`,
                                                        "_blank",
                                                        "noopener,noreferrer"
                                                    );
                                                }}
                                                className="px-3 py-1.5 text-xs panel-type-xs"
                                            >
                                                WhatsApp
                                            </Button>
                                        </td>
                                    </tr>
                                );
                            })}
                            {history.length === 0 && (
                                <tr>
                                    <td colSpan={10} className="px-3 py-10 text-center text-gray-400">
                                        Nenhum repasse registrado.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                {historyPageCount > 1 && (
                    <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setHistoryPage((page) => Math.max(1, page - 1))}
                            disabled={currentHistoryPage === 1}
                            className="h-9 cursor-pointer rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-40"
                        >
                            Anterior
                        </button>
                        {Array.from({ length: historyPageCount }, (_, index) => index + 1).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setHistoryPage(page)}
                                className={`h-9 min-w-9 cursor-pointer rounded-lg panel-radius-card border panel-control-border px-3 text-sm panel-type-sm font-semibold panel-weight-medium transition ${
                                    page === currentHistoryPage
                                        ? "border-brand bg-brand panel-primary-action text-white"
                                        : "border-gray-200 panel-border-standard text-gray-600 panel-text-secondary hover:bg-gray-50"
                                }`}
                            >
                                {page}
                            </button>
                        ))}
                        <button
                            type="button"
                            onClick={() =>
                                setHistoryPage((page) => Math.min(historyPageCount, page + 1))
                            }
                            disabled={currentHistoryPage === historyPageCount}
                            className="h-9 cursor-pointer rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard px-3 text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-40"
                        >
                            Próxima
                        </button>
                    </div>
                )}
            </Card>

            <PayoutRetryDialog
                payout={retryConfirmation?.payout}
                warnAboutLaterPayout={retryConfirmation?.warnAboutLaterPayout}
                busy={Boolean(retryingPayoutId)}
                onClose={() => setRetryConfirmation(null)}
                onConfirm={confirmed => void handleRetryPayout(confirmed)}
            />

            <Modal
                height={580}
                open={confirmOpen}
                onClose={() => {
                    if (!sending) {
                        setConfirmOpen(false);
                        setSendRestaurantId(null);
                    }
                }}
            >
                <div className="p-6 sm:p-7">
                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Confirmar envio</h2>
                    <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        {onePercentNet
                            ? `Serão enviados ${money(confirmNetSendableCents)} para ${confirmSendable.length} restaurante(s). Gateway + Desconto totalizam exatamente 1% do bruto de cada restaurante; valores editados manualmente são respeitados.`
                            : `Serão enviados ${money(confirmNetSendableCents)} para ${confirmSendable.length} restaurante(s). Gateway + Desconto totalizam ${numericDiscount.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}% do bruto; valores editados manualmente são respeitados.`}
                    </p>

                    <div className="mt-5 max-h-64 space-y-2 overflow-y-auto rounded-lg panel-radius-card border panel-control-border border-gray-100 panel-border-standard p-3">
                        {confirmSendable.map((item) => (
                            <div key={item.restaurantId} className="flex items-center justify-between gap-4 text-sm panel-type-sm">
                                <span className="truncate text-gray-600 panel-text-secondary">{item.restaurantName}</span>
                                <span className="shrink-0 font-semibold panel-weight-medium">
                                    {money(getSendCents(item))}
                                </span>
                            </div>
                        ))}
                    </div>

                    <div className="mt-6 flex justify-end gap-3">
                        <Button
                            variant="secondary"
                            disabled={sending}
                            onClick={() => {
                                setConfirmOpen(false);
                                setSendRestaurantId(null);
                            }}
                        >
                            Cancelar
                        </Button>
                        <Button
                            loading={sending}
                            disabled={sending}
                            onClick={() => void handleSend()}
                            className="bg-green-600 text-white hover:opacity-90"
                        >
                            Confirmar e enviar
                        </Button>
                    </div>
                </div>
            </Modal>
        </div>
    );
}

function MetricCard({
    label,
    value,
    detail,
}: {
    label: string;
    value: string;
    detail?: string;
}) {
    return (
        <Card>
            <div className="text-xs panel-type-xs font-semibold panel-weight-medium uppercase tracking-wide text-gray-400">{label}</div>
            <div className="mt-2 text-2xl panel-type-2xl font-bold panel-weight-medium text-gray-900 panel-text-primary">{value}</div>
            {detail && <div className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">{detail}</div>}
        </Card>
    );
}

function CenteredMessage({
    title,
    description,
    actionLabel,
    onAction,
}: {
    title: string;
    description?: string;
    actionLabel?: string;
    onAction?: () => void;
}) {
    return (
        <div className="flex min-h-[70vh] items-center justify-center px-4">
            <Card className="w-full max-w-md text-center">
                <h1 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">{title}</h1>
                {description && <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">{description}</p>}
                {actionLabel && onAction && (
                    <Button className="mt-5" onClick={onAction}>
                        {actionLabel}
                    </Button>
                )}
            </Card>
        </div>
    );
}
