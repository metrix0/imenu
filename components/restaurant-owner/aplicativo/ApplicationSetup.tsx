"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { faEllipsis, faEllipsisVertical, faMoon, faPlay } from "@fortawesome/free-solid-svg-icons";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import Modal from "@/components/ui/Modal";
import Toast from "@/components/ui/Toast";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import {
    ensureOwnerPushSubscription,
    getAccessToken,
    readStoredDeviceToken,
    removeDeviceToken,
    saveDeviceToken,
    urlBase64ToUint8Array,
} from "@/lib/push/client";
import { Menu as LucideMenu, Smartphone as LucideSmartphone, ChevronUp as LucideChevronUp, CircleCheck as LucideCircleCheck, CloudDownload as LucideCloudDownload, Bell as LucideBell, BellOff as LucideBellOff, TriangleAlert as LucideTriangleAlert, Send as LucideSend, Volume2 as LucideVolume2, ChevronDown as LucideChevronDown } from "lucide-react";

type BeforeInstallPromptEvent = Event & {
    prompt(): Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

type ToastState = {
    id: number;
    message: string;
    type: "success" | "error" | "info";
};

function isStandaloneMode(): boolean {
    if (typeof window === "undefined") return false;

    return (
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
    );
}

function isIosDevice(): boolean {
    if (typeof navigator === "undefined") return false;
    return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export default function ApplicationSetup() {
    const { restaurantId } = useCreationStore();
    const [installPrompt, setInstallPrompt] =
        useState<BeforeInstallPromptEvent | null>(null);
    const [installed, setInstalled] = useState(false);
    const [notificationEnabled, setNotificationEnabled] = useState(false);
    const [supported, setSupported] = useState(true);
    const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
    const [busyAction, setBusyAction] = useState<
        "install" | "enable" | "test" | "disable" | null
    >(null);
    const [toast, setToast] = useState<ToastState | null>(null);
    const [installInstructionsOpen, setInstallInstructionsOpen] =
        useState(false);

    const ios = useMemo(() => isIosDevice(), []);
    const volumeHelp = useCollapsible();
    const tutorialVideoRef = useRef<HTMLVideoElement>(null);
    const [tutorialRequested, setTutorialRequested] = useState(false);
    const tutorial = useCollapsible({
        onOpenChange: (expanded) => {
            if (expanded) {
                setTutorialRequested(true);
            } else {
                tutorialVideoRef.current?.pause();
            }
        },
    });

    const closeInstallInstructions = () => {
        setInstallInstructionsOpen(false);
        tutorial.setExpanded(false);
        setTutorialRequested(false);
    };

    const showToast = useCallback(
        (message: string, type: ToastState["type"] = "info") => {
            setToast({ id: Date.now(), message, type });
        },
        []
    );

    const refreshStatus = useCallback(async () => {
        const canUsePush =
            typeof window !== "undefined" &&
            "serviceWorker" in navigator &&
            "PushManager" in window &&
            "Notification" in window;

        setSupported(canUsePush);
        setInstalled(isStandaloneMode());

        if (!canUsePush) {
            setNotificationEnabled(false);
            return;
        }

        try {
            const configResponse = await fetch("/api/push/config", {
                cache: "no-store",
            });
            setServerConfigured(configResponse.ok);

            if (!restaurantId || Notification.permission !== "granted" || !configResponse.ok) {
                setNotificationEnabled(false);
                return;
            }

            const status = await ensureOwnerPushSubscription(restaurantId);
            setNotificationEnabled(status.enabled);
            if (status.repaired) {
                showToast("Notificações reconectadas neste aparelho.", "success");
            }
        } catch (error) {
            console.error("[OWNER_PUSH] Failed to verify registration:", error);
            setNotificationEnabled(false);
            showToast("Não foi possível verificar as notificações. Tente ativá-las novamente.", "error");
        }
    }, [restaurantId, showToast]);

    useEffect(() => {
        const handleInstallPrompt = (event: Event) => {
            event.preventDefault();
            setInstallPrompt(event as BeforeInstallPromptEvent);
        };
        const handleInstalled = () => {
            setInstalled(true);
            setInstallPrompt(null);
        };

        window.addEventListener("beforeinstallprompt", handleInstallPrompt);
        window.addEventListener("appinstalled", handleInstalled);
        void refreshStatus();

        return () => {
            window.removeEventListener("beforeinstallprompt", handleInstallPrompt);
            window.removeEventListener("appinstalled", handleInstalled);
        };
    }, [refreshStatus]);

    const openInstallInstructions = () => {
        if (installed) {
            showToast("O iMenu já está instalado neste aparelho.", "success");
            return;
        }

        setInstallInstructionsOpen(true);
    };

    const installApplication = async () => {
        if (!installPrompt) return;

        setBusyAction("install");
        try {
            await installPrompt.prompt();
            const choice = await installPrompt.userChoice;
            if (choice.outcome === "accepted") {
                setInstalled(true);
                setInstallInstructionsOpen(false);
                showToast("Aplicativo adicionado à tela inicial.", "success");
            }
            setInstallPrompt(null);
        } finally {
            setBusyAction(null);
        }
    };

    const enableNotifications = async () => {
        if (!restaurantId) {
            showToast("Não foi possível identificar seu restaurante.", "error");
            return;
        }

        if (!supported) {
            showToast("Este navegador não oferece notificações Web Push.", "error");
            return;
        }

        if (ios && !isStandaloneMode()) {
            showToast(
                "No iPhone, adicione o iMenu à Tela de Início antes de ativar as notificações.",
                "info"
            );
            setInstallInstructionsOpen(true);
            return;
        }

        setBusyAction("enable");
        try {
            const permission = await Notification.requestPermission();
            if (permission !== "granted") {
                throw new Error(
                    "A permissão foi recusada. Libere as notificações nas configurações do aparelho."
                );
            }

            const configResponse = await fetch("/api/push/config", {
                cache: "no-store",
            });
            const config = await configResponse.json();
            if (!configResponse.ok || !config.publicKey) {
                throw new Error(
                    config.error || "As notificações ainda não foram configuradas no servidor."
                );
            }

            const registration = await navigator.serviceWorker.register("/sw.js", {
                scope: "/",
            });
            await navigator.serviceWorker.ready;

            let subscription = await registration.pushManager.getSubscription();
            if (!subscription) {
                subscription = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: urlBase64ToUint8Array(
                        config.publicKey
                    ) as BufferSource,
                });
            }

            let deviceToken = await readStoredDeviceToken();
            if (!deviceToken) {
                deviceToken = `${crypto.randomUUID()}-${crypto.randomUUID()}`.replace(
                    /-/g,
                    "_"
                );
                await saveDeviceToken(deviceToken);
            }

            const token = await getAccessToken();
            const response = await fetch("/api/push/subscriptions", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    restaurantId,
                    deviceToken,
                    subscription: subscription.toJSON(),
                }),
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error || "Não foi possível ativar as notificações.");
            }

            setNotificationEnabled(true);
            setServerConfigured(true);
            showToast("Notificações ativadas neste aparelho.", "success");
        } catch (error) {
            showToast(
                error instanceof Error
                    ? error.message
                    : "Não foi possível ativar as notificações.",
                "error"
            );
        } finally {
            setBusyAction(null);
        }
    };

    const sendTestNotification = async () => {
        if (!restaurantId) return;

        setBusyAction("test");
        try {
            const deviceToken = await readStoredDeviceToken();
            if (!deviceToken || !notificationEnabled) {
                throw new Error("Ative as notificações neste aparelho primeiro.");
            }

            const token = await getAccessToken();
            const response = await fetch("/api/push/test", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ restaurantId, deviceToken }),
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result.error || "Não foi possível enviar o teste.");
            }

            showToast("Teste enviado. A notificação deve aparecer agora.", "success");
        } catch (error) {
            showToast(
                error instanceof Error ? error.message : "Falha no teste.",
                "error"
            );
        } finally {
            setBusyAction(null);
        }
    };

    const disableNotifications = async () => {
        if (!restaurantId) return;

        setBusyAction("disable");
        try {
            const registration = await navigator.serviceWorker.getRegistration("/");
            const subscription = await registration?.pushManager.getSubscription();
            const deviceToken = await readStoredDeviceToken();

            if (deviceToken) {
                const token = await getAccessToken();
                await fetch("/api/push/subscriptions", {
                    method: "DELETE",
                    headers: {
                        Authorization: `Bearer ${token}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ restaurantId, deviceToken }),
                });
            }

            await subscription?.unsubscribe();
            await removeDeviceToken();
            setNotificationEnabled(false);
            showToast("Notificações desativadas neste aparelho.", "success");
        } catch (error) {
            showToast(
                error instanceof Error
                    ? error.message
                    : "Não foi possível desativar as notificações.",
                "error"
            );
        } finally {
            setBusyAction(null);
        }
    };

    return (
        <>
            {toast && (
                <Toast
                    key={toast.id}
                    message={toast.message}
                    type={toast.type}
                    onClose={() => setToast(null)}
                />
            )}

            <Modal height={ios ? 720 : 420}
                open={installInstructionsOpen}
                onClose={closeInstallInstructions}
                className="max-w-lg"
            >
                <div className="relative p-6">

                    <h2 className="pr-10 text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                        Adicionar aplicativo iMenu
                    </h2>

                    {ios ? (
                        <ol className="mt-5 list-decimal space-y-3 pl-5 text-sm panel-type-sm leading-6 text-gray-700">
                            <li>Abra esta página no <strong>Safari</strong>.</li>
                            <li>
                                Toque no menu <PanelIcon icon={LucideMenu} aria-hidden="true" /> à esquerda do endereço
                                (ou nos três pontos <PanelIcon icon={faEllipsis} aria-hidden="true" />) e escolha <strong>Compartilhar</strong>.
                                Se <strong>Compartilhar</strong> já estiver na barra, toque nele.
                            </li>
                            <li>Role a lista e toque em <strong>Adicionar à Tela de Início</strong>.</li>
                            <li>Se aparecer <strong>Abrir como App da Web</strong>, deixe ativado. Toque em <strong>Adicionar</strong>.</li>
                        </ol>
                    ) : installPrompt ? (
                        <Button
                            onClick={() => void installApplication()}
                            loading={busyAction === "install"}
                            className="mt-6 w-full"
                        >
                            <PanelIcon icon={LucideSmartphone} className="mr-2" />
                            Instalar aplicativo
                        </Button>
                    ) : (
                        <ol className="mt-5 list-decimal space-y-3 pl-5 text-sm panel-type-sm leading-6 text-gray-700">
                            <li>Abra esta página no <strong>Chrome</strong>.</li>
                            <li>
                                Toque no menu de três pontos <PanelIcon icon={faEllipsisVertical} aria-hidden="true" />
                                {" "}e escolha <strong>Instalar e criar atalho</strong> ou <strong>Adicionar à tela inicial</strong>.
                            </li>
                            <li>Toque em <strong>Instalar</strong> e confirme.</li>
                        </ol>
                    )}

                    {ios && (
                        <>
                            <Button
                                {...tutorial.triggerProps}
                                variant="secondary"
                                leftIcon={
                                    <PanelIcon
                                        icon={tutorial.expanded ? LucideChevronUp : faPlay}
                                        aria-hidden="true"
                                    />
                                }
                                className="mt-5 w-full"
                            >
                                {tutorial.expanded ? "Ocultar vídeo" : "Ver vídeo explicativo"}
                            </Button>
                            <CollapsibleContent id={tutorial.contentId} expanded={tutorial.expanded}>
                                {tutorialRequested && (
                                    <video
                                        ref={tutorialVideoRef}
                                        src="/images/iphoneAppTutorial.mp4"
                                        controls
                                        playsInline
                                        preload="metadata"
                                        aria-label="Como adicionar o iMenu à Tela de Início"
                                        className="mx-auto mt-3 aspect-[9/16] max-h-[50dvh] w-full rounded-lg panel-radius-card bg-black object-contain"
                                    />
                                )}
                            </CollapsibleContent>
                        </>
                    )}

                    <a
                        href="https://wa.me/5519997235394?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20para%20instalar%20o%20aplicativo%20do%20iMenu!"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-6 block text-center text-sm panel-type-sm font-medium text-brand panel-accent underline underline-offset-4"
                    >
                        Não conseguiu? Entre em contato por WhatsApp
                    </a>
                </div>
            </Modal>

            <div className="grid gap-5 lg:grid-cols-2">
                <Card className="border panel-control-border border-gray-100 panel-border-standard shadow-sm panel-surface-shadow">
                    <div className="flex items-start gap-4">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl panel-radius-card bg-brand/10 text-brand panel-accent">
                            <PanelIcon icon={LucideSmartphone} className="text-xl panel-type-xl" />
                        </div>
                        <div>
                            <h2 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                Adicionar como aplicativo
                            </h2>
                            <p className="mt-1 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                                Crie um ícone do iMenu na tela inicial e abra o painel
                                em uma janela própria, sem precisar procurar o site.
                            </p>
                        </div>
                    </div>

                    <div className="mt-5 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas px-4 py-3 text-sm panel-type-sm text-gray-700">
                        <PanelIcon
                            icon={installed ? LucideCircleCheck : LucideCloudDownload}
                            className={installed ? "mr-2 text-green-600" : "mr-2 text-gray-500 panel-text-secondary"}
                        />
                        {installed
                            ? "O iMenu já está instalado neste aparelho."
                            : "Ainda não detectamos o iMenu instalado neste aparelho."}
                    </div>

                    <Button
                        onClick={openInstallInstructions}
                        loading={false}
                        className="mt-5 w-full"
                    >
                        <PanelIcon icon={LucideSmartphone} className="mr-2" />
                        {installed ? "Aplicativo instalado" : "Adicionar à tela inicial"}
                    </Button>
                </Card>

                <Card className="border panel-control-border border-gray-100 panel-border-standard shadow-sm panel-surface-shadow">
                    <div className="flex items-start gap-4">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl panel-radius-card bg-green-50 text-green-600">
                            <PanelIcon icon={LucideBell} className="text-xl panel-type-xl" />
                        </div>
                        <div>
                            <h2 className="text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                Notificações em tempo real
                            </h2>
                            <p className="mt-1 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                                Receba novos pedidos mesmo com o aplicativo fechado ou
                                o celular bloqueado.
                            </p>
                        </div>
                    </div>

                    <div
                        className={`mt-5 rounded-lg panel-radius-card border panel-control-border px-4 py-3 text-sm panel-type-sm ${
                            notificationEnabled
                                ? "border-green-200 bg-green-50 text-green-800"
                                : "border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas text-gray-700"
                        }`}
                    >
                        <PanelIcon
                            icon={notificationEnabled ? LucideCircleCheck : LucideBellOff}
                            className={
                                notificationEnabled
                                    ? "mr-2 text-green-600"
                                    : "mr-2 text-gray-500 panel-text-secondary"
                            }
                        />
                        {notificationEnabled
                            ? "Notificações funcionando neste aparelho."
                            : "Notificações ainda não estão ativas neste aparelho."}
                    </div>

                    {serverConfigured === false && (
                        <div className="mt-3 rounded-lg panel-radius-card border panel-control-border border-amber-200 bg-amber-50 px-4 py-3 text-sm panel-type-sm text-amber-900">
                            <PanelIcon
                                icon={LucideTriangleAlert}
                                className="mr-2"
                            />
                            O servidor ainda precisa das chaves VAPID para enviar avisos.
                        </div>
                    )}

                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                        <Button
                            onClick={() => void enableNotifications()}
                            loading={busyAction === "enable"}
                            className="flex-1"
                        >
                            <PanelIcon icon={LucideBell} className="mr-2" />
                            Ativar notificações
                        </Button>
                        <Button
                            variant="secondary"
                            onClick={() => void sendTestNotification()}
                            loading={busyAction === "test"}
                            disabled={!notificationEnabled}
                            className="flex-1"
                        >
                            <PanelIcon icon={LucideSend} className="mr-2" />
                            Enviar teste
                        </Button>
                    </div>

                    <Button
                        {...volumeHelp.triggerProps}
                        variant="secondary"
                        className="mt-3 w-full"
                        leftIcon={<PanelIcon icon={LucideVolume2} aria-hidden="true" />}
                        rightIcon={<PanelIcon icon={volumeHelp.expanded ? LucideChevronUp : LucideChevronDown} aria-hidden="true" />}
                    >
                        Aumentar volume
                    </Button>
                    <CollapsibleContent id={volumeHelp.contentId} expanded={volumeHelp.expanded}>
                        <div className="mt-3 rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-3 sm:p-4">
                            <p className="mb-3 text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                Ajustar no {ios ? "iPhone" : "Android"}
                            </p>
                            <ul className="space-y-2">
                                {(ios ? [
                                    {
                                        icon: LucideVolume2,
                                        title: "Aumente os alertas",
                                        detail: <>Em <strong>Ajustes → Sons e Tato</strong>, aumente <strong>Toque e Alertas</strong>.</>,
                                    },
                                    {
                                        icon: LucideBell,
                                        title: "Ative o som do iMenu",
                                        detail: <>Em <strong>Ajustes → Notificações → iMenu</strong>, ative <strong>Sons</strong>.</>,
                                    },
                                    {
                                        icon: faMoon,
                                        title: "Desative o silencioso",
                                        detail: <>Desative o <strong>Modo Silencioso</strong> e o <strong>Foco / Não Perturbe</strong>.</>,
                                    },
                                ] : [
                                    {
                                        icon: LucideVolume2,
                                        title: "Aumente as notificações",
                                        detail: <>Em <strong>Configurações → Som e vibração → Volume</strong>, ajuste <strong>Notificações</strong>.</>,
                                    },
                                    {
                                        icon: LucideBell,
                                        title: "Ative o som do iMenu",
                                        detail: <>Em <strong>Notificações → Notificações de apps</strong>, selecione <strong>iMenu</strong> e ative o som.</>,
                                    },
                                    {
                                        icon: faMoon,
                                        title: "Desative o silencioso",
                                        detail: <>Desative <strong>Não Perturbe</strong> e o modo silencioso.</>,
                                    },
                                ]).map(step => (
                                    <li key={step.title} className="flex items-start gap-3 rounded-lg panel-radius-card border panel-control-border border-gray-100 panel-border-standard bg-white p-3">
                                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-orange-50 text-brand panel-accent">
                                            <PanelIcon icon={step.icon} className="!h-4 !w-4" aria-hidden="true" />
                                        </span>
                                        <div className="min-w-0">
                                            <p className="text-sm panel-type-sm font-semibold panel-weight-medium leading-5 text-gray-900 panel-text-primary">{step.title}</p>
                                            <p className="mt-1 text-xs panel-type-xs leading-5 text-gray-600 panel-text-secondary">{step.detail}</p>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                            <div className="mt-3 border-t border-gray-200 panel-border-standard pt-3 text-center">
                                <a
                                    href="https://wa.me/5519997235394?text=Ol%C3%A1%2C%20preciso%20de%20ajuda%20com%20o%20som%20das%20notifica%C3%A7%C3%B5es%20do%20iMenu."
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border panel-control-border border-green-200 bg-green-50 px-4 py-2 text-xs panel-type-xs font-semibold panel-weight-medium text-green-700 transition-colors hover:bg-green-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600"
                                >
                                    <PanelIcon icon={faWhatsapp} className="!h-4 !w-4" aria-hidden="true" />
                                    Ainda precisa de ajuda?
                                </a>
                            </div>
                        </div>
                    </CollapsibleContent>

                    {notificationEnabled && (
                        <button
                            type="button"
                            onClick={() => void disableNotifications()}
                            disabled={busyAction === "disable"}
                            className="mt-4 w-full cursor-pointer text-center text-sm panel-type-sm font-medium text-red-600 transition-colors hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            Desativar notificações neste aparelho
                        </button>
                    )}
                    <p className="mt-4 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">
                        Avisos de novos pedidos continuam aparecendo até você abrir o aplicativo.
                    </p>
                </Card>
            </div>

        </>
    );
}
