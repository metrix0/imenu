"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import Image from "next/image";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import MobilePrintSettingsSection from "@/components/restaurant-owner/configuracoes/MobilePrintSettingsSection";
import SaveStatus, { PageHeader, PageSaveStatusProvider } from "@/components/ui/SaveStatus";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { useAutoSave } from "@/lib/utils/useAutoSave";

import { CircleCheck as LucideCircleCheck, Download as LucideDownload } from "lucide-react";

type PrinterRelease = {
    version: string;
    updatedAt: string;
    downloadUrl: string;
};

const LEGACY_PRINTER_RELEASE: PrinterRelease = {
    version: "1.1.5 Legacy",
    updatedAt: "2026-09-13T15:39:13Z",
    downloadUrl: "/downloads/iMenu%20Impressora%20Legacy%20Setup%201.1.5.exe",
};

function isLegacyWindows() {
    return /Windows NT (6\.1|6\.2|6\.3)/.test(navigator.userAgent);
}

function formatUpdatedAt(value: string) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "-";
    }

    return new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Sao_Paulo",
    }).format(date);
}

export default function ImpressoraPage() {
    return <PageSaveStatusProvider><ImpressoraContent /></PageSaveStatusProvider>;
}

function ImpressoraContent() {
    const { restaurantId, setRestaurantId } = useCreationStore();
    const [printerSettings, setPrinterSettings] = useState<{
        restaurantId: string;
        enabled: boolean;
        automatic: boolean;
    } | null>(null);
    const [saving, setSaving] = useState(false);
    const [settingsChanged, setSettingsChanged] = useState(false);
    const savingRef = useRef(false);
    const [settingsError, setSettingsError] = useState("");
    const [release, setRelease] = useState<PrinterRelease | null>(null);
    const [legacyRelease, setLegacyRelease] = useState<PrinterRelease>(LEGACY_PRINTER_RELEASE);
    const [useLegacyRelease, setUseLegacyRelease] = useState(false);

    useEffect(() => {
        let cancelled = false;
        setPrinterSettings(null);
        setSettingsError("");
        setSettingsChanged(false);

        const loadSettings = async () => {
            try {
                const { data: { session } } = await supabase.auth.getSession();
                if (!session) throw new Error("Sessão expirada. Entre novamente.");

                let request = supabase
                    .from("restaurants")
                    .select("id, printer_enabled, printer_auto_print")
                    .eq("user_id", session.user.id);
                if (restaurantId) request = request.eq("id", restaurantId);
                const { data, error } = await request.single();
                if (error || !data) throw new Error("Não foi possível carregar a configuração da impressora.");
                if (cancelled) return;
                if (!restaurantId) setRestaurantId(data.id);
                setPrinterSettings({
                    restaurantId: data.id,
                    enabled: data.printer_enabled === true,
                    automatic: data.printer_auto_print !== false,
                });
            } catch (error) {
                if (!cancelled) setSettingsError(error instanceof Error ? error.message : "Erro ao carregar a impressora.");
            }
        };

        void loadSettings();
        return () => { cancelled = true; };
    }, [restaurantId, setRestaurantId]);

    const settingsReady = printerSettings !== null && printerSettings.restaurantId === restaurantId;
    const automaticSave = useAutoSave(restaurantId, async (automatic: boolean) => {
        if (!restaurantId) throw new Error("Selecione uma loja.");
        const { data, error } = await supabase.from("restaurants")
            .update({ printer_auto_print: automatic }).eq("id", restaurantId).select("id").single();
        if (error || !data) throw new Error("Não foi possível salvar a impressão automática.");
    });

    const savePrinterEnabled = async (enabled: boolean) => {
        if (!settingsReady || savingRef.current) return false;
        if (printerSettings.enabled === enabled) return true;
        const targetId = printerSettings.restaurantId;
        savingRef.current = true;
        setSettingsChanged(true);
        setSaving(true);
        setSettingsError("");
        try {
            const { data, error } = await supabase
                .from("restaurants")
                .update({ printer_enabled: enabled })
                .eq("id", targetId)
                .select("id, printer_enabled")
                .single();
            if (error || !data) throw new Error("Não foi possível salvar a configuração da impressora.");
            setPrinterSettings((current) => current?.restaurantId === targetId
                ? { ...current, enabled: data.printer_enabled === true }
                : current);
            return true;
        } catch (error) {
            setSettingsError(error instanceof Error ? error.message : "Erro ao salvar a impressora.");
            return false;
        } finally {
            savingRef.current = false;
            setSaving(false);
        }
    };

    const downloadPrinter = async (event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        const downloadUrl = event.currentTarget.href;
        if (!settingsReady || savingRef.current || !await savePrinterEnabled(true)) return;
        const link = document.createElement("a");
        link.href = downloadUrl;
        link.download = "";
        document.body.appendChild(link);
        link.click();
        link.remove();
    };

    useEffect(() => {
        setUseLegacyRelease(isLegacyWindows());

        fetch("/downloads/imenu-printer.json", { cache: "no-store" })
            .then((response) => {
                if (!response.ok) {
                    throw new Error("Falha ao carregar versão da impressora");
                }

                return response.json();
            })
            .then((data: PrinterRelease) => {
                if (data.version && data.updatedAt && data.downloadUrl) {
                    setRelease(data);
                }
            })
            .catch(() => {});

        fetch("/downloads/imenu-printer-legacy.json", { cache: "no-store" })
            .then((response) => {
                if (!response.ok) {
                    throw new Error("Falha ao carregar versão legacy da impressora");
                }

                return response.json();
            })
            .then((data: PrinterRelease) => {
                if (data.version && data.updatedAt && data.downloadUrl) {
                    setLegacyRelease(data);
                }
            })
            .catch(() => {});
    }, []);

    const selectedRelease = useLegacyRelease ? legacyRelease : release;

    return (
        <div className="mx-auto max-w-6xl px-4 pb-20 pt-8 sm:px-6">
            <div>
                <PageHeader title="iMenu Impressora" description="Envie os pedidos para a impressora da cozinha." className="mb-8">
                    <SaveStatus status={settingsChanged ? (settingsError ? "error" : saving ? "saving" : "saved") : "idle"} />
                    <SaveStatus status={automaticSave.status} />
                </PageHeader>

                <ConfigurationCard
                    title="Ativar iMenu Impressora"
                    checked={settingsReady && printerSettings.enabled}
                    onChange={(enabled) => { void savePrinterEnabled(enabled); }}
                    disabled={!settingsReady || saving}
                    description="Ative para enviar os pedidos ao iMenu Impressora. Ao baixar o aplicativo, esta opção é ativada automaticamente."
                    className="mb-6"
                />
                {settingsError && <p role="alert" className="mb-6 text-sm panel-type-sm text-red-700">{settingsError}</p>}

                {/* Main Card */}
                <div className="bg-white border panel-control-border border-gray-200 panel-border-standard rounded-2xl panel-radius-card shadow-sm panel-surface-shadow overflow-hidden">
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-0">
                        {/* Left */}
                        <div className="p-5 sm:p-8 lg:p-10 flex flex-col justify-center">
                            <h2 className="text-xl panel-type-xl sm:text-2xl font-extrabold panel-weight-medium text-gray-900 panel-text-primary mb-4">
                                Baixe o aplicativo de impressão
                            </h2>

                            <p className="text-gray-500 panel-text-secondary leading-relaxed mb-6">
                                Instale o programa no computador conectado à impressora do restaurante.
                                Depois, faça login e selecione a impressora.
                            </p>

                            <div className="space-y-3 mb-8">
                                <div className="flex items-start gap-3 text-gray-700">
                                    <PanelIcon icon={LucideCircleCheck} className="text-brand panel-accent mt-1 shrink-0" />
                                    <span>Compatível com Bluetooth, USB, Wi-Fi, rede e Ethernet</span>
                                </div>

                                <div className="flex items-start gap-3 text-gray-700">
                                    <PanelIcon icon={LucideCircleCheck} className="text-brand panel-accent mt-1 shrink-0" />
                                    <span>Computador e Laptop.</span>
                                </div>

                                <div className="flex items-start gap-3 text-gray-700">
                                    <PanelIcon icon={LucideCircleCheck} className="text-brand panel-accent mt-1 shrink-0" />
                                    <span>Impressão automática dos novos pedidos.</span>
                                </div>
                            </div>

                            <a
                                data-ui="button" data-variant="primary"
                                href={selectedRelease?.downloadUrl}
                                download
                                onClick={(event) => { void downloadPrinter(event); }}
                                aria-disabled={!selectedRelease || !settingsReady || saving}
                                className={`inline-flex w-full sm:w-fit items-center justify-center gap-2 bg-brand panel-primary-action text-white px-6 py-3 rounded-xl panel-radius-card font-semibold panel-weight-medium hover:bg-brand/90 transition ${
                                    selectedRelease && settingsReady && !saving ? "" : "pointer-events-none opacity-60"
                                }`}
                            >
                                <PanelIcon icon={LucideDownload} />
                                Baixar iMenu Impressora
                            </a>

                            <div className="mt-4 rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas px-4 py-3 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                                <div className="flex flex-wrap gap-x-5 gap-y-1">
                                    <span>
                                        <span className="font-semibold panel-weight-medium text-gray-800 panel-text-primary">Versão:</span>{" "}
                                        {selectedRelease?.version || ""}
                                    </span>
                                    <span>
                                        <span className="font-semibold panel-weight-medium text-gray-800 panel-text-primary">Atualizado em:</span>{" "}
                                        {selectedRelease ? formatUpdatedAt(selectedRelease.updatedAt) : ""}
                                    </span>
                                </div>
                            </div>

                            <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs panel-type-xs">
                                <p className="text-gray-400">
                                    {useLegacyRelease
                                        ? "Compatível com Windows 7, 8 e 8.1."
                                        : "Compatível com Windows 10 e 11."}
                                </p>
                                {!useLegacyRelease && (
                                    <a
                                        href={legacyRelease.downloadUrl}
                                        download
                                        onClick={(event) => { void downloadPrinter(event); }}
                                        aria-disabled={!settingsReady || saving}
                                        className={`w-fit font-medium text-brand panel-accent hover:underline ${settingsReady && !saving ? "" : "pointer-events-none opacity-60"}`}
                                    >
                                        Windows 7, 8 ou 8.1? Baixar versão compatível
                                    </a>
                                )}
                            </div>
                        </div>

                        {/* Right */}
                        <div className="bg-gray-50 panel-bg-canvas border-t lg:border-t-0 lg:border-l border-gray-100 panel-border-standard p-5 sm:p-8 lg:p-10 flex items-center justify-center">
                            <div className="relative w-full max-w-md aspect-[4/3] rounded-2xl panel-radius-card overflow-hidden border panel-control-border border-gray-200 panel-border-standard bg-white shadow-sm panel-surface-shadow">
                                <Image
                                    src="/images/printerpreview.png"
                                    alt="Prévia do sistema iMenu Impressora"
                                    fill
                                    className="object-cover"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {settingsReady && restaurantId && (
                    <div className="mt-6">
                        <MobilePrintSettingsSection key={restaurantId} restaurantId={restaurantId} />
                    </div>
                )}
                <ConfigurationCard
                    title="Imprimir automaticamente"
                    checked={printerSettings?.automatic ?? true}
                    disabled={!settingsReady}
                    description="Ao desativar, os pedidos ficam na fila até você imprimi-los no aplicativo."
                    onChange={(automatic) => {
                        if (!settingsReady) return;
                        setPrinterSettings({ ...printerSettings, automatic });
                        automaticSave.schedule(automatic);
                    }}
                    className="mt-6"
                />
                {automaticSave.error && <p role="alert" className="mt-3 text-sm panel-type-sm text-red-700">{automaticSave.error} <button type="button" className="underline" onClick={automaticSave.retry}>Tentar novamente</button></p>}
            </div>
        </div>
    );
}
