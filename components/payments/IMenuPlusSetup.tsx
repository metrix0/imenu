"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import Image from "next/image";
import {
    ArrowLeft, ArrowRight, CalendarClock, PackageCheck, TriangleAlert,
    Star, ShoppingCart, TrendingUp, UserRoundCheck,
} from "lucide-react";

import { SupportWhatsappBadge } from "@/components/common/SupportButton";
import Card from "@/components/ui/Card";
import { PanelIcon } from "@/components/ui/PanelIcon";
import MenuAppearanceCard from "@/components/restaurant-owner/loja/MenuAppearanceCard";
import type { StoreProfilePreview } from "@/components/restaurant-owner/loja/StoreProfileManager";
import WarningBox from "@/components/ui/WarningBox";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import PanelAppearance from "@/components/ui/PanelAppearance";
import { formatPhone, saveResponsiblePhone } from "@/components/restaurant-owner/loja/StoreWhatsappField";
import { localContactPhone, matchingContactPhones } from "@/lib/utils/contactPhones";
import ListLoader from "@/components/ui/ListLoader";
import ModalFlowStep from "@/components/ui/ModalFlowStep";
import SaveStatus from "@/components/ui/SaveStatus";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES, IA_PLUS_WHATSAPP_ORDERING, IA_PLUS_MENU_ORDERING } from "@/lib/addons/products";
import { DEFAULT_MENU_BRAND_COLOR, normalizeMenuBrandColor } from "@/lib/menu/brandColor";
import { confirmPlusFeatureTrial, crmRequest } from "@/lib/api/crm";
import { supabase } from "@/lib/database/supabaseClient";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { AUTOMATION_KINDS, AUTOMATION_LABELS, type AutomationKind, type AutomationSettings } from "@/lib/services/crmRules";
import { createPlusSetupTracker, type SetupExit, type SetupStage } from "@/lib/analytics/plusSetup";
import { useAutoSave } from "@/lib/utils/useAutoSave";

const CHECKOUT_STEPS = [
    { id: "welcome", title: "Obrigado pela compra!", description: "Seu iMenu Plus está ativo! Configure seus novos recursos em poucos passos." },
    { id: "marketing", title: "Marketing WhatsApp", description: "Você pode personalizar as mensagens na aba Marketing." },
    { id: "bot", title: "Robô WhatsApp", description: "Escolha como o robô pode ajudar no atendimento aos seus clientes." },
    { id: "menu", title: "Seu cardápio", description: "Configure a aparência e as recomendações de produtos." },
    { id: "explore", title: "Explore seu iMenu Plus", description: "Conheça estes recursos e muito mais..." },
] as const;
const FINAL_STEP = CHECKOUT_STEPS.length - 1;

const PHONE_STEP = {
    title: "Onde receber os avisos?",
    description: "Os avisos importantes do iMenu vão para o WhatsApp da loja. Use seu número pessoal para não perder essas mensagens entre os pedidos.",
};
type Step = number | "phone";

const SETTINGS = [
    { key: "habit", title: AUTOMATION_LABELS.habit, description: "Lembre o cliente de pedir no horário em que ele costuma comprar.", icon: CalendarClock, step: 1 },
    { key: "reactivation", title: AUTOMATION_LABELS.reactivation, description: "Convide clientes que estão há um tempo sem pedir a voltar.", icon: UserRoundCheck, step: 1 },
    { key: "cart", title: AUTOMATION_LABELS.cart, description: "Incentive clientes a finalizar pedidos deixados no carrinho.", icon: ShoppingCart, step: 1 },
    { key: "loyalty", title: AUTOMATION_LABELS.loyalty, description: "Avise clientes antes de selos ou recompensas expirarem.", icon: Star, step: 1 },
    { key: "aiEnabled", title: IA_PLUS_WHATSAPP_ORDERING.title, description: IA_PLUS_WHATSAPP_ORDERING.description, icon: IA_PLUS_WHATSAPP_ORDERING.icon, step: 2 },
    { key: "orderNotificationsEnabled", title: "Atualizações de pedidos", description: "Avise quando o pedido estiver pronto ou sair para entrega.", icon: PackageCheck, step: 2 },
    { key: "upsell", title: "Upsell Automático", description: "Sugira itens complementares no carrinho.", icon: TrendingUp, step: 3 },
    { key: "menuOrdering", title: IA_PLUS_MENU_ORDERING.title, description: IA_PLUS_MENU_ORDERING.description, icon: IA_PLUS_MENU_ORDERING.icon, step: 3 },
] as const;

const EXPLORE_GROUPS = [
    { title: "Vendas", features: [
        { id: "assistant", title: "Assistente IA", description: "Melhore seu cardápio e crie imagens." },
        { id: "sales", title: "Vendas IA", description: "Analise vendas e aplique sugestões." },
    ] },
    { title: "Cardápio", features: [
        { id: "menu_media", title: "Fotos e vídeos", description: "Até três mídias por produto." },
        { id: "menu_pdf", title: "Cardápio em PDF", description: "Baixe e compartilhe seu cardápio." },
    ] },
    { title: "Gestão", features: [
        { id: "nfce", title: "Notas fiscais", description: "Configure a emissão automática." },
        { id: "orders_export", title: "Planilha de pedidos", description: "Exporte pedidos pelo Analytics." },
    ] },
] as const;
const PLUS_FEATURES = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES];

type SettingKey = typeof SETTINGS[number]["key"];
type Values = Record<SettingKey, boolean> & { darkMenu: boolean; brandColor: string };
const SAVE_KEYS = [...SETTINGS.map(({ key }) => key), "darkMenu", "brandColor"] as const;
type MarketingReview = {
    choices: Pick<Values, AutomationKind>;
    unconfigured: AutomationKind[];
};
type Setup = { sharedPhone: string; values: Values; connected: boolean; marketingReview: MarketingReview | null; profile: StoreProfilePreview; menuOrderingConfigured: boolean };

function isMarketingSetting(key: SettingKey): key is AutomationKind {
    return AUTOMATION_KINDS.some((kind) => kind === key);
}

async function loadSetup(id: string): Promise<Setup> {
    const [marketing, whatsapp, upsell, restaurant, menuOrderingResponse] = await Promise.all([
        crmRequest("/api/automations", id) as Promise<{ plus: boolean; settings: AutomationSettings; configuredKinds: AutomationKind[]; connected: boolean }>,
        crmRequest("/api/whatsapp/settings", id) as Promise<{ plus: boolean; aiEnabled: boolean; orderNotificationsEnabled: boolean }>,
        supabase.from("automatic_upsell").select("enabled").eq("restaurant_id", id).maybeSingle(),
        supabase.from("restaurants").select("dark_menu_enabled,menu_brand_color,name,logo_url,banner_url,phone,store_whatsapp").eq("id", id).single(),
        qrTableAuthenticatedFetch(`/api/restaurants/${id}/menu-order`),
    ]);
    if (!marketing.plus || !whatsapp.plus) throw new Error("Os ajustes rápidos estão disponíveis com o iMenu Plus ativo.");
    if (upsell.error || restaurant.error || !menuOrderingResponse.ok) throw new Error("Não foi possível carregar as configurações do cardápio.");
    const menuOrdering = await menuOrderingResponse.json() as { configured: boolean; enabled: boolean };

    const unconfigured = AUTOMATION_KINDS.filter((kind) => !marketing.configuredKinds.includes(kind));
    const suggested = (kind: AutomationKind) => unconfigured.includes(kind) || marketing.settings[kind].enabled;
    return {
        sharedPhone: matchingContactPhones(restaurant.data.store_whatsapp, restaurant.data.phone) ? localContactPhone(restaurant.data.phone) : "",
        connected: marketing.connected,
        menuOrderingConfigured: menuOrdering.configured,
        profile: {
            name: restaurant.data.name ?? "Sua loja",
            logoUrl: restaurant.data.logo_url ? supabase.storage.from("restaurant-logos").getPublicUrl(restaurant.data.logo_url).data.publicUrl : null,
            bannerUrl: restaurant.data.banner_url ? supabase.storage.from("menu-banners").getPublicUrl(restaurant.data.banner_url).data.publicUrl : null,
        },
        marketingReview: unconfigured.length ? {
            choices: { habit: suggested("habit"), reactivation: suggested("reactivation"), cart: suggested("cart"), loyalty: suggested("loyalty") },
            unconfigured,
        } : null,
        values: {
            habit: marketing.settings.habit.enabled,
            reactivation: marketing.settings.reactivation.enabled,
            cart: marketing.settings.cart.enabled,
            loyalty: marketing.settings.loyalty.enabled,
            aiEnabled: whatsapp.aiEnabled,
            orderNotificationsEnabled: whatsapp.orderNotificationsEnabled,
            upsell: upsell.data?.enabled === true,
            menuOrdering: !menuOrdering.configured || menuOrdering.enabled,
            darkMenu: restaurant.data.dark_menu_enabled === true,
            brandColor: normalizeMenuBrandColor(restaurant.data.menu_brand_color) ?? DEFAULT_MENU_BRAND_COLOR,
        },
    };
}

async function saveSetting(id: string, key: keyof Values, value: Values[keyof Values]) {
    if (key === "brandColor") {
        const response = await qrTableAuthenticatedFetch("/api/menu/brand-color", {
            method: "PATCH",
            body: JSON.stringify({ restaurantId: id, color: normalizeMenuBrandColor(value) }),
        });
        if (!response.ok) throw new Error("Não foi possível salvar a cor do cardápio.");
        const result = await response.json();
        if ((normalizeMenuBrandColor(result.color) ?? DEFAULT_MENU_BRAND_COLOR) !== value) {
            throw new Error("Não foi possível confirmar a cor salva.");
        }
        return;
    }
    const enabled = value === true;
    if (key === "upsell") {
        const { error } = await supabase.from("automatic_upsell").upsert(
            { restaurant_id: id, enabled },
            { onConflict: "restaurant_id" },
        );
        if (error) throw new Error("Não foi possível salvar o Upsell Automático.");
        if (enabled) await confirmPlusFeatureTrial(id, { feature: "automatic_upsell" });
        return;
    }
    if (key === "menuOrdering") {
        const response = await qrTableAuthenticatedFetch(`/api/restaurants/${id}/menu-order`, {
            method: "PATCH",
            body: JSON.stringify({ enabled }),
        });
        if (!response.ok) throw new Error("Não foi possível salvar a ordenação do cardápio.");
        return;
    }
    if (key === "darkMenu") {
        const response = await qrTableAuthenticatedFetch("/api/menu/dark-theme", {
            method: "PATCH",
            body: JSON.stringify({ restaurantId: id, enabled }),
        });
        if (!response.ok) throw new Error("Não foi possível salvar a aparência do cardápio.");
        const result = await response.json();
        if (result.enabled !== enabled) throw new Error("Não foi possível confirmar a alteração salva.");
        return;
    }
    const marketing = isMarketingSetting(key);
    await crmRequest(marketing ? "/api/automations" : "/api/whatsapp/settings", id, {
        method: "PATCH",
        body: JSON.stringify(marketing ? { kind: key, enabled } : { [key]: enabled }),
    });
}

type IMenuPlusSetupProps = {
    restaurantId: string | null;
    onClose: (outcome: SetupExit) => void;
    exitRef: RefObject<((outcome: SetupExit) => void) | null>;
    onSavingChange: (saving: boolean) => void;
    onLayoutChange: (layout: "default" | "marketing" | "personalize" | "explore") => void;
};

export default function IMenuPlusSetup({ restaurantId, onClose, exitRef, onSavingChange, onLayoutChange }: IMenuPlusSetupProps) {
    const [{ step, reverse, animate }, setNavigation] = useState<{ step: Step; reverse: boolean; animate: boolean }>({
        step: 0, reverse: false, animate: false,
    });
    const [phone, setPhone] = useState("");
    const [phoneError, setPhoneError] = useState("");
    const [savingPhone, setSavingPhone] = useState(false);
    const [phoneUpdated, setPhoneUpdated] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [setup, setSetup] = useState<Setup | null>(null);
    const [loadError, setLoadError] = useState("");
    const [tracker] = useState(() => createPlusSetupTracker(restaurantId));
    const persisted = useRef<Partial<Values>>({});
    const heading = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        if (!restaurantId) return;
        let active = true;
        void loadSetup(restaurantId).then((data) => {
            if (!active) return;
            persisted.current = { ...data.values };
            setSetup(data);
            if (data.sharedPhone) {
                // The owner may have continued or gone back while settings were loading.
                setNavigation(current => current.step === 0 ? current : { step: "phone", reverse: false, animate: false });
            }
            if (!data.menuOrderingConfigured) {
                delete persisted.current.menuOrdering;
                save.schedule(data.values);
            }
        }).catch((error) => {
            if (active) setLoadError(error instanceof Error ? error.message : "Não foi possível carregar as configurações.");
        });
        return () => { active = false; };
    }, [restaurantId, attempt]);

    const save = useAutoSave<Values>(restaurantId, async (values) => {
        if (!restaurantId) throw new Error("Restaurante não encontrado.");
        let failure: unknown;
        for (const key of SAVE_KEYS) {
            const value = values[key];
            if (persisted.current[key] === value) continue;
            // A failed response can follow a successful write. Resend that setting on retry.
            delete persisted.current[key];
            try {
                await saveSetting(restaurantId, key, value);
                persisted.current = { ...persisted.current, [key]: value };
            } catch (error) {
                failure ??= error;
            }
        }
        if (failure) throw failure;
    });
    const saving = savingPhone || save.status === "saving";
    useEffect(() => {
        onSavingChange(saving);
    }, [onSavingChange, saving]);

    useLayoutEffect(() => {
        onLayoutChange(step === 1 ? "marketing" : step === 3 ? "personalize" : step === FINAL_STEP ? "explore" : "default");
    }, [step, onLayoutChange]);

    useEffect(() => {
        if (animate || step === "phone") heading.current?.focus({ preventScroll: true });
    }, [animate, step]);

    const steps: Step[] = CHECKOUT_STEPS.map((_, index) => index);
    if (setup?.sharedPhone) steps.splice(1, 0, "phone");
    const position = steps.indexOf(step);
    const move = (direction: 1 | -1) => {
        let next = steps[position + direction];
        // After saving, the numbers no longer match. Keep the original progress count.
        if (next === "phone" && phoneUpdated) next = steps[position + 2 * direction];
        setPhoneError("");
        setNavigation({ step: next, reverse: direction < 0, animate: true });
    };
    const scheduleSettings = (next: Setup) => {
        setSetup(next);
        onSavingChange(true);
        save.schedule(next.values);
    };

    const toggle = (key: SettingKey, checked: boolean) => {
        if (!setup) return;
        if (setup.marketingReview && isMarketingSetting(key)) {
            setSetup({
                ...setup,
                marketingReview: {
                    ...setup.marketingReview,
                    choices: { ...setup.marketingReview.choices, [key]: checked },
                },
            });
            return;
        }
        scheduleSettings({ ...setup, values: { ...setup.values, [key]: checked } });
    };

    const current = step === "phone" ? PHONE_STEP : CHECKOUT_STEPS[step];
    const digits = phone.replace(/\D/g, "");
    const loading = Boolean(restaurantId && !setup && !loadError);
    const stage: SetupStage = step === "phone" ? "phone" : CHECKOUT_STEPS[step].id;
    useLayoutEffect(() => {
        exitRef.current = outcome => tracker.finish(outcome, stage);
        if (stage === "welcome") tracker.capture("opened", stage);
        // A pending Marketing screen may be replaced by the phone step.
        if (stage !== "marketing" || !loading) tracker.capture("step_viewed", stage);
        return () => { exitRef.current = null; };
    }, [exitRef, tracker, stage, loading]);

    const keepPhone = () => {
        tracker.capture("phone_kept", "phone");
        move(1);
    };
    const confirmPhone = async () => {
        if (!restaurantId || savingPhone || digits.length !== 11) return;
        if (digits === setup?.sharedPhone) { keepPhone(); return; }
        setSavingPhone(true);
        onSavingChange(true);
        setPhoneError("");
        try {
            await saveResponsiblePhone(restaurantId, digits);
            tracker.capture("phone_changed", "phone");
            setPhoneUpdated(true);
            move(1);
        } catch {
            setPhoneError("Não foi possível salvar o número. Tente novamente.");
        } finally {
            setSavingPhone(false);
        }
    };
    const final = step === FINAL_STEP;
    const settingsStep = step !== "phone" && step > 0 && !final;
    const reviewingMarketing = step === 1 ? setup?.marketingReview : null;

    const advance = () => {
        if (final) { onClose("completed"); return; }
        if (step === 0) tracker.capture("started", "welcome");
        if (step === "phone") { void confirmPhone(); return; }
        if (setup && reviewingMarketing) {
            // An explicit off choice must persist even for a rule that had no saved value.
            for (const kind of reviewingMarketing.unconfigured) delete persisted.current[kind];
            scheduleSettings({
                ...setup,
                values: { ...setup.values, ...reviewingMarketing.choices },
                marketingReview: null,
            });
        }
        move(1);
    };

    return (
        <div className="h-full min-h-0 overflow-hidden">
            <ModalFlowStep key={step} animate={animate} reverse={reverse}>
                <div className={`min-h-0 flex-1 overflow-y-auto sm:px-8 ${step === 1 ? "[scrollbar-gutter:stable]" : ""} ${step === 3 ? "px-4 pb-2 pt-6" : final ? "px-4 pb-4 pt-7 sm:pt-8" : "px-6 pb-5 pt-7 sm:pt-8"}`}>
                    <div className={step === 0 ? "flex min-h-full flex-col justify-center text-center" : "relative"}>
                        {step === 0 && (
                            <div className="mx-auto mb-5 flex size-20 items-center justify-center rounded-full bg-brand/10">
                                <Image src="/images/party_popper_emoji.png" alt="" width={64} height={64} className="size-16 object-contain" />
                            </div>
                        )}
                        <p className="mb-2 text-xs font-medium text-gray-500">
                            Etapa {position + 1} de {steps.length}
                        </p>
                        <div className="flex items-start justify-between gap-3">
                            <h2 ref={heading} tabIndex={-1} className={`text-2xl font-bold text-gray-900 outline-none sm:text-3xl ${step === 0 ? "mx-auto" : ""}`}>
                                {current.title}
                            </h2>
                            {step !== "phone" && step > 0 && (!final || save.status !== "saved") && <SaveStatus status={save.status} className="absolute -top-1.5 right-9 sm:static" />}
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-gray-600 sm:text-base">{current.description}</p>
                    </div>

                    {step === "phone" && setup && (
                        <div className="mt-[26px]">
                            <PanelAppearance>
                                <Input
                                    label="Seu WhatsApp pessoal"
                                    type="tel" inputMode="tel" autoComplete="tel"
                                    placeholder="(00) 00000-0000"
                                    value={phone} disabled={savingPhone}
                                    onChange={event => {
                                        const raw = event.target.value;
                                        const local = localContactPhone(raw);
                                        if (!local && raw.replace(/\D/g, "").length > 11) {
                                            setPhoneError("Informe o DDD e o número do celular.");
                                            setPhone("");
                                            return;
                                        }
                                        setPhone(formatPhone(local || raw, "phone"));
                                        setPhoneError("");
                                    }}
                                    onBlur={() => {
                                        if (digits && digits.length !== 11) setPhoneError("Informe o DDD e o número do celular.");
                                    }}
                                    aria-describedby="plus-phone-hint"
                                    aria-invalid={Boolean(phoneError)}
                                />
                            </PanelAppearance>
                            <p id="plus-phone-hint" className="mt-[7px] text-pretty text-sm text-[#626973]">
                                O número da loja continua o mesmo para os clientes.
                            </p>
                            <button type="button" disabled={savingPhone} onClick={keepPhone}
                                className="mt-3.5 min-h-10 cursor-pointer text-left text-sm font-medium text-[#545b66] underline underline-offset-[3px] disabled:opacity-50">
                                Manter o número da loja <span className="whitespace-nowrap">{formatPhone(setup.sharedPhone, "phone")}</span>
                            </button>
                            {phoneError && <p role="alert" className="mt-1 text-sm text-red-600">{phoneError}</p>}
                        </div>
                    )}

                    {save.status === "error" && step !== "phone" && (
                        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-red-700">
                            <span>{save.error}</span>
                            <Button type="button" variant="secondary" onClick={save.retry}>Tentar novamente</Button>
                        </div>
                    )}

                    {settingsStep && setup && (
                        <div className="mt-5 space-y-2.5">
                            {step <= 2 && !setup.connected && (
                                <WarningBox icon={TriangleAlert}>
                                    Conecte o WhatsApp na página Robô WhatsApp para enviar mensagens.
                                </WarningBox>
                            )}
                            {SETTINGS.filter((setting) => setting.step === step).map(({ key, title, description, icon: Icon }) => (
                                <ConfigurationCard key={key} title={title} className={step === 3 ? "!p-3" : undefined}
                                    mobileTitle={key === "menuOrdering" ? <span className="block text-balance">{IA_PLUS_MENU_ORDERING.title.replace("com IA", "com\u00a0IA")}</span> : undefined}
                                    description={description}
                                    checked={reviewingMarketing && isMarketingSetting(key) ? reviewingMarketing.choices[key] : setup.values[key]}
                                    onChange={(checked) => toggle(key, checked)}
                                    ariaLabel={title} iconAlign="title" icon={<PanelIcon icon={Icon} iconSize={18} aria-hidden="true"
                                        className={(reviewingMarketing && isMarketingSetting(key) ? reviewingMarketing.choices[key] : setup.values[key]) ? "text-brand" : "text-gray-500"} />} />
                            ))}
                            {step === 3 && restaurantId && (
                                <MenuAppearanceCard
                                    restaurantId={restaurantId}
                                    initialColor={setup.values.brandColor}
                                    initialDarkMenu={setup.values.darkMenu}
                                    profile={setup.profile}
                                    autosave={{
                                        appearance: { color: setup.values.brandColor, dark: setup.values.darkMenu },
                                        onChange: appearance => scheduleSettings({
                                            ...setup, values: { ...setup.values, brandColor: appearance.color, darkMenu: appearance.dark },
                                        }),
                                    }}
                                />
                            )}
                        </div>
                    )}

                    {settingsStep && !setup && (
                        loadError || !restaurantId ? (
                            <div className="mt-5 space-y-3 text-sm text-gray-600">
                                <p role="status">{loadError || "As configurações estão disponíveis no painel do restaurante."}</p>
                                {restaurantId && (
                                    <Button type="button" variant="secondary" onClick={() => { setLoadError(""); setAttempt(attempt + 1); }}>
                                        Tentar novamente
                                    </Button>
                                )}
                            </div>
                        ) : <div className="min-h-32" role="status" aria-label="Carregando configurações"><ListLoader lines={3} /></div>
                    )}

                    {final && (
                        <>
                            <div className="mt-6 grid gap-5 max-[375px]:mt-4 max-[375px]:gap-3 md:mt-7 md:grid-cols-3 md:gap-6">
                                {EXPLORE_GROUPS.map(group => (
                                    <ul key={group.title} className="grid min-w-0 grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-1 md:gap-y-4">
                                        {group.features.map(({ id, title, description }) => {
                                            const feature = PLUS_FEATURES.find(item => item.id === id);
                                            return <li key={id} className="flex min-w-0 items-start gap-2 md:min-h-[64px]">
                                                {feature && <span className="flex h-5 w-5 shrink-0 items-center justify-center text-brand panel-accent">
                                                    <PanelIcon icon={feature.icon} iconSize={18} />
                                                </span>}
                                                <div className="min-w-0">
                                                    <p className="text-sm font-semibold leading-5 text-gray-900 panel-text-primary">{title}</p>
                                                    <p className="mt-1 text-[13px] leading-[18px] text-gray-600 panel-text-secondary">{description}</p>
                                                </div>
                                            </li>;
                                        })}
                                    </ul>
                                ))}
                            </div>
                            <Card className="mt-6 flex flex-wrap items-center justify-between gap-3 !bg-[#f7f8fa] !p-3.5 max-[375px]:mt-4 max-[375px]:gap-2 max-[375px]:!p-3 md:mt-6 md:!p-4">
                                <div className="min-w-0">
                                    <p className="text-sm font-semibold leading-5 text-gray-900 panel-text-primary">Atendimento exclusivo</p>
                                    <p className="mt-0.5 text-xs leading-[18px] text-gray-600 panel-text-secondary">Integrações e melhorias</p>
                                </div>
                                <div className="shrink-0"><SupportWhatsappBadge /></div>
                            </Card>
                        </>
                    )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-gray-200 bg-white px-4 py-4 sm:gap-3 sm:px-8">
                    {step === 0 ? (
                        <Button type="button" variant="secondary" onClick={() => onClose("deferred")}>Configurar depois</Button>
                    ) : (
                        <Button type="button" variant="secondary" disabled={savingPhone} onClick={() => move(-1)}
                            leftIcon={<ArrowLeft size={16} aria-hidden="true" />}>Voltar</Button>
                    )}
                    <Button type="button"
                        disabled={(final && saving) || (step === 1 && loading) || (step === "phone" && (savingPhone || digits.length !== 11))}
                        className={step === 1 ? "min-w-[188px]" : undefined}
                        aria-busy={savingPhone}
                        rightIcon={final ? undefined : <ArrowRight size={16} aria-hidden="true" />}
                        onClick={advance}>
                        {final ? "Aproveitar vantagens" : step === 0 ? "Configurar agora" : reviewingMarketing ? "Confirmar e continuar" : "Continuar"}
                    </Button>
                </div>
            </ModalFlowStep>
        </div>
    );
}
