import { createHash, randomUUID } from "node:crypto";
import { query, withTransaction } from "@/lib/database/sql";
import { readAutomationSettings } from "./crmRules";
import { automationOffers, type Offer } from "./crmAutomations";
import { normalizeAutomationPhone } from "./automationRecipient";
import { restaurantChatBlacklistSql, normalizeWhatsAppBlacklistPhone } from "./whatsappBlacklist";
import { checkWahaPhoneExists, sendWahaImage, sendWahaText, getIMenuPublicUrl } from "./wahaClient";

export class CampaignError extends Error {}

// Only read a declared phone column from multi-column files. Other fields
// (notably CPF) can look exactly like a valid Brazilian mobile number.
function csvFields(line: string, separator: string) {
  const fields: string[] = [];
  let field = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === separator && !quoted) {
      fields.push(field.trim());
      field = "";
    } else field += ch;
  }
  if (quoted) throw new CampaignError("Confira as aspas da lista. Use um contato por linha.");
  fields.push(field.trim());
  return fields;
}

export function importedPhones(raw: string) {
  const phones = new Set<string>();
  let rejected = 0;
  const lines = raw.split(/\r\n?|\n/).filter((line) => line.trim());
  if (!lines.length) return { phones: [], rejected };
  const separator = lines[0].includes(";") ? ";" : lines[0].includes("\t") ? "\t" : ",";
  const headers = csvFields(lines[0], separator);
  const columns = headers.flatMap((h, i) =>
    /^(telefone|celular|whatsapp|fone|phone)(?:\s+(?:com\s+)?\(?ddd\)?)?$/i.test(h) ? [i] : []);
  if (columns.length > 1 || (!columns.length && (headers.length > 1 || /[a-z]/i.test(headers[0]))))
    throw new CampaignError("Use uma única coluna chamada Telefone, Celular ou WhatsApp.");
  if (columns.length) lines.shift();
  for (const line of lines) {
    const fields = csvFields(line, separator);
    const cell = fields[columns[0] ?? 0] || "";
    const number = fields.length === headers.length && /^\+?[\d(). -]+$/.test(cell)
      ? normalizeAutomationPhone(cell) : null;
    const phone = number ? normalizeWhatsAppBlacklistPhone(number) : null;
    if (phone) phones.add(phone);
    else rejected++;
  }
  return { phones: [...phones], rejected };
}

const table = "imenu_private.marketing_campaigns";
const activePlus = `EXISTS (SELECT 1 FROM restaurant_addons p WHERE p.restaurant_id=m.restaurant_id
  AND p.product_key='ia_plus' AND public.imenu_plus_has_access(p, now()))`;
const sinceMidnight =
  "date_trunc('day',now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'";
const marketingKinds = "('cart','reactivation','habit','loyalty','campaign')";
const today = `(SELECT count(*) FROM whatsapp_outbound_messages h WHERE h.restaurant_id=m.restaurant_id
    AND h.automation_type IN ${marketingKinds} AND h.created_at>=${sinceMidnight})`;
// Same canonical Brazilian mobile number as the inbox and the WhatsApp blacklist.
function canonicalPhone(column: string) {
  return `CASE WHEN ${column} ~ '^55[0-9]{2}[6-9][0-9]{7}$'
    THEN left(${column},4)||'9'||substr(${column},5) ELSE ${column} END`;
}
const recentChats = (
  restaurant: "$1" | "$2",
) => `SELECT ${canonicalPhone("raw.phone")} AS phone,last_inbound_at FROM (SELECT public.crm_phone(coalesce(nullif(inbox_phone,''),nullif(handoff_phone,''),
    CASE WHEN chat_id LIKE '%@c.us' OR chat_id LIKE '%@s.whatsapp.net' THEN split_part(chat_id,'@',1) END)) phone,
    last_inbound_at FROM whatsapp_conversations WHERE restaurant_id=${restaurant} AND last_inbound_at>now()-interval '30 days') raw`;

export async function prepareAudience(id: string, audience: string, csv: string) {
  if (!["recent", "customers", "import"].includes(audience))
    throw new CampaignError("Selecione os destinatários.");
  if (csv.length > 500000) throw new CampaignError("A lista deve ter até 500 KB.");
  const imported = importedPhones(audience === "import" ? csv : "");
  if (imported.phones.length > 5000) throw new CampaignError("Selecione até 5.000 contatos por campanha.");
  const { rows } = await query<{ phone: string; recent: boolean; url_slug: string }>(
    `WITH recent AS (${recentChats("$1")}), audience AS (
      SELECT phone FROM recent WHERE $2='recent'
      UNION SELECT ${canonicalPhone("phone")} FROM customers WHERE restaurant_id=$1 AND $2='customers' AND opted_out_at IS NULL
      UNION SELECT unnest($3::text[]) WHERE $2='import'
    )
    SELECT a.phone, max(r.last_inbound_at) IS NOT NULL AS recent,
      (SELECT url_slug FROM restaurants WHERE id=$1) AS url_slug
    FROM audience a LEFT JOIN recent r USING (phone)
    WHERE a.phone ~ '^55[1-9][0-9]([2-9][0-9]{7}|9[0-9]{8})$'
      AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.restaurant_id=$1 AND ${canonicalPhone("c.phone")}=a.phone AND c.opted_out_at IS NOT NULL)
      AND NOT ${restaurantChatBlacklistSql("$1", "a.phone || '@c.us'", "a.phone", "bot")}
    GROUP BY a.phone ORDER BY max(r.last_inbound_at) DESC NULLS LAST, a.phone LIMIT 5001`,
    [id, audience, imported.phones],
  );
  if (rows.length > 5000) throw new CampaignError("Mais de 5.000 contatos. Importe uma lista menor.");
  const phones = rows.map((r) => r.phone);
  if (!phones.length)
    throw new CampaignError(
      "Nenhum contato elegível. Verifique os telefones com DDD e o público selecionado.",
    );
  return {
    phones,
    slug: rows[0].url_slug,
    count: phones.length,
    recent: rows.filter((r) => r.recent).length,
    rejected: imported.rejected + (audience === "import" ? imported.phones.length - phones.length : 0),
  };
}

// Reserving the final contact empties the queue before WhatsApp acknowledges it.
// Keep that row until the result arrives. After one cadence, a lost result can
// be reported as unconfirmed without re-enqueuing the recipient.
const awaitingResult = `previous.status='finished' AND previous.sent+previous.failed+previous.skipped<previous.total`;

export async function campaignStatus(id: string) {
  return (
    (
      await query(
        `SELECT id, CASE WHEN ${awaitingResult}
        THEN CASE WHEN next_at>now() THEN 'finishing' ELSE 'unconfirmed' END ELSE status END AS status,
      cadence, total, sent, failed, skipped, next_at, created_at,
      cardinality(phones) AS remaining, left(message,100) AS summary FROM ${table} previous WHERE restaurant_id=$1`,
        [id],
      )
    ).rows[0] ?? null
  );
}

export async function cancelCampaign(id: string, campaign: string) {
  await query(
    `UPDATE ${table} SET status='canceled',phones='{}',image=NULL
    WHERE restaurant_id=$1 AND id::text=$2 AND status='active'`,
    [id, campaign],
  );
}

function campaignMessage(message: string, slug: string, offer?: Offer) {
  const link = offer?.link || getIMenuPublicUrl() + "/" + encodeURIComponent(slug);
  return [message, offer?.text, link, "Para não receber mais ofertas, responda SAIR."]
    .filter(Boolean)
    .join("\n\n");
}

export async function scheduleCampaign(id: string, form: FormData, preview: boolean) {
  const audience = String(form.get("audience"));
  const cadence = Number(form.get("cadence"));
  const message = String(form.get("message") ?? "").trim();
  const offer = String(form.get("offer") ?? "");
  if (![15, 30, 60].includes(cadence) || !message || message.length > 600)
    throw new CampaignError("Confira a mensagem e o intervalo.");
  const selected = offer ? (await automationOffers(id)).find((o) => o.value === offer) : undefined;
  if (offer && !selected)
    throw new CampaignError("Escolha uma oferta ativa.");
  const file = form.get("image");
  let image: Buffer | null = null;
  if (file) {
    if (!(file instanceof File) || file.size > 5 * 1024 * 1024 || !/^image\/(png|webp|jpeg)$/.test(file.type))
      throw new CampaignError("Use uma imagem JPG, PNG ou WebP de até 5 MB.");
    const { default: sharp } = await import("sharp");
    try {
      image = await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 25_000_000 })
        .rotate()
        .resize({ width: 1200, height: 1200, fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" })
        .jpeg({ quality: 83 })
        .toBuffer();
    } catch {
      throw new CampaignError("Não foi possível ler a imagem.");
    }
    if (image.length > 2097152)
      throw new CampaignError("Reduza o tamanho da foto antes de iniciar a campanha.");
  }
  const { phones, slug, ...review } = await prepareAudience(id, audience, String(form.get("csv") ?? ""));
  const text = campaignMessage(message, slug, selected);
  const hash = createHash("sha256")
    .update(JSON.stringify([id, audience, [...phones].sort(), cadence, offer, text]));
  if (image) hash.update(image);
  const digest = hash.digest("hex");
  if (preview) return { ...review, digest, message: text };
  if (form.get("consent") !== "yes" || form.get("digest") !== digest)
    throw new CampaignError("Confirme a autorização e revise a campanha novamente.");
  const created = await query(
    `INSERT INTO ${table} AS previous
    (restaurant_id,id,phones,total,message,offer,image,cadence,audience,approved_message)
    SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10 FROM whatsapp_connections
    WHERE restaurant_id=$1 AND status='WORKING' AND desired_state='connected'
    ON CONFLICT (restaurant_id) DO UPDATE SET
      id=excluded.id, created_at=now(), next_at=now(), phones=excluded.phones, total=excluded.total,
      message=excluded.message, offer=excluded.offer, image=excluded.image, cadence=excluded.cadence,
      audience=excluded.audience, approved_message=excluded.approved_message, status='active',sent=0,failed=0,skipped=0
    WHERE previous.status<>'active' AND NOT (${awaitingResult} AND previous.next_at>now()) RETURNING id`,
    [id, randomUUID(), phones, phones.length, message, offer, image, cadence, audience, text],
  );
  if (!created.rowCount)
    throw new CampaignError("Verifique a conexão do WhatsApp e se já existe uma campanha em andamento.");
  return { campaign: await campaignStatus(id) };
}

type Due = {
  id: string;
  restaurant_id: string;
  phone: string;
  session_name: string;
  offer: string;
  url_slug: string;
  message: string;
  approved_message: string | null;
};
const ready = `FROM ${table} m JOIN restaurants r ON r.id=m.restaurant_id
    JOIN whatsapp_connections w ON w.restaurant_id=m.restaurant_id
    LEFT JOIN whatsapp_bot_settings s ON s.restaurant_id=m.restaurant_id
    WHERE m.status='active' AND m.next_at<=now() AND r.paused_at IS NULL
    AND w.status='WORKING' AND w.desired_state='connected' AND ${activePlus}`;

// Final check and reservation share the same restaurant lock as the other CRM sends.
async function reserve(c: Due, chat: string, message: string) {
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", ["crm:" + c.restaurant_id]);
    const state = (
      await client.query(
        `SELECT m.image, m.audience, s.automations, ${today} AS used
      ${ready} AND m.id=$1 AND m.phones[1]=$2 AND w.session_name=$3 AND m.restaurant_id=$4 FOR UPDATE OF m`,
        [c.id, c.phone, c.session_name, c.restaurant_id],
      )
    ).rows[0];
    if (!state || Number(state.used) >= readAutomationSettings(state.automations).dailyTotalLimit)
      return null;
    const key = "campaign:" + c.id + ":" + createHash("sha256").update(chat).digest("hex");
    const aliases = [
      ...new Set(
        [
          c.phone,
          c.phone.replace(/^(55\d{2})9(?=[6-9]\d{7}$)/, "$1"),
          normalizeWhatsAppBlacklistPhone(chat.endsWith("@c.us") ? chat.split("@")[0] : ""),
        ].filter(Boolean),
      ),
    ];
    const claim = await client.query(
      `INSERT INTO whatsapp_outbound_messages
      (dedupe_key,restaurant_id,chat_id,message_type,status,automation_type,customer_phone,context)
      SELECT $1,$2,$3,$4,'sending','campaign',$5,jsonb_build_object('offer',$6::text,'message',$7::text)
      WHERE NOT ${restaurantChatBlacklistSql("$2", "$3::text", "$5::text", "bot")}
      AND ($9::text <> 'recent' OR EXISTS (SELECT 1 FROM (${recentChats("$2")}) current_contacts WHERE phone=$5))
      AND ($9::text <> 'customers' OR EXISTS (SELECT 1 FROM customers
        WHERE restaurant_id=$2 AND ${canonicalPhone("phone")}=$5 AND opted_out_at IS NULL))
      AND NOT EXISTS (SELECT 1 FROM customers WHERE restaurant_id=$2 AND opted_out_at IS NOT NULL
        AND (phone=ANY($8::text[]) OR phone IN (SELECT customer_phone FROM whatsapp_outbound_messages WHERE restaurant_id=$2 AND chat_id=$3)))
      AND NOT EXISTS (SELECT 1 FROM whatsapp_conversations WHERE restaurant_id=$2
        AND (chat_id=$3 OR inbox_phone=ANY($8::text[]) OR handoff_phone=ANY($8::text[]) OR
             (split_part(chat_id,'@',2) IN ('c.us','s.whatsapp.net') AND split_part(chat_id,'@',1)=ANY($8::text[])))
        AND (mode='storm' OR (mode='human' AND (human_until IS NULL OR human_until>now()))))
      AND NOT EXISTS (SELECT 1 FROM whatsapp_outbound_messages WHERE restaurant_id=$2
        AND (customer_phone=ANY($8::text[]) OR chat_id=$3) AND automation_type IN ${marketingKinds} AND created_at>now()-interval '24 hours')
      ON CONFLICT DO NOTHING RETURNING dedupe_key`,
      [
        key,
        c.restaurant_id,
        chat,
        state.image ? "image" : "text",
        c.phone,
        c.offer,
        message,
        aliases,
        state.audience,
      ],
    );
    await client.query(
      `UPDATE ${table} SET phones=phones[2:], next_at=now()+cadence*interval '1 minute',
      skipped=skipped+$2::int, status=CASE WHEN cardinality(phones)=1 THEN 'finished' ELSE status END,
      image=CASE WHEN cardinality(phones)=1 THEN NULL ELSE image END WHERE id=$1`,
      [c.id, claim.rowCount ? 0 : 1],
    );
    return claim.rowCount ? { key, image: state.image as Buffer | null } : null;
  });
}

async function sendNext(c: Due) {
  const offer = c.offer ? (await automationOffers(c.restaurant_id)).find((o) => o.value === c.offer) : undefined;
  const message = campaignMessage(c.message, c.url_slug, offer);
  if ((c.offer && !offer) || message !== c.approved_message) {
    await query(
      `UPDATE ${table} SET status='expired',phones='{}',image=NULL WHERE id=$1 AND status='active'`,
      [c.id],
    );
    return;
  }
  const contact = await checkWahaPhoneExists(c.session_name, c.phone);
  const valid = contact.numberExists && contact.chatId;
  const chat = valid || c.phone + "@c.us";
  const reservation = await reserve(c, chat, message);
  if (!reservation) return;
  let sent = false;
  try {
    if (valid) {
      if (reservation.image)
        await sendWahaImage(
          c.session_name,
          chat,
          "data:image/jpeg;base64," + reservation.image.toString("base64"),
          message,
        );
      else await sendWahaText(c.session_name, chat, message);
      sent = true;
    }
  } finally {
    // Never repeat an ambiguous provider attempt, even when writing its result fails.
    await query(
      `WITH recorded AS (
      UPDATE whatsapp_outbound_messages SET status=$2,updated_at=now(),sent_at=CASE WHEN $2='sent' THEN now() END
      WHERE dedupe_key=$1 AND status='sending' RETURNING restaurant_id)
      UPDATE ${table} SET sent=sent+$4::int,failed=failed+$5::int WHERE id=$3 AND restaurant_id IN (SELECT restaurant_id FROM recorded)`,
      [reservation.key, sent ? "sent" : "failed", c.id, sent ? 1 : 0, sent ? 0 : 1],
    );
  }
}

export async function processMarketingCampaigns() {
  const due = await query<Due>(
    `SELECT m.id, m.restaurant_id, m.phones[1] phone, w.session_name, m.offer, r.url_slug, m.message, m.approved_message
    ${ready} AND ${today}<CASE WHEN s.automations->>'dailyTotalLimit' ~ '^[1-9][0-9]{0,3}$' THEN (s.automations->>'dailyTotalLimit')::int ELSE $1 END
    ORDER BY m.next_at LIMIT 10`,
    [readAutomationSettings(null).dailyTotalLimit],
  );
  const started = Date.now();
  for (const c of due.rows) {
    if (Date.now() - started > 35000) break;
    try {
      await sendNext(c);
    } catch {
      await query(
        `UPDATE ${table} SET next_at=now()+interval '15 minutes' WHERE id=$1 AND next_at<=now() AND status='active'`,
        [c.id],
      );
      console.error("[MARKETING_CAMPAIGN] Falha ao processar campanha", c.id);
    }
  }
}
