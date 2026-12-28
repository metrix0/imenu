"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import {
    ArrowDown as LucideArrowDown, ArrowUp as LucideArrowUp, Download as LucideDownload,
    GripVertical as LucideGripVertical, Info as LucideInfo, RotateCcw as LucideRotateCcw,
} from "lucide-react";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
import ListLoader from "@/components/ui/ListLoader";
import { PanelIcon } from "@/components/ui/PanelIcon";
import SaveStatus from "@/components/ui/SaveStatus";
import Tooltip from "@/components/ui/Tooltip";
import { downloadReceipt } from "@/components/restaurant-owner/pedidos/MobilePrintButton";
import { supabase } from "@/lib/database/supabaseClient";
import {
    DEFAULT_MOBILE_PRINT, layoutMobileReceipt, parseMobilePrintSettings, RECEIPT_EXAMPLES, RECEIPT_SECTIONS,
    type MobilePrintSettings, type ReceiptSection, type ReceiptSize,
} from "@/lib/printer/mobileReceipt";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { useAutoSave } from "@/lib/utils/useAutoSave";

type Example = keyof typeof RECEIPT_EXAMPLES;
const paperOptions = [{ value: "58", label: "58 mm" }, { value: "80", label: "80 mm" }, { value: "a4", label: "A4" }];
const spacingOptions = [{ value: "compact", label: "Compacto" }, { value: "normal", label: "Normal" }, { value: "spacious", label: "Espaçado" }];
const exampleOptions = Object.keys(RECEIPT_EXAMPLES).map(key => ({ value: key, label: key }));
const sizeLabels = { normal: "Normal", large: "Grande", extra: "Extra grande" };
const sizeClasses = { normal: "text-[12px]", large: "text-[15px]", extra: "text-[18px]" };
const sizes = ["normal", "large", "extra"] as const;

function SizeControl<T extends ReceiptSize>({ label, value, options, onChange, visible = true }: {
    label: string; value: T; options: readonly T[]; onChange: (value: T) => void; visible?: boolean;
}) {
    return (
        <div role="group" aria-label={label} aria-hidden={!visible} inert={!visible}
            className={`inline-flex shrink-0 items-center gap-0.5 transition-opacity duration-200 motion-reduce:transition-none ${visible ? "opacity-100" : "opacity-0"}`}>
            {options.map(size => (
                <button key={size} type="button" title={sizeLabels[size]} aria-label={sizeLabels[size]} aria-pressed={size === value}
                    className={`grid h-8 w-8 cursor-pointer place-items-center rounded-md font-semibold focus-visible:outline-2 focus-visible:outline-[var(--im-action)] ${sizeClasses[size]} ${size === value ? "bg-[var(--im-menu-choice-bg,#fff1ea)] text-[var(--im-menu-link,#c43700)]" : "text-gray-500 panel-text-secondary hover:bg-gray-100"}`}
                    onClick={() => onChange(size)}>A</button>
            ))}
        </div>
    );
}

function ReceiptCheckbox({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
    return (
        <label className="inline-flex min-h-8 min-w-0 cursor-pointer items-center gap-2 text-sm panel-type-sm text-gray-800 panel-text-primary">
            <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer accent-brand" checked={checked} onChange={event => onChange(event.target.checked)} />
            {label}
        </label>
    );
}

function ReceiptPreview({ settings, className }: { settings: MobilePrintSettings; className: string }) {
    const [example, setExample] = useState<Example>("Entrega");
    const receipt = RECEIPT_EXAMPLES[example];
    const pages = useMemo(() => layoutMobileReceipt(receipt, settings), [receipt, settings]);
    const paper = paperOptions.find(option => option.value === settings.paper);
    const maxWidth = { "58": 272, "80": 320, a4: 360 }[settings.paper];
    return (
        <div className={className} data-mobile-receipt-preview>
            <div className="rounded-xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-3 sm:p-4">
                <div className="mb-3 grid grid-cols-[minmax(0,1fr)_106px] items-center gap-2">
                    <div className="min-w-0">
                        <h3 className="text-sm panel-type-sm font-semibold text-gray-900 panel-text-primary">Prévia da comanda</h3>
                        <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">{paper?.label}</p>
                    </div>
                    <Dropdown custom aria-label="Tipo de pedido de exemplo" value={example} options={exampleOptions}
                        onChange={event => setExample(event.target.value as Example)} />
                </div>
                <div role="region" aria-label="Páginas da comanda" tabIndex={0}
                    className="flex h-[var(--receipt-preview-height)] flex-col items-center gap-2 overflow-y-auto [--receipt-preview-height:clamp(240px,42svh,340px)] [scrollbar-gutter:stable_both-edges] lg:[--receipt-preview-height:400px]">
                    {pages.map((page, index) => (
                        <svg key={index} viewBox={`0 0 ${page.width} ${page.height}`} role="img"
                            aria-label={`Prévia da comanda, página ${index + 1}`}
                            className="h-auto shrink-0 rounded-sm border border-gray-200 bg-white shadow-sm"
                            style={{ width: `min(100%, ${maxWidth}px, calc((var(--receipt-preview-height) - 4px) * ${page.width / page.height}))` }}>
                            {page.lines.filter(line => line.text).map((line, lineIndex) => (
                                <text key={lineIndex} x={line.x} y={line.y} fontSize={line.size} fontWeight={line.bold ? 700 : 400}
                                    fontFamily="Courier New, monospace" fill="#111111" xmlSpace="preserve"
                                    textLength={line.textWidth} lengthAdjust="spacingAndGlyphs">{line.text}</text>
                            ))}
                        </svg>
                    ))}
                </div>
            </div>
            <Button type="button" variant="primary" className="mt-3 w-full" leftIcon={<PanelIcon icon={LucideDownload} />}
                onClick={() => downloadReceipt(receipt, settings, "comanda-teste.pdf")}>Baixar comanda de teste</Button>
        </div>
    );
}

function ReceiptEditor({ settings, onChange }: { settings: MobilePrintSettings; onChange: (next: MobilePrintSettings) => void }) {
    const footerId = useId();
    const [dropTarget, setDropTarget] = useState<ReceiptSection | null>(null);
    const [moveControls, setMoveControls] = useState<ReceiptSection | null>(null);
    const [announcement, setAnnouncement] = useState("");
    const list = useRef<HTMLOListElement>(null);
    const didDrop = useRef(false);
    const { layout } = settings;
    const update = <K extends keyof MobilePrintSettings>(key: K, value: MobilePrintSettings[K]) => onChange({ ...settings, [key]: value });
    const updateLayout = <K extends keyof typeof layout>(key: K, value: (typeof layout)[K]) => update("layout", { ...layout, [key]: value });

    const move = (section: ReceiptSection, targetIndex: number) => {
        const from = layout.sections.indexOf(section);
        if (targetIndex < 0 || targetIndex >= layout.sections.length || targetIndex === from) return;
        const sections = layout.sections.filter(entry => entry !== section);
        sections.splice(targetIndex, 0, section);
        updateLayout("sections", sections);
        setAnnouncement(`${RECEIPT_SECTIONS[section]} na posição ${targetIndex + 1} de ${sections.length}.`);
    };
    const targetAt = (event: PointerEvent<HTMLButtonElement>) => {
        const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-receipt-section]");
        return row?.parentElement === list.current ? row?.dataset.receiptSection as ReceiptSection : null;
    };
    const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
        if (!event.isPrimary || event.button !== 0) return;
        didDrop.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const finishDrag = (event: PointerEvent<HTMLButtonElement>, section: ReceiptSection) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const target = targetAt(event);
        setDropTarget(null);
        if (target && target !== section) {
            didDrop.current = true;
            setMoveControls(null);
            move(section, layout.sections.indexOf(target));
        }
    };

    const sectionCheckbox = (section: ReceiptSection, checked: boolean, onChange: (checked: boolean) => void) => (
        <ReceiptCheckbox label={RECEIPT_SECTIONS[section]} checked={checked} onChange={onChange} />
    );
    const sectionControls: Record<ReceiptSection, { heading: ReactNode; size?: ReactNode; details?: ReactNode }> = {
        orderNumber: {
            heading: sectionCheckbox("orderNumber", layout.showOrderNumber, checked => updateLayout("showOrderNumber", checked)),
            size: <SizeControl label="Tamanho do número do pedido" value={layout.orderSize} options={sizes}
                visible={layout.showOrderNumber} onChange={size => updateLayout("orderSize", size)} />,
        },
        customerName: { heading: sectionCheckbox("customerName", settings.showCustomerName, checked => update("showCustomerName", checked)) },
        customerPhone: { heading: sectionCheckbox("customerPhone", settings.showCustomerPhone, checked => update("showCustomerPhone", checked)) },
        address: { heading: sectionCheckbox("address", settings.showAddress, checked => update("showAddress", checked)) },
        items: {
            heading: <span className="text-sm panel-type-sm text-gray-800 panel-text-primary">{RECEIPT_SECTIONS.items}</span>,
            size: <SizeControl label="Tamanho dos itens" value={layout.itemSize} options={sizes} onChange={size => updateLayout("itemSize", size)} />,
            details: <div className="flex flex-wrap gap-x-4">
                <ReceiptCheckbox label="Preços" checked={settings.showItemPrices} onChange={checked => update("showItemPrices", checked)} />
                <ReceiptCheckbox label="Complementos" checked={layout.showSubitems} onChange={checked => updateLayout("showSubitems", checked)} />
                <ReceiptCheckbox label="Observações" checked={layout.showObservations} onChange={checked => updateLayout("showObservations", checked)} />
            </div>,
        },
        totals: {
            heading: sectionCheckbox("totals", settings.showTotals, checked => update("showTotals", checked)),
            size: <SizeControl label="Tamanho dos totais" value={layout.totalSize} options={sizes}
                visible={settings.showTotals} onChange={size => updateLayout("totalSize", size)} />,
        },
        payment: { heading: sectionCheckbox("payment", settings.showPayment, checked => update("showPayment", checked)) },
        footer: {
            heading: sectionCheckbox("footer", layout.showFooter, checked => updateLayout("showFooter", checked)),
            details: (
                <CollapsibleContent id={footerId} expanded={layout.showFooter}>
                    <div className="pb-1">
                        <Input aria-label="Texto no final da comanda" placeholder="Ex.: Obrigado pela preferência!" value={settings.footer} maxLength={120} onChange={event => update("footer", event.target.value)} />
                    </div>
                </CollapsibleContent>
            ),
        },
        orderTime: { heading: sectionCheckbox("orderTime", layout.showOrderTime, checked => updateLayout("showOrderTime", checked)) },
    };
    return (
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(260px,1fr)]">
            <ReceiptPreview settings={settings} className="min-w-0 lg:col-start-2 lg:row-start-1" />
            <div className="min-w-0 space-y-4 lg:col-start-1 lg:row-start-1">
                <div className="grid grid-cols-[minmax(0,1fr)_minmax(116px,0.7fr)] gap-3">
                    <Input label="Título da comanda" value={settings.title} maxLength={24} onChange={event => update("title", event.target.value)} />
                    <Dropdown custom label="Largura do papel" value={settings.paper} options={paperOptions}
                        onChange={event => update("paper", event.target.value as MobilePrintSettings["paper"])} />
                    <div className="min-w-0">
                        <p className="text-xs panel-type-xs font-medium leading-[18px] text-gray-900 panel-text-primary">Tamanho do texto</p>
                        <div className="mt-1.5 flex h-11 items-center">
                            <SizeControl label="Tamanho do texto" value={settings.textSize} options={["normal", "large"] as const} onChange={size => update("textSize", size)} />
                        </div>
                    </div>
                    <Dropdown custom label="Espaçamento" value={layout.spacing} options={spacingOptions}
                        onChange={event => updateLayout("spacing", event.target.value as typeof layout.spacing)} />
                </div>
                <div>
                    <h3 className="mb-2 text-sm panel-type-sm font-semibold text-gray-900 panel-text-primary">Conteúdo da comanda</h3>
                    <ol ref={list} className="space-y-1.5" aria-label="Ordem do conteúdo da comanda">
                        {layout.sections.map((section, index) => {
                            const { heading, size, details } = sectionControls[section];
                            return (
                                <li key={section} data-receipt-section={section}
                                    className={`rounded-lg border panel-control-border panel-border-standard px-2 py-1 ${dropTarget === section ? "!border-[var(--im-action)] bg-[var(--im-menu-choice-bg,#fff1ea)]" : "border-gray-200"}`}>
                                    <div className="flex min-h-9 items-center gap-1.5">
                                        <button type="button" aria-label={`Mover ${RECEIPT_SECTIONS[section]}`} title="Arraste para reordenar"
                                            aria-expanded={moveControls === section}
                                            className="grid h-9 w-8 shrink-0 touch-none cursor-grab place-items-center rounded-md text-gray-500 panel-text-secondary hover:bg-gray-100 active:cursor-grabbing"
                                            onPointerDown={startDrag}
                                            onPointerMove={event => {
                                                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                                                const target = targetAt(event);
                                                setDropTarget(target === section ? null : target);
                                            }}
                                            onPointerUp={event => finishDrag(event, section)}
                                            onLostPointerCapture={() => setDropTarget(null)}
                                            onClick={event => {
                                                if (event.detail && didDrop.current) { didDrop.current = false; return; }
                                                setMoveControls(moveControls === section ? null : section);
                                            }}
                                            onKeyDown={event => {
                                                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                                                event.preventDefault();
                                                move(section, index + (event.key === "ArrowUp" ? -1 : 1));
                                                requestAnimationFrame(() => list.current?.querySelector<HTMLButtonElement>(
                                                    `[data-receipt-section="${section}"] button`)?.focus({ preventScroll: true }));
                                            }}>
                                            <PanelIcon icon={LucideGripVertical} />
                                        </button>
                                        <div className="min-w-0 flex-1">{heading}</div>
                                        {size}
                                    </div>
                                    {details && <div className="ms-[38px]">{details}</div>}
                                    {moveControls === section && <div className="ms-[38px] flex flex-wrap gap-1.5 pb-1">
                                        <Button type="button" variant="secondary" disabled={index === 0}
                                            leftIcon={<PanelIcon icon={LucideArrowUp} />} onClick={() => move(section, index - 1)}>Subir</Button>
                                        <Button type="button" variant="secondary" disabled={index === layout.sections.length - 1}
                                            leftIcon={<PanelIcon icon={LucideArrowDown} />} onClick={() => move(section, index + 1)}>Descer</Button>
                                    </div>}
                                </li>
                            );
                        })}
                    </ol>
                    <p className="sr-only" role="status">{announcement}</p>
                </div>
                <Button type="button" variant="secondary" leftIcon={<PanelIcon icon={LucideRotateCcw} />}
                    onClick={() => {
                        setMoveControls(null);
                        onChange({ ...DEFAULT_MOBILE_PRINT, enabled: settings.enabled });
                    }}>Restaurar padrão</Button>
            </div>
        </div>
    );
}

export default function MobilePrintSettingsSection({ restaurantId }: { restaurantId: string }) {
    const [settings, setSettings] = useState(DEFAULT_MOBILE_PRINT);
    const [loaded, setLoaded] = useState(false);
    const [open, setOpen] = useState(false);
    const [loadError, setLoadError] = useState("");
    const save = useCallback(async (next: MobilePrintSettings) => {
        const { data, error } = await supabase.from("restaurants").update({ mobile_print_settings: next })
            .eq("id", restaurantId).select("id").single();
        if (error || !data) throw new Error("Não foi possível salvar a impressão pelo celular.");
        useCreationStore.getState().rememberMobilePrint({ restaurantId, settings: next, checkedAt: Date.now() });
    }, [restaurantId]);
    const autosave = useAutoSave(restaurantId, save);
    useEffect(() => {
        let active = true;
        const checkedAt = Date.now();
        void supabase.from("restaurants").select("mobile_print_settings").eq("id", restaurantId).single().then(({ data, error }) => {
            if (!active) return;
            if (error || !data) { setLoadError("Não foi possível carregar a impressão pelo celular."); return; }
            const settings = parseMobilePrintSettings(data.mobile_print_settings);
            useCreationStore.getState().rememberMobilePrint({ restaurantId, settings, checkedAt });
            setSettings(settings);
            setLoaded(true);
        });
        return () => { active = false; };
    }, [restaurantId]);
    const update = (next: MobilePrintSettings) => {
        setSettings(next);
        autosave.schedule(next);
    };
    return (
        <ConfigurationCard
            title="Modo Impressão pelo Celular"
            titleBadge={
                <span onClick={event => event.stopPropagation()}>
                    <Tooltip
                        text="A impressão pelo celular é manual e depende de um aplicativo compatível com sua impressora. Use este modo apenas se não tiver um computador Windows; o iMenu Impressora imprime automaticamente."
                        position="top" size="medium" showOnClick
                        parentClassName="inline-flex items-center self-center leading-none"
                    >
                        <Badge variant="notRecommended" className="gap-1 cursor-help">
                            Não recomendado
                            <PanelIcon icon={LucideInfo} className="text-[11px] leading-none text-yellow-700" />
                        </Badge>
                    </Tooltip>
                </span>
            }
            description="Baixe a comanda em PDF no pedido e abra o arquivo no aplicativo da sua impressora."
            checked={settings.enabled}
            onChange={enabled => {
                update({ ...settings, enabled });
                setOpen(enabled);
            }}
            disabled={!loaded}
            collapse={{ open, onOpenChange: setOpen, disabled: !settings.enabled }}
            footer={<>
                {!loaded && !loadError && <ListLoader lines={2} />}
                {loadError && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-700">{loadError}</p>}
                {autosave.error && <p role="alert" className="mt-2 text-sm panel-type-sm text-red-700">{autosave.error} <button type="button" className="underline" onClick={autosave.retry}>Tentar novamente</button></p>}
                <SaveStatus status={autosave.status} />
            </>}
        >
            {settings.enabled && <ReceiptEditor settings={settings} onChange={update} />}
        </ConfigurationCard>
    );
}
