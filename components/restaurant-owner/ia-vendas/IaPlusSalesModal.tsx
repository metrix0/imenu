"use client";
import { useEffect, useState, type ReactNode } from "react";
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
export function IaPlusSalesHero({ action, children, compact = false, shortHeadline = false }: { action?: ReactNode; children?: ReactNode; compact?: boolean; shortHeadline?: boolean }) {
  return (
    <header className={`border-b border-[#f3d7c7] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] px-5 pb-5 pt-7 sm:px-8 sm:py-6 ${compact ? "max-[360px]:!px-3 max-[360px]:!pt-4 max-[360px]:!pb-4" : ""}`}>
      <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1fr)_265px] lg:grid-cols-[minmax(0,1fr)_310px]">
        <div className="min-w-0">
          <div className="relative h-9 w-36 max-w-[70%]">
            <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="144px" className="object-contain object-left" />
          </div>
          <h2 className="mt-4 max-w-xl !text-[25px] font-bold !leading-[1.2] tracking-tight text-gray-900 panel-text-primary sm:!text-[32px]">
            Restaurantes iMenu Plus vendem{!shortHeadline && <span className="hidden sm:inline">, em média,</span>}{" "}<strong className="font-bold text-[#c43700]"><span className={shortHeadline ? "whitespace-nowrap" : "max-sm:whitespace-nowrap"}>3 vezes</span> mais</strong>.
          </h2>
          <p className="mt-3 max-w-xl text-sm panel-type-sm leading-6 text-gray-700 panel-text-secondary">
            Venda mais, conquiste clientes que voltam a comprar e economize tempo com automações e inteligência artificial.
          </p>
          <p className="mt-3 max-w-xl text-[11px] leading-[1.5] text-gray-500 panel-text-secondary">
            Comparação<span className={shortHeadline ? undefined : "sm:hidden"}> de médias</span> baseada em dados reais do iMenu.
          </p>
          {action}
        </div>
        <div className="hidden min-w-0 md:block">
          <div className="relative aspect-[600/424] w-full">
            <Image src="/images/macbook.webp" alt="Exemplo do painel de análise de vendas do iMenu" fill sizes="(min-width: 1024px) 310px, 265px" className="object-contain" />
          </div>
        </div>
      </div>
      {children}
    </header>
  );
}

export function IaPlusSalesBenefits({ children }: { children?: ReactNode }) {
  const benefitCount = Number(IA_PLUS_BENEFITS.length);
  const threeColumnBenefitCount = 3 * Math.max(0, benefitCount - 2 * Math.ceil(benefitCount / 3));
  return (
    <div className="px-5 py-5 sm:px-8 sm:py-6">
      <h3 className="mb-3 text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">Tudo o que você ganha com o Plus</h3>
      <div className="grid gap-3 sm:grid-cols-6">
        {IA_PLUS_BENEFITS.map((benefit, index) => {
          const Icon = benefit.icon;
          return <section key={benefit.title} className={`flex min-w-0 items-start gap-3 rounded-[10px] border border-[#e2e5e9] bg-white p-3.5 ${benefitCount === 1 ? "sm:col-span-6" : index < threeColumnBenefitCount ? "sm:col-span-2" : "sm:col-span-3"}`}>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]">
              <PanelIcon icon={Icon} iconSize={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h4 className="text-sm panel-type-sm font-semibold panel-weight-medium leading-5 text-gray-900 panel-text-primary">{benefit.title}</h4>
              <p className="mt-1 text-xs panel-type-xs leading-5 text-gray-600 panel-text-secondary">{benefit.description}</p>
            </div>
          </section>;
        })}
      </div>
      <section className="mt-5 rounded-[10px] border border-[#e2e5e9] bg-[#f7f8fa] p-4">
        <h3 className="text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">+{IA_PLUS_BONUSES.length} Bônus no Plus</h3>
        <ul className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">{IA_PLUS_BONUSES.map(bonus => {
          const Icon = bonus.icon;
          return <li key={bonus.title} className="flex items-start gap-2.5 text-sm panel-type-sm text-gray-600 panel-text-secondary">
            <PanelIcon icon={Icon} iconSize={18} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
            <div><h4 className="font-semibold panel-weight-medium text-gray-900 panel-text-primary">{bonus.title}</h4><p className="mt-0.5 text-xs panel-type-xs leading-5 text-gray-500 panel-text-secondary">{bonus.description}</p></div>
          </li>;
        })}</ul>
      </section>

      {children}
    </div>
  );
}

export default function IaPlusSalesModal({ open, onClose, restaurantId, checkout = false, active = false, onPaid, contextMessage, contextFeature, coupon, source = "settings" }: {
  open: boolean; onClose: () => void; restaurantId: string; checkout?: boolean; active?: boolean; onPaid?: () => void | Promise<void>; contextMessage?: string; contextFeature?: (typeof IA_PLUS_BENEFITS)[number]["id"] | (typeof IA_PLUS_BONUSES)[number]["id"]; coupon?: string; source?: QrTableSource;
}) {
  const promoPrice = getCouponPriceLabel(coupon);
  const ContextIcon = [...IA_PLUS_BENEFITS, ...IA_PLUS_BONUSES].find(feature => feature.id === contextFeature)?.icon ?? Info;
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
    height={step ? 760 : 800}
    className={`${step ? "max-w-4xl" : "max-w-5xl"} !border-0 [&>[data-ui=modal-close]]:!rounded-full`}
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
          <IaPlusSalesHero>
            {contextMessage?.trim() && (
              <div role="note" className="mt-4 flex items-start gap-2 rounded-lg border border-[#f3d7c7] bg-white/70 px-3 py-2.5">
                <PanelIcon icon={ContextIcon} iconSize={17} className="mt-0.5 shrink-0 text-brand panel-accent" aria-hidden="true" />
                <p className="text-sm panel-type-sm leading-5 text-gray-700">{contextMessage.trim()}</p>
              </div>
            )}
          </IaPlusSalesHero>
          <IaPlusSalesBenefits>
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
          </IaPlusSalesBenefits>
        </div>

        <div className="z-20 flex shrink-0 flex-col gap-3 border-t border-[#e2e5e9] bg-white px-5 py-3 sm:pl-8 sm:pr-16 sm:py-4 lg:flex-row lg:items-center lg:justify-between xl:pr-8">
          <div className="flex min-w-0 items-center justify-between gap-3 lg:flex-1 lg:flex-row-reverse lg:gap-6">
            <div className="flex w-full min-w-0 items-center justify-between gap-3 sm:block sm:w-auto">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                {promoPrice !== null && <span className="text-sm panel-type-sm text-gray-400 line-through">{IA_PLUS_PRICE_LABEL}</span>}
                <span className="!text-[26px] font-bold panel-weight-medium tracking-tight text-gray-900 panel-text-primary">{promoPrice ?? IA_PLUS_PRICE_LABEL}</span>
                <span className="text-xs panel-type-xs text-gray-500 panel-text-secondary">{promoPrice !== null ? "1º mês" : "/mês"}</span>
              </div>
              <p className="shrink-0 text-right text-[11px] leading-4 text-gray-500 panel-text-secondary sm:mt-0.5 sm:text-left">{promoPrice !== null ? <>Via Pix<span className="sm:hidden"><br /></span><span className="hidden sm:inline"> · </span>sem renovação automática</> : <>Cartão ou Pix<span className="sm:hidden"><br /></span><span className="hidden sm:inline"> · </span>cancele quando quiser</>}</p>
            </div>
            <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className="hidden shrink-0 items-center gap-1.5 text-xs panel-type-xs text-gray-500 panel-text-secondary transition hover:text-brand sm:inline-flex">
              <PanelIcon icon={faWhatsapp} className="text-lg panel-type-lg text-green-600" />
              <span>Fale conosco</span>
            </a>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <Button type="button" variant="secondary" onClick={onClose} className="shrink-0">
              {active ? "Fechar" : "Agora não"}
            </Button>
            <Button
              type="button"
              className="min-w-0 flex-1 whitespace-nowrap max-[360px]:!px-2 lg:min-w-60"
              disabled={active}
              onClick={() => {
                setNavigated(true);
                setStep(true);
              }}
              rightIcon={!active && <PanelIcon icon={ArrowRight} aria-hidden="true" />}
            >
              {active ? "Seu iMenu Plus está ativo" : "Assinar iMenu Plus"}
            </Button>
          </div>
        </div>
      </ModalFlowStep>}
    </div>
  </Modal>;
}
