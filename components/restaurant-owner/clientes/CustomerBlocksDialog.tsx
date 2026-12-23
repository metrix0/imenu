"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Ban, Search } from "lucide-react";
import Button from "@/components/ui/Button";
import DataTable from "@/components/ui/DataTable";
import Dropdown from "@/components/ui/Dropdown";
import Input from "@/components/ui/Input";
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

export default function CustomerBlocksDialog({ restaurantId, profile, onClose, onChange }: {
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
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const numeric = /^[+()\d.\s-]+$/.test(search);
  const phone = contact?.phone ?? (numeric ? normalizeCustomerPhone(search) : null);
  const blocked = blocks?.some(b => b.phone === phone);
  const visible = open && !!results?.customers.length;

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
    setOpen(true);
    setError("");
  }

  async function update(target: string, remove: boolean) {
    if (busy) return;
    setBusy(true);
    setOpen(false);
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

  return <Modal open onClose={() => { if (!busy) onClose(); }} height={560} fixedHeight className="!max-w-3xl max-sm:!h-[600px] max-sm:!max-h-[min(600px,calc(100dvh-24px))]" showCloseButton>
    <div className="flex h-full flex-col gap-5 p-5 sm:p-6">
      <div>
        <h2 className="pr-7 text-lg panel-type-lg font-semibold panel-text-primary">Clientes bloqueados</h2>
        <p className="mt-1 text-sm panel-text-secondary">Estes números não podem fazer novos pedidos na sua loja.</p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[minmax(0,1fr)_170px_auto]">
        <div className="relative min-w-0 max-sm:col-span-2" onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }} onKeyDown={e => {
          if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const options = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
            const index = options.indexOf(e.target as HTMLButtonElement);
            if (e.key === "ArrowDown") options[index + 1]?.focus();
            else if (index > 0) options[index - 1].focus();
            else e.currentTarget.querySelector("input")?.focus();
          }
        }}>
          <Input ref={input} label="Cliente ou telefone com DDD" icon={<PanelIcon icon={Search} />} autoComplete="off"
            role="combobox" aria-expanded={visible} aria-controls={listId} aria-autocomplete="list"
            placeholder="Nome ou telefone" disabled={!blocks || busy} value={contact ? label(contact) : search}
            onFocus={() => { if (!contact) setOpen(true); }} onChange={e => edit(e.target.value)} onClear={() => { edit(""); input.current?.focus(); }} />
          {visible && <div data-ui="dropdown-menu" className="absolute inset-x-0 top-full z-30 mt-2 max-h-60 overflow-y-auto rounded-lg border border-[#e2e5e9] bg-white p-1.5 shadow-lg">
            <div id={listId} role="listbox" aria-label="Clientes">
              {results.customers.map(c => <button key={c.phone} type="button" role="option" aria-selected={contact?.phone === c.phone}
                onMouseDown={e => e.preventDefault()} onClick={() => { setContact(c); setOpen(false); }}
                className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-3 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-[#f5f5f5] focus:bg-[#fff1ea]">
                <span className="truncate font-medium">{c.name || "Sem nome"}</span>
                <span className="panel-text-secondary">{formatPhone(c.phone)}</span>
              </button>)}
            </div>
            {results.total > 25 && <Pagination page={page} pageCount={Math.ceil(results.total / 25)} onChange={setPage} />}
          </div>}
        </div>
        <Dropdown label="Duração" disabled={busy || blocked} value={days} onChange={e => setDays(Number(e.target.value))}
          options={[{ value: 0, label: "Sem prazo" }, { value: 1, label: "24 horas" }, { value: 7, label: "7 dias" }, { value: 30, label: "30 dias" }]} />
        <Button size="field" loading={busy} disabled={!blocks || !phone} leftIcon={blocked ? undefined : <PanelIcon icon={Ban} />}
          onClick={() => phone && void update(phone, !!blocked)}>{blocked ? "Desbloquear" : "Bloquear"}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {(blocks || !error) && <div className="min-h-40 flex-1 overflow-y-auto">
        <DataTable rows={blocks ?? []} loading={!blocks} rowKey={b => b.phone} emptyMessage="Nenhum cliente bloqueado."
          columns={[{ key: "phone", label: "Bloqueios ativos", render: b => <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-auto basis-40 [overflow-wrap:anywhere]">
              {b.name && <p className="font-medium">{b.name}</p>}
              <p>{formatPhone(b.phone)}</p>
              <p className="mt-1 panel-text-secondary">{date(b.created_at)} · <span className="whitespace-nowrap">{b.expires_at ? "Até " + date(b.expires_at) : "Sem prazo"}</span></p>
            </div>
            <Button variant="secondary" disabled={busy} onClick={() => void update(b.phone, true)}>Desbloquear</Button>
          </div> }]} />
      </div>}
    </div>
  </Modal>;
}
