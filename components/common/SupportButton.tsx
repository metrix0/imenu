"use client";

import { forwardRef, useImperativeHandle, useState } from "react";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Loader from "@/components/ui/Loader";
import { icons } from "@/lib/utils/fontawesome";
import { PanelIcon, iconVariants, WhatsAppButtonIcon } from "@/components/ui/PanelIcon";
import { faCopy, faCheck } from "@fortawesome/free-solid-svg-icons";
import { Check as LucideCheck, Copy as LucideCopy } from "lucide-react";

const PHONE = "5519997235394";
const DISPLAY_PHONE = "+55 19 99723-5394";
const MESSAGE = "Olá, preciso de ajuda com o iMenu!";
const SUPPORT_BUTTON_BASE =
    "!min-h-10 !rounded-lg !border !border-[#e2e5e9] !px-[14px] !py-[9px] !text-[13px] !leading-5 !font-medium !shadow-none 2xl:!rounded-lg 2xl:!px-[14px] 2xl:!py-[9px] 2xl:!text-[13px]";
const SUPPORT_PRIMARY_BUTTON = `${SUPPORT_BUTTON_BASE} !border-[#d93d00] !bg-[#d93d00] !text-white hover:!border-[#c43700] hover:!bg-[#c43700] focus:!ring-[#d93d00]`;
const SUPPORT_SECONDARY_BUTTON = `${SUPPORT_BUTTON_BASE} !bg-white !text-[#1d1d1d] hover:!bg-[#f1f3f5] focus:!ring-[#d93d00]`;

export function SupportWhatsappBadge({ compact = false }: { compact?: boolean } = {}) {
    const whatsappUrl = `https://wa.me/${PHONE}?text=${encodeURIComponent(MESSAGE)}`;

    return (
        <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir WhatsApp do suporte no número ${DISPLAY_PHONE}`}
            className={compact
                ? `${SUPPORT_SECONDARY_BUTTON} inline-flex items-center gap-2`
                : "inline-flex items-center gap-2 rounded-full border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas px-3 py-1.5 text-sm panel-type-sm font-medium text-gray-700 transition hover:border-green-200 hover:bg-green-50 hover:text-green-700"}
        >
            <WhatsAppButtonIcon className="!h-4 !w-4 text-green-600" />
            <span>{compact ? "Suporte via WhatsApp" : DISPLAY_PHONE}</span>
        </a>
    );
}

export interface SupportButtonRef { open: () => void; }
type SupportButtonProps = {
    bottomClassName?: string;
    showFloating?: boolean;
    floatingClassName?: string;
    modalInstructions?: string;
    whatsappMessage?: string;
};

const SupportButton = forwardRef<SupportButtonRef, SupportButtonProps>(
    ({ bottomClassName = "bottom-6", showFloating = true, floatingClassName = "", modalInstructions, whatsappMessage = MESSAGE }, ref) => {
        const [open, setOpen] = useState(false);
        const [copied, setCopied] = useState(false);
        const [qrLoaded, setQrLoaded] = useState(false);
        const whatsappUrl = `https://wa.me/${PHONE}?text=${encodeURIComponent(whatsappMessage)}`;

        const openSupport = () => {
            const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
            if (mobile && !modalInstructions) window.open(whatsappUrl, "_blank", "noopener,noreferrer");
            else {
                setQrLoaded(false);
                setOpen(true);
            }
        };

        const copyPhone = async () => {
            await navigator.clipboard.writeText(DISPLAY_PHONE);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        };

        useImperativeHandle(ref, () => ({ open: openSupport }));

        return (
            <>
                {showFloating && !open && <button
                    type="button"
                    onClick={openSupport}
                    style={{ right: "calc(1.5rem + var(--modal-scrollbar-width, 0px))" }}
                    className={`fixed z-[40] md:z-[60] flex h-12 w-12 cursor-pointer items-center justify-center rounded-full bg-[#00A240] text-white shadow-md panel-surface-shadow motion-safe:animate-[fadeUp_0.4s_ease-out] transition-[filter,box-shadow] duration-200 hover:brightness-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00A240] focus-visible:ring-offset-2 ${bottomClassName} ${floatingClassName}`}
                    aria-label="Suporte via WhatsApp"
                >
                    <PanelIcon icon={icons.faWhatsapp} className="!h-6 !w-6" />
                </button>}

                <Modal height={modalInstructions ? 550 : 470} open={open} onClose={() => setOpen(false)} className="max-w-sm" showCloseButton>
                    <div className="relative p-6 text-center">
                        <h3 className="mb-4 text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">Escaneie o QR Code</h3>
                        {modalInstructions && <p className="mb-4 text-sm panel-type-sm text-gray-600 panel-text-secondary">{modalInstructions}</p>}
                        <div className="relative mx-auto flex h-[214px] w-[214px] items-center justify-center rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-4" aria-busy={!qrLoaded}>
                            {!qrLoaded && <Loader className="absolute" />}
                            <img
                                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(whatsappUrl)}&format=svg`}
                                alt="QR Code para WhatsApp"
                                width={180}
                                height={180}
                                onLoad={() => setQrLoaded(true)}
                                onError={() => setQrLoaded(true)}
                                className={`h-[180px] w-[180px] transition-opacity duration-150 ${qrLoaded ? "opacity-100" : "opacity-0"}`}
                            />
                        </div>
                        <p className="mt-4 text-sm panel-type-sm text-gray-600 panel-text-secondary">Ou adicione no WhatsApp:</p>
                        <Button variant="secondary" type="button" onClick={copyPhone} className={`mx-auto mt-2 ${SUPPORT_SECONDARY_BUTTON}`} rightIcon={<PanelIcon icon={copied ? iconVariants(LucideCheck, faCheck) : iconVariants(LucideCopy, faCopy)} className={copied ? "text-green-600" : "text-gray-500 panel-text-secondary"} />}>
                            {DISPLAY_PHONE}
                        </Button>
                        <Button variant="primary" onClick={() => window.open(whatsappUrl, "_blank", "noopener,noreferrer")} className={`mt-4 w-full ${SUPPORT_PRIMARY_BUTTON}`} leftIcon={<WhatsAppButtonIcon />}>
                            Abrir WhatsApp
                        </Button>
                    </div>
                </Modal>
            </>
        );
    }
);
SupportButton.displayName = "SupportButton";
export default SupportButton;
