"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import {
  ArrowRight,
  Sparkles,
  Info,
} from "lucide-react";
import Modal from "@/components/ui/Modal";
import ModalFlowStep from "@/components/ui/ModalFlowStep";
import Button from "@/components/ui/Button";
import QrCodeMesaCheckoutModal from "@/components/restaurant-owner/mesas/QrCodeMesaCheckoutModal";
import { IA_PLUS_BENEFITS, IA_PLUS_BONUSES, IA_PLUS_PRICE_LABEL } from "@/lib/addons/products";
import { getCouponPriceLabel } from "@/lib/addons/promoQr";
import type { QrTableSource } from "@/lib/qr-table/types";
import { usePlusExposure } from "@/lib/analytics/plusExposure";

const SUPPORT_URL =
  "https://wa.me/5519997235394?text=Ol%C3%A1%2C%20tenho%20uma%20d%C3%BAvida%20sobre%20o%20iMenu%20Plus.";

export function IaPlusDetails() {
  return <>
    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary">iMenu Plus</h2>
    <p className="mt-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">Marketing e inteligência artificial para ajudar seu restaurante a vender mais.</p>
    <ul className="mt-5 space-y-4">{IA_PLUS_BENEFITS.map(benefit => {
      const Icon = benefit.icon;
      return <li key={benefit.title} className="flex gap-3">
        <PanelIcon icon={Icon} iconSize={20} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
        <div><h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">{benefit.title}</h3><p className="mt-1 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">{benefit.description}</p></div>
      </li>;
    })}</ul>
    <h3 className="mt-5 text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">+{IA_PLUS_BONUSES.length} Bônus no Plus</h3>
    <ul className="mt-3 space-y-3 text-sm panel-type-sm text-gray-600 panel-text-secondary">{IA_PLUS_BONUSES.map(bonus => {
      const Icon = bonus.icon;
      return <li key={bonus.title} className="flex items-center gap-2">
        <PanelIcon icon={Icon} iconSize={18} className="shrink-0 text-brand panel-accent" aria-hidden="true" />
        {bonus.title}
      </li>;
    })}</ul>
    <p className="mt-5 text-sm panel-type-sm text-gray-600 panel-text-secondary"><strong className="text-2xl panel-type-2xl text-gray-900 panel-text-primary">{IA_PLUS_PRICE_LABEL}</strong> /mês · Cartão ou Pix</p>
    <p className="mt-2 text-xs panel-type-xs text-gray-500 panel-text-secondary">Cartão com renovação mensal; Pix libera um mês de acesso. Cancele quando quiser. Você revisa cada mudança antes de aplicar.</p>
  </>;
}
export function IaPlusLimitMessage({ onCheckout }: {
  onCheckout: () => void;
}) {
  const exposureRef = usePlusExposure("assistant_limit");
  return <article ref={exposureRef} aria-label="Limite gratuito do Assistente IA" className="mx-auto my-5 max-w-2xl rounded-xl panel-radius-card border panel-control-border border-brand/20 bg-white p-5">
    <div className="mb-4 flex items-center gap-2 text-sm panel-type-sm font-medium text-brand panel-accent">
      <PanelIcon icon={Sparkles} iconSize={18} />
      <span>Seu limite gratuito foi atingido. Adquira iMenu Plus para continuar.</span>
    </div>
    <IaPlusDetails />
    <div className="mt-5 flex flex-wrap gap-2">
      <Button onClick={onCheckout}>Assinar iMenu Plus</Button>
    </div>
  </article>;
}
export default function IaPlusSalesModal({ open, onClose, restaurantId, checkout = false, active = false, onPaid, contextMessage, contextFeature, coupon, source = "settings" }: {
  open: boolean; onClose: () => void; restaurantId: string; checkout?: boolean; active?: boolean; onPaid?: () => void | Promise<void>; contextMessage?: string; contextFeature?: (typeof IA_PLUS_BENEFITS)[number]["id"] | (typeof IA_PLUS_BONUSES)[number]["id"]; coupon?: string; source?: QrTableSource;
}) {
  const promoPrice = getCouponPriceLabel(coupon);
  const ContextIcon = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES].find(feature => feature.id === contextFeature)?.icon ?? Info;
  const benefitCount = Number(IA_PLUS_BENEFITS.length);
  const threeColumnBenefitCount = 3 * Math.max(0, benefitCount - 2 * Math.ceil(benefitCount / 3));
  const [step, setStep] = useState(checkout);
  const [navigated, setNavigated] = useState(false);
  const exposureRef = usePlusExposure("sales_modal", open && !step);

  useEffect(() => {
    if (open) {
      setStep(checkout);
      setNavigated(false);
    }
  }, [open, checkout]);

  return <Modal
    open={open}
    onClose={onClose}
    fixedHeight
    height={step ? 760 : 720}
    className="max-w-4xl !border-0 [&>[data-ui=modal-close]]:!rounded-full"
    bodyClassName="flex flex-1 flex-col !overflow-hidden"
    showCloseButton
  >
    <div ref={exposureRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {step ? <ModalFlowStep key="checkout" animate>
        <QrCodeMesaCheckoutModal
          open
          embedded
          restaurantId={restaurantId}
          source={source}
          productKey="ia_plus"
          coupon={coupon}
          onClose={onClose}
          onBack={() => setStep(false)}
          onPaid={onPaid}
        />
      </ModalFlowStep> : <ModalFlowStep key="sales" reverse animate={navigated}>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <header className="bg-gradient-to-br from-white to-orange-50/60 px-5 pb-6 pt-7 sm:px-8 sm:pb-7 sm:pt-8">
            <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_360px] md:items-center">
            <div className="min-w-0">
            <div className="relative h-10 w-44 max-w-[70%]">
              <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="176px" className="object-contain object-left" />
            </div>
            <div className="mt-5 grid gap-4">
              <div className="min-w-0">
                <h2 className="text-2xl panel-type-2xl font-bold panel-weight-medium leading-tight tracking-tight text-gray-900 panel-text-primary sm:text-3xl">
                  Venda mais com iMenu Plus
                </h2>
                <p className="mt-3 max-w-xl text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">
                  Marketing, Assistente IA e Vendas IA para o seu restaurante.
                </p>
              </div>
              <div className="shrink-0">
                <div className="flex items-baseline gap-1.5">
                  {promoPrice !== null && <span className="text-base panel-type-base text-gray-400 line-through">{IA_PLUS_PRICE_LABEL}</span>}
                  <span className="text-3xl panel-type-3xl font-bold panel-weight-medium tracking-tight text-gray-900 panel-text-primary">{promoPrice ?? IA_PLUS_PRICE_LABEL}</span>
                  <span className="text-sm panel-type-sm text-gray-500 panel-text-secondary">{promoPrice !== null ? "1º mês" : "/mês"}</span>
                </div>
                <p className="mt-1.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">{promoPrice !== null ? "Primeiro mês via Pix · sem renovação automática" : "Cancele quando quiser"}</p>
              </div>
            </div>
            {contextMessage?.trim() && (
              <div role="note" className="mt-5 flex items-start gap-3">
                <PanelIcon icon={ContextIcon} iconSize={17} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
                <p className="text-sm panel-type-sm leading-6 text-gray-700">{contextMessage.trim()}</p>
              </div>
            )}
            </div>
            <div className="relative hidden aspect-[600/424] w-full md:block">
              <Image src="/images/macbook.webp" alt="Painel de análise de vendas do iMenu em um MacBook" fill sizes="360px" className="object-contain" />
            </div>
            </div>
          </header>

          <div className="px-5 py-6 sm:px-8">
            <div className="grid gap-5 sm:grid-cols-6">
              {IA_PLUS_BENEFITS.map((benefit, index) => {
                const Icon = benefit.icon;
                return <section key={benefit.title} className={`min-w-0 ${benefitCount === 1 ? "sm:col-span-6" : index < threeColumnBenefitCount ? "sm:col-span-2" : "sm:col-span-3"}`}>
                  <div className="flex flex-col items-start gap-3 text-brand panel-accent">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg panel-radius-card bg-brand/5">
                      <PanelIcon icon={Icon} iconSize={21} aria-hidden="true" />
                    </span>
                    <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium leading-5 text-gray-900 panel-text-primary">{benefit.title}</h3>
                  </div>
                  <p className="mt-2 text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary">{benefit.description}</p>
                </section>;
              })}
              <section className="mt-1 pt-5 sm:col-span-6">
                <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">+{IA_PLUS_BONUSES.length} Bônus no Plus</h3>
                <ul className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">{IA_PLUS_BONUSES.map(bonus => {
                  const Icon = bonus.icon;
                  return <li key={bonus.title} className="flex gap-3 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                    <PanelIcon icon={Icon} iconSize={21} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
                    <div><h4 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">{bonus.title}</h4><p className="mt-1 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">{bonus.description}</p></div>
                  </li>;
                })}</ul>
              </section>
            </div>

            {!active && (
              <p className="mt-5 pt-4 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">
                Ao continuar, você concorda com os{" "}
                <Link
                  href="/restaurante/dados/termos/ia-plus"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  Termos do iMenu Plus
                </Link>{" "}
                e a cobrança recorrente só é ativada se você escolher cartão.
              </p>
            )}
          </div>
        </div>

        <div className="z-20 flex shrink-0 flex-col gap-3 bg-white px-5 py-4 sm:flex-row sm:items-center sm:px-8">
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hidden items-center gap-2 text-sm panel-type-sm text-gray-500 panel-text-secondary transition hover:text-brand sm:mr-auto sm:inline-flex"
          >
            <PanelIcon icon={faWhatsapp} className="text-lg panel-type-lg text-green-600" />
            <span>Fale conosco</span>
          </a>
          <Button type="button" variant="secondary" onClick={onClose}>
            Agora não
          </Button>
          <Button
            type="button"
            className="w-full gap-2 sm:w-auto sm:min-w-64"
            disabled={active}
            onClick={() => {
              setNavigated(true);
              setStep(true);
            }}
           rightIcon={!active && <PanelIcon icon={ArrowRight} aria-hidden="true" />}>
            {active ? "Seu iMenu Plus está ativo" : "Assinar iMenu Plus"}
          </Button>
        </div>
      </ModalFlowStep>}
    </div>
  </Modal>;
}
