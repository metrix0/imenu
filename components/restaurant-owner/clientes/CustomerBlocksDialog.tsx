"use client";

import { useEffect, useState } from "react";
import { Ban, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import DataTable from "@/components/ui/DataTable";
import Dropdown from "@/components/ui/Dropdown";
import Combobox from "@/components/ui/Combobox";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import Modal from "@/components/ui/Modal";
import Pagination from "@/components/ui/Pagination";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { crmRequest } from "@/lib/api/crm";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import type { CustomerRow } from "@/lib/services/crm";
import { normalizeCustomerPhone } from "@/lib/services/crmRules";

type Contact = Pick<CustomerRow, "phone" | "name">;
type Block = Contact & { created_at: string; expires_at: string | null };
const endpoint = "/api/customers/blocks";
const date = (value: string) => new Date(value).toLocaleDateString("pt-BR");
const label = (contact: Contact) => [contact.name, formatPhone(contact.phone)].filter(Boolean).join(" · ");

export default function CustomerBlocksDialog({ dialogOpen, restaurantId, profile, onClose, onChange }: {
  dialogOpen: boolean;
  restaurantId: string;
  profile: Contact | null;
  onClose: () => void;
  onChange: (message: string) => void;
}) {
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [contact, setContact] = useState(profile);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<{ customers: Contact[]; total: number } | null>(null);
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const numeric = /^[+()\d.\s-]+$/.test(search);
  const phone = contact?.phone ?? (numeric ? normalizeCustomerPhone(search) : null);
  const blocked = blocks?.some(b => b.phone === phone);

  useEffect(() => {
    const controller = new AbortController();
    void crmRequest(endpoint, restaurantId, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setBlocks(data); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [restaurantId]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const term = numeric ? search.replace(/\D/g, "") : search.trim();
    const timer = setTimeout(() => {
      void crmRequest(`/api/customers?search=${encodeURIComponent(term)}&page=${page + 1}`, restaurantId, { signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) setResults(data); })
        .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [restaurantId, open, numeric, search, page]);

  function edit(value: string) {
    setContact(null);
    setSearch(value);
    setPage(0);
    setResults(null);
    setError("");
  }

  async function update(target: string, remove: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setBlocks(await crmRequest(endpoint, restaurantId, {
        method: remove ? "DELETE" : "POST",
        body: JSON.stringify({ phone: target, days }),
      }));
      onChange(remove ? "Cliente desbloqueado." : "Cliente bloqueado.");
      setContact(null);
      setSearch("");
      setResults(null);
      setDays(0);
      setPage(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar os bloqueios.");
    } finally {
      setBusy(false);
    }
  }

  return <Modal open={dialogOpen} onClose={() => { if (!busy) onClose(); }} height={560} fixedHeight className="!max-w-3xl max-sm:!h-[600px] max-sm:!max-h-[min(600px,calc(100dvh-24px))]" showCloseButton>
    <div className="flex h-full flex-col gap-5 p-5 sm:p-6">
      <div>
        <h2 className="pr-7 text-lg panel-type-lg font-semibold panel-text-primary">Clientes bloqueados</h2>
        <p className="mt-1 text-sm panel-text-secondary">Estes números não podem fazer novos pedidos na sua loja.</p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_170px_auto]">
        <div className="min-w-0 max-sm:col-span-2">
          <Combobox
            label="Cliente ou telefone com DDD" listLabel="Clientes" icon={<PanelIcon icon={Search} />}
            placeholder="Nome ou telefone" autoComplete="off" disabled={!blocks || busy} clearable
            value={contact ? label(contact) : search} openOnFocus={!contact}
            onOpenChange={next => {
              setOpen(next);
              if (!next) setResults(null);
            }}
            onChange={edit} onSelect={setContact}
            options={results?.customers ?? []} optionKey={c => c.phone}
            renderOption={c => <>
              <span className="truncate font-medium">{c.name || "Sem nome"}</span>
              <span className="panel-text-secondary">{formatPhone(c.phone)}</span>
            </>}
            footer={results && results.total > 25 &&
              <Pagination page={page} pageCount={Math.ceil(results.total / 25)} onChange={setPage} />}
          />
        </div>
        <Dropdown label="Duração" disabled={busy || blocked} value={days} onChange={e => setDays(Number(e.target.value))}
          options={[{ value: 0, label: "Sem prazo" }, { value: 1, label: "24 horas" }, { value: 7, label: "7 dias" }, { value: 30, label: "30 dias" }]} />
        <Button size="field" loading={busy} disabled={!blocks || !phone} leftIcon={blocked ? undefined : <PanelIcon icon={Ban} />}
          onClick={() => phone && void update(phone, !!blocked)}>{blocked ? "Desbloquear" : "Bloquear"}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {(blocks || !error) && <div className="min-h-40 flex-1 overflow-y-auto [&_table]:table-fixed max-sm:[&_thead]:sr-only
        max-sm:[&_tbody_tr]:grid max-sm:[&_tbody_tr]:grid-cols-[minmax(0,1fr)_auto] max-sm:[&_tbody_tr]:items-center
        max-sm:[&_tbody_tr]:border-b max-sm:[&_tbody_tr]:border-[#e2e5e9] max-sm:[&_tbody_tr:last-child]:border-b-0
        max-sm:[&_tbody_tr]:gap-y-3 max-sm:[&_tbody_tr]:p-3 max-sm:[&_td]:border-b-0 max-sm:[&_td]:!p-0 max-sm:[&_td[colspan]]:col-span-2">
        <DataTable rows={blocks ?? []} loading={!blocks} rowKey={b => b.phone} emptyMessage="Nenhum cliente bloqueado."
          columns={[
            {
              key: "phone", label: "Cliente", className: "max-sm:col-span-2",
              render: b => <div className="flex items-center gap-3">
                <InitialsAvatar name={b.name} colorKey={b.phone} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-gray-900 panel-text-primary" title={b.name || "Sem nome"}>{b.name || "Sem nome"}</p>
                  <p className="mt-1 whitespace-nowrap text-gray-500 panel-text-secondary">{formatPhone(b.phone)}</p>
                </div>
              </div>,
            },
            {
              key: "period", label: "Período do bloqueio", className: "sm:w-52",
              render: b => <>
                <p>Desde {date(b.created_at)}</p>
                <p className="mt-1 panel-text-secondary">{b.expires_at ? "Até " + date(b.expires_at) : "Sem prazo"}</p>
              </>,
            },
            {
              key: "actions", label: "Ação", className: "sm:w-36 text-right",
              render: b => <Button variant="secondary" disabled={busy} onClick={() => void update(b.phone, true)}>Desbloquear</Button>,
            },
          ]} />
      </div>}
    </div>
  </Modal>;
}
