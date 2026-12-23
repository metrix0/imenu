"use client";

import { useEffect, useState } from "react";
import { Ban, Plus, Search } from "lucide-react";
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

type Contact = Pick<CustomerRow, "phone" | "name" | "blocked">;
type Block = Contact & { created_at: string; expires_at: string | null; reason: string | null };
const endpoint = "/api/customers/blocks";
const date = (value: string) => new Date(value).toLocaleDateString("pt-BR");

export default function CustomerBlocksDialog({ restaurantId, profile, onClose, onChange }: {
  restaurantId: string;
  profile: Contact | null;
  onClose: () => void;
  onChange: (message: string) => void;
}) {
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [contact, setContact] = useState(profile);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [results, setResults] = useState<{ customers: Contact[]; total: number } | null>(null);
  const [days, setDays] = useState(0);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const phone = /^[+()\d.\s-]+$/.test(search) ? normalizeCustomerPhone(search) : null;

  useEffect(() => {
    if (profile || contact || (!picking && blocks)) return;
    const controller = new AbortController();
    setError("");
    setResults(null);
    const term = /^[+()\d.\s-]+$/.test(search) ? search.replace(/\D/g, "") : search.trim();
    const timer = setTimeout(() => {
      const url = picking ? `/api/customers?search=${encodeURIComponent(term)}&page=${page + 1}` : endpoint;
      void crmRequest(url, restaurantId, { signal: controller.signal })
        .then(data => {
          if (!controller.signal.aborted) {
            if (picking) setResults(data);
            else setBlocks(data);
          }
        })
        .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    }, picking ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [restaurantId, profile, contact, picking, blocks, search, page]);

  async function update(target: Contact, remove: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setBlocks(await crmRequest(endpoint, restaurantId, {
        method: remove ? "DELETE" : "POST",
        body: JSON.stringify({ phone: target.phone, days, reason }),
      }));
      onChange(remove ? "Cliente desbloqueado." : "Cliente bloqueado.");
      if (profile) onClose();
      else {
        setContact(null);
        setPicking(false);
        setReason("");
        setDays(0);
        setSearch("");
        setPage(0);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível atualizar os bloqueios.");
    } finally {
      setBusy(false);
    }
  }

  function back() {
    setError("");
    if (profile) onClose();
    else if (contact) { setContact(null); setReason(""); setDays(0); }
    else setPicking(false);
  }

  const title = contact?.blocked ? "Desbloquear cliente" : contact || picking ? "Bloquear cliente" : "Clientes bloqueados";
  return <Modal open onClose={() => { if (!busy) onClose(); }} height={560} className="max-w-lg" showCloseButton>
    <div className="flex flex-col gap-4 p-5 sm:p-6 [&>button]:self-start">
      <div>
        <h2 className="pr-7 text-lg panel-type-lg font-semibold panel-text-primary">{title}</h2>
        {!picking && !contact && <p className="mt-1 text-sm panel-text-secondary">Estes números não podem fazer novos pedidos na sua loja.</p>}
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {contact ? <>
        <div className="rounded-lg bg-[#f5f5f5] px-4 py-3 text-sm">
          {contact.name && <p className="break-words font-medium">{contact.name}</p>}
          <p>{formatPhone(contact.phone)}</p>
        </div>
        {contact.blocked ? <p className="text-sm">Este número poderá voltar a fazer pedidos na sua loja.</p> : <>
          <Dropdown label="Duração do bloqueio" disabled={busy} value={days} onChange={e => setDays(Number(e.target.value))}
            options={[{ value: 0, label: "Até desbloquear" }, { value: 1, label: "24 horas" }, { value: 7, label: "7 dias" }, { value: 30, label: "30 dias" }]} />
          <Input label="Motivo (opcional)" placeholder="Ex.: pedido falso" maxLength={200} disabled={busy} value={reason} onChange={e => setReason(e.target.value)} />
        </>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={back}>{profile ? "Cancelar" : "Voltar"}</Button>
          <Button loading={busy} onClick={() => void update(contact, !!contact.blocked)}>{contact.blocked ? "Desbloquear" : "Bloquear"}</Button>
        </div>
      </> : picking ? <>
        <Input label="Buscar cliente ou digitar telefone com DDD" icon={<PanelIcon icon={Search} />}
          placeholder="Nome ou telefone" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
        {phone && <Button leftIcon={<PanelIcon icon={Ban} />} disabled={blocks?.some(b => b.phone === phone)}
          onClick={() => setContact({ phone, name: results?.customers.find(c => c.phone === phone)?.name ?? null })}>
          {blocks?.some(b => b.phone === phone) ? "Número já bloqueado" : `Bloquear ${formatPhone(phone)}`}
        </Button>}
        {(!phone || !!results?.customers.length) && <div className="max-h-64 overflow-y-auto">
          <DataTable rows={results?.customers ?? []} loading={!results && !error} rowKey={c => c.phone}
            emptyMessage="Nenhum cliente encontrado." onRowClick={c => { if (!c.blocked) setContact(c); }}
            columns={[{ key: "name", label: "Clientes", render: c => <>
              <p className="break-all font-medium">{c.name || "Sem nome"}</p>
              <p className="panel-text-secondary">{formatPhone(c.phone)}{c.blocked && " · Bloqueado"}</p>
            </> }]} />
        </div>}
        {results && results.total > 25 && <Pagination page={page} pageCount={Math.ceil(results.total / 25)} onChange={setPage} />}
        <Button variant="secondary" onClick={back}>Voltar</Button>
      </> : <>
        <Button leftIcon={<PanelIcon icon={Plus} />} disabled={!blocks || busy} onClick={() => setPicking(true)}>Bloquear cliente</Button>
        <DataTable rows={blocks ?? []} loading={!blocks && !error} rowKey={b => b.phone} emptyMessage="Nenhum cliente bloqueado."
          columns={[{ key: "phone", label: "Bloqueios ativos", render: b => <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-auto basis-40 [overflow-wrap:anywhere]">
              {b.name && <p className="font-medium">{b.name}</p>}
              <p>{formatPhone(b.phone)}</p>
              <p className="mt-1 panel-text-secondary">{date(b.created_at)} · <span className="whitespace-nowrap">{b.expires_at ? "Até " + date(b.expires_at) : "Sem prazo"}</span></p>
              {b.reason && <p className="mt-1 panel-text-secondary">{b.reason}</p>}
            </div>
            <Button variant="secondary" disabled={busy} onClick={() => void update(b, true)}>Desbloquear</Button>
          </div> }]} />
      </>}
    </div>
  </Modal>;
}
