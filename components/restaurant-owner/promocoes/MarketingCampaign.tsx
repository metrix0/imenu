"use client";

import { useEffect, useRef, useState } from "react";
import { ImagePlus, Upload, Send } from "lucide-react";
import Button from "@/components/ui/Button";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Dropdown from "@/components/ui/Dropdown";
import Textarea from "@/components/ui/Textarea";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { crmRequest } from "@/lib/api/crm";

const endpoint = "/api/automations/campaigns";
const audiences = [
  { value: "recent", label: "Conversas em 30 dias" },
  { value: "customers", label: "Clientes cadastrados" },
  { value: "import", label: "Importar contatos" },
];
const labels = {
  active: "Em andamento",
  finishing: "Aguardando confirmação de envio",
  unconfirmed: "Encerrada com envios sem confirmação",
  canceled: "Cancelada",
  finished: "Concluída",
  expired: "Encerrada por alteração da oferta ou do link",
};
type Campaign = {
  id: string;
  status: keyof typeof labels;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  remaining: number;
  summary: string;
  cadence: number;
};
type Review = { count: number; recent: number; rejected: number; digest: string; message: string };

export default function MarketingCampaign({
  id,
  connected,
  offers,
  dailyLimit,
  cancelOnly = false,
}: {
  id: string;
  connected: boolean;
  offers: { value: string; label: string }[];
  dailyLimit: number;
  cancelOnly?: boolean;
}) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [audience, setAudience] = useState("recent");
  const [message, setMessage] = useState("");
  const [offer, setOffer] = useState("");
  const [cadence, setCadence] = useState("15");
  const [csv, setCsv] = useState("");
  const [image, setImage] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [cancel, setCancel] = useState(false);
  const photo = useRef<HTMLInputElement>(null),
    list = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  const finishing = campaign?.status === "finishing";
  const active = campaign?.status === "active" || finishing;
  useEffect(() => {
    if (!image) {
      setPhotoUrl("");
      return;
    }
    const url = URL.createObjectURL(image);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);
  useEffect(() => {
    let stopped = false;
    async function refresh() {
      const current = version.current;
      try {
        const result = await crmRequest(endpoint, id);
        if (!stopped && current === version.current) setCampaign(result.campaign);
      } catch {
        if (!stopped && current === version.current) setError("Não foi possível consultar a campanha.");
      }
    }
    void refresh();
    const timer = active ? setInterval(refresh, finishing ? 10000 : 60000) : undefined;
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [id, active, finishing]);

  async function submit(action: "preview" | "schedule" | "cancel") {
    if (busy) return;
    version.current++;
    setError("");
    setBusy(true);
    try {
      if (action === "cancel" && campaign) {
        const result = await crmRequest(endpoint + "?campaign=" + campaign.id, id, { method: "DELETE" });
        setCampaign(result.campaign);
        setCancel(false);
        return;
      }
      const body = new FormData();
      for (const [key, value] of Object.entries({
        audience,
        cadence,
        message,
        offer,
        csv: audience === "import" ? csv : "",
        consent: consent ? "yes" : "",
        digest: review?.digest ?? "",
      }))
        body.set(key, value);
      if (image) body.set("image", image);
      const result = await crmRequest(endpoint + "?action=" + action, id, { method: "POST", body });
      if (action === "preview") setReview(result);
      else {
        setReview(null);
        setCampaign(result.campaign);
        setConsent(false);
        setImage(null);
        setCsv("");
        setMessage("");
        setOffer("");
        setAudience("recent");
      }
    } catch (e) {
      setReview(null);
      setCancel(false);
      setError(e instanceof Error ? e.message : "Não foi possível processar a campanha.");
    } finally {
      version.current++;
      setBusy(false);
    }
  }
  if (cancelOnly && !active) return null;
  const paused = !finishing && (cancelOnly || !connected);
  return (
    <ConfigurationCard
      title="Campanha pelo WhatsApp"
      collapse={{ defaultOpen: false }}
      description={
        active
          ? (paused ? "Pausada" : labels[campaign.status]) + " · " + campaign.sent + " de " + campaign.total + " com envio confirmado"
          : "Envie uma mensagem com foto, promoção ou cupom para seus clientes."
      }
    >
      <div className="space-y-4 text-sm panel-type-sm">
        {campaign && (
          <div className="space-y-1 break-words rounded-lg bg-gray-50 p-3">
            <p className="font-medium">
              {active && paused ? "Pausada" : labels[campaign.status]} · {campaign.summary}
            </p>
            <p className="text-xs panel-text-secondary">
              {campaign.sent} {campaign.sent === 1 ? "enviado" : "enviados"} ·{" "}
              {campaign.failed} {campaign.failed === 1 ? "falha" : "falhas"} ·{" "}
              {campaign.skipped} {campaign.skipped === 1 ? "ignorado" : "ignorados"} ·{" "}
              {campaign.remaining} na fila
            </p>
          </div>
        )}
        {finishing ? (
          <p>O último envio já foi iniciado. Você pode fechar esta página.</p>
        ) : active ? (
          <>
            {paused ? (
              <p>Os envios serão retomados quando o iMenu Plus estiver ativo e o WhatsApp conectado.</p>
            ) : (
              <p>
                Intervalo mínimo de {campaign.cadence} min. A campanha continua com esta página fechada e
                respeita o limite diário do restaurante.
              </p>
            )}
            <Button variant="secondary" onClick={() => setCancel(true)}>
              Cancelar campanha
            </Button>
          </>
        ) : (
          <fieldset disabled={busy || !!review} className="min-w-0 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Dropdown
                label="Destinatários"
                options={audiences}
                value={audience}
                onChange={(e) => {
                  setAudience(e.target.value);
                  setConsent(false);
                }}
              />
              <Dropdown
                label="Intervalo entre envios"
                value={cadence}
                onChange={(e) => setCadence(e.target.value)}
                options={["15", "30", "60"].map((value) => ({ value, label: value + " minutos" }))}
              />
            </div>
            {audience === "import" && (
              <div className="space-y-2">
                <input
                  hidden
                  type="file"
                  ref={list}
                  accept=".txt,.csv"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    setConsent(false);
                    setCsv("");
                    setError("");
                    if (file.size > 500000) {
                      setError("Use uma lista de até 500 KB.");
                      return;
                    }
                    try {
                      setCsv(await file.text());
                      setConsent(false);
                    } catch {
                      setError("Não foi possível ler a lista.");
                    }
                  }}
                />
                <Button
                  variant="secondary"
                  leftIcon={<PanelIcon icon={Upload} />}
                  onClick={() => list.current?.click()}
                >
                  Importar CSV ou TXT
                </Button>
                <Textarea
                  aria-label="Telefones com DDD"
                  rows={3}
                  maxLength={500000}
                  className="block w-full rounded-lg border panel-control-border p-3"
                  placeholder="Ou cole um telefone com DDD por linha"
                  value={csv}
                  onChange={(e) => {
                    setCsv(e.target.value);
                    setConsent(false);
                  }}
                />
                <p className="text-xs panel-text-secondary">
                  Até 5.000 clientes por campanha. Cole um telefone com DDD por linha ou use um CSV com a
                  coluna Telefone, Celular ou WhatsApp. A lista vale só para esta campanha.
                </p>
              </div>
            )}
            <label className="block text-xs font-medium">
              Mensagem
              <Textarea
                value={message}
                maxLength={600}
                rows={3}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Escreva a mensagem da campanha"
                className="mt-1.5 block w-full rounded-lg border panel-control-border p-3 text-sm font-normal"
              />
            </label>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1 basis-60">
                <Dropdown
                  label="Promoção ou cupom"
                  options={[{ value: "", label: "Somente link do cardápio" }, ...offers]}
                  value={offer}
                  onChange={(e) => setOffer(e.target.value)}
                />
              </div>
              <input
                ref={photo}
                hidden
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  if (file.size > 5242880) {
                    setError("Use uma foto de até 5 MB.");
                    return;
                  }
                  setImage(file);
                  setError("");
                }}
              />
              {photoUrl && (
                <img src={photoUrl} alt="Foto da campanha" className="size-11 rounded-lg object-cover" />
              )}
              <Button
                size="field"
                variant="secondary"
                leftIcon={<PanelIcon icon={ImagePlus} />}
                onClick={() => (image ? setImage(null) : photo.current?.click())}
              >
                {image ? "Remover foto" : "Adicionar foto"}
              </Button>
            </div>
            <p className="text-xs panel-text-secondary">
              Prioridade para quem conversou nos últimos 30 dias. Até {dailyLimit} envios por dia, incluindo
              automações. O link e a opção de sair são incluídos automaticamente.
            </p>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 accent-brand"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Confirmo que estes clientes autorizaram ofertas por WhatsApp.
            </label>
            <Button
              disabled={
                busy || !connected || !consent || !message.trim() || (audience === "import" && !csv.trim())
              }
              loading={busy && !review}
              onClick={() => void submit("preview")}
            >
              Revisar campanha
            </Button>
          </fieldset>
        )}
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
      </div>
      <ConfirmModal
        open={Boolean(review)}
        title="Iniciar campanha?"
        icon={Send}
        variant="primary"
        inlineActions
        contentHeight={photoUrl ? 380 : 270}
        cancelLabel="Voltar"
        isLoading={busy}
        confirmLabel="Iniciar campanha"
        onClose={() => {
          if (!busy) setReview(null);
        }}
        onConfirm={() => void submit("schedule")}
        description={
          review && (
            <span>
              {review.count} {review.count === 1 ? "destinatário" : "destinatários"} ·{" "}
              {review.recent} com conversa nos últimos 30 dias. Intervalo mínimo de {cadence} min.
              {review.rejected > 0 ? " Linhas inválidas ou excluídas: " + review.rejected + "." : ""}
            </span>
          )
        }
        content={
          <div className="space-y-2 break-words text-sm">
            {photoUrl && (
              <img className="h-24 w-full rounded-lg object-contain" alt="Foto selecionada" src={photoUrl} />
            )}
            <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-left [overflow-wrap:anywhere]">
              {review?.message}
            </p>
          </div>
        }
      />
      <ConfirmModal
        open={cancel}
        title="Cancelar campanha?"
        description="Os próximos envios serão interrompidos. As mensagens já iniciadas podem ser entregues."
        isLoading={busy}
        confirmLabel="Cancelar campanha"
        cancelLabel="Voltar"
        onConfirm={() => void submit("cancel")}
        onClose={() => {
          if (!busy) setCancel(false);
        }}
      />
    </ConfigurationCard>
  );
}
