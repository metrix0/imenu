import { SUPPORT_FOLLOWUP_DAILY_LIMIT, SUPPORT_FOLLOWUP_LIMIT_LABEL } from "./supportFollowupPolicy";
import { ANALYSIS_OUTREACH_MESSAGE, SALES_POTENTIAL_BLAST_MESSAGE } from "./analysisOutreach";
import { PLUS_CHECKOUT_RECOVERY_MESSAGE } from "./plusCheckoutRecovery";
import { PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS } from "./plusFeedbackBlast";
import {buildExpiryMessage,CARD_RENEWAL_FAILURE_MESSAGE,CARD_RENEWAL_PENDING_MESSAGE} from "@/lib/services/addonExpiryMessage";
import { PAYOUT_BLAST_AUTOMATIONS } from "@/lib/services/payoutAutomation";
import { ABANDONED_BLAST_MESSAGE, LEGACY_PLUS_ABANDONED_BLAST_MESSAGE, PLUS_ABANDONED_BLAST_MESSAGE, PLUS_EXPIRY_BLAST_MESSAGES, SINGLE_ORDER_DAY_RECOVERY_MESSAGE, NO_FIRST_ORDER_RECOVERY_MESSAGE, CHURN_BLASTS } from "./abandonedBlast";
import { PLUS_FIRST_MONTH_FEEDBACK_MESSAGES } from "./plusFeedbackBlast";
import { buildPlusChurnRecoveryMessage } from "./plusChurn";
import { PLUS_ACTIVATION_MESSAGE, PLUS_LOW_GMV_MESSAGE, PLUS_NO_GMV_MESSAGE } from "./plusActivationBlast";
import { DID_NOT_ACTIVATE_BLAST_MESSAGE } from "./didNotActivateBlast";
import { MESSAGE_ROWS_SQL } from "./messageHistory";
import { query } from "@/lib/database/sql";
import { DEV_BLAST_PAGE_SIZE, devPage, paged } from "./pagination";

// Read-only catalog for the developer dashboard. Sending paths remain independent.
export const AUTOMATED_BLASTS = [
    ...CHURN_BLASTS.filter(row => row.id !== "plus-feedback").map(row => {
        return {
            ...row,
            ...(row.id === "recovery-plus" ? { messages: [
                { label: "Com recursos não utilizados", message: PLUS_ABANDONED_BLAST_MESSAGE },
                { label: "Sem recursos não utilizados identificados", message: buildPlusChurnRecoveryMessage("{{Nome Restaurante}}", {}) },
            ] } : {}),
            category: row.id === "recovery-plus" ? "plus-lifecycle" : "recovery",
            criteria: (row.id === "recovery-plus" ? "Plus vencido há 3 dias · conta sem Plus ativo · até 2 recursos não utilizados"
                : row.id === "recovery" ? "Sem Plus ativo · pedidos concluídos fora de mesas em 2+ dias nos últimos 30 dias · último pedido há 14–15 dias"
                : row.id === "single-order" ? "Cadastro completo · pedidos fora de mesas em apenas 1 dia nos últimos 14 dias"
                : "Cadastro completo há 24–48h · nenhum pedido na conta") + " · maior GMV em 30d primeiro",
            trigger: "Diário às 19:00 · fila",
            priority: "priority" in row ? row.priority : null,
        };
    }),
    ...CHURN_BLASTS.filter(row => row.id === "plus-feedback").map(row => ({
        ...row, category: "plus-lifecycle", priority: null,
        messages: PLUS_FIRST_MONTH_FEEDBACK_MESSAGES.map((message, index) => ({ label: index === 0 ? "Atual" : "Anterior (histórico)", message })),
        trigger: "Diário às 19:00 · fila de campanhas",
        criteria: "Primeiro período pago (até 35 dias) · 7 dias antes do vencimento · Pix e vencimentos mais antigos primeiro",
    })),
    {id:"plus-activation",name:"Ativação · 8º dia Plus",sender:"support",message:PLUS_ACTIVATION_MESSAGE,messages:[{label:"Sem GMV",message:PLUS_NO_GMV_MESSAGE},{label:"GMV baixo",message:PLUS_LOW_GMV_MESSAGE},{label:"Adoção abaixo de 50%",message:PLUS_ACTIVATION_MESSAGE}],criteria:"Primeiro mês pago · 8 dias ou mais, não recebeu essa mensagem ainda · nenhum dia com GMV ≥ R$ 70 nos últimos 30 dias (mensagem específica se GMV zero); caso contrário, adoção abaixo de 50% e 2 recursos não utilizados (exceto NFC-e, suporte e PDF)",trigger:"Diário às 18:00 (São Paulo) · fila de campanhas",limit:null,category:"plus-lifecycle",priority:null},
    {id:"sales-potential-blast",name:"Vendas IA · Potencial de faturamento",sender:"support",message:SALES_POTENTIAL_BLAST_MESSAGE,criteria:"Plus · última análise nova concluída (após 03/12/2026, 00:00) · limite superior ≥ R$ 500 · primeiro envio por conta imediato (também contabiliza Potencial de vendas · Vendas IA neste primeiro envio); seguintes após 72h sem visualização",trigger:"A cada 10 min · fila de campanhas",limit:null,category:"plus-lifecycle",priority:null},
    {id:"analysis-outreach",name:"Potencial de vendas · Vendas IA",sender:"support",message:ANALYSIS_OUTREACH_MESSAGE,criteria:"Sem Plus · mais de 100 pedidos concluídos em 30 dias · análise nova auditada (após 03/12/2026, 00:00) · limite superior ≥ R$ 300 (abaixo: alerta sem alarme)",trigger:"Após análise concluída · fila",limit:null,category:"plus",priority:1,cooldown:`Intervalo individual: ${PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS} dias · uma tentativa por análise`},
    {id:"plus-checkout-recovery",name:"Recuperação de checkout Plus",sender:"support",message:PLUS_CHECKOUT_RECOVERY_MESSAGE,criteria:"Free · nunca pagou Plus · último checkout há 1h–7 dias · mais recentes primeiro",trigger:"A cada 10 min · 08:00–21:00 (São Paulo) · fila de campanhas",limit:null,category:"plus",priority:2,cooldown:`Intervalo individual: ${PLUS_CONVERSION_MESSAGE_COOLDOWN_DAYS} dias`},
    {id:"expiry",name:"Vencimento iMenu Plus",sender:"support",message:buildExpiryMessage({pix:["ia_plus"],card:[]}),messages:[
        {label:"Pix",message:buildExpiryMessage({pix:["ia_plus"],card:[]})},
        {label:"Cartão cancelado",message:buildExpiryMessage({pix:[],card:["ia_plus"]})},
        {label:"Pix e cartão cancelado",message:buildExpiryMessage({pix:["ia_plus"],card:["ia_plus"]})},
    ],criteria:"Plus Pix ou cartão cancelado · 1 dia antes do fim do período pago",trigger:"Diário às 15:00 · envio direto",limit:null,category:"plus-lifecycle",priority:null},
    {id:"renewal-failure",name:"Falha na renovação iMenu Plus · Cartão",sender:"support",message:CARD_RENEWAL_FAILURE_MESSAGE,messages:[{label:"Acesso suspenso",message:CARD_RENEWAL_FAILURE_MESSAGE},{label:"Pendente no último dia de carência",message:CARD_RENEWAL_PENDING_MESSAGE}],criteria:"Cartão recorrente Asaas · falha confirmada a partir do vencimento ou pagamento pendente a partir do último dia de carência · até 7 dias após o fim da carência · sem cancelamento ou outra assinatura Plus ativa",trigger:"Diário às 15:00 · envio direto",limit:null,category:"plus-lifecycle",priority:null,cooldown:"Uma tentativa por renovação"},
    {id:"congratulations",name:"Boas-vindas iMenu Plus",sender:"support",message:null,criteria:"Primeiro pagamento do Plus confirmado",trigger:"Confirmação do pagamento · envio direto",limit:null,category:"plus-lifecycle",priority:null},
    ...Object.values(PAYOUT_BLAST_AUTOMATIONS).map(row => ({
        ...row, trigger: row.trigger + " · envio direto", priority: null,
        cooldown: row.id === "payout-pix-warning" ? "Uma tentativa por loja/dia (aviso preventivo)" : "Uma tentativa por loja/dia, compartilhada entre os 3 tipos de falha",
    })),
    {id:"followup",name:"Follow-ups",sender:"support",message:null,criteria:"Conversa em modo IA, sem resposta há 1h–4 dias, sem intervenção humana ou bloqueio · resposta mais antiga primeiro",trigger:"A cada 10 min · seg–sex, 09:00–18:00",limit:SUPPORT_FOLLOWUP_DAILY_LIMIT,limitLabel:SUPPORT_FOLLOWUP_LIMIT_LABEL,category:"support",priority:1,cooldown:"Uma tentativa por mensagem recebida"},
    {id:"manual",name:"Envio em massa manual",sender:"both",message:null,criteria:"Destinatários e mensagem definidos pelo operador",trigger:"Ao confirmar · texto sem cadência: direto; com cadência ou imagem: fila",limit:null,limitLabel:"Configurável: 1–10.000/dia ou sem limite diário",category:"manual",priority:null,cooldown:""},
] as const;
const patterns = [ABANDONED_BLAST_MESSAGE,PLUS_ABANDONED_BLAST_MESSAGE,...PLUS_EXPIRY_BLAST_MESSAGES,LEGACY_PLUS_ABANDONED_BLAST_MESSAGE,SINGLE_ORDER_DAY_RECOVERY_MESSAGE,NO_FIRST_ORDER_RECOVERY_MESSAGE,DID_NOT_ACTIVATE_BLAST_MESSAGE].map(message=>"^"+message.replace(/\s+/g," ").trim().split("{{Nome Restaurante}}").map(part=>part.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join(".{1,200}")+"$");
const campaignGroup = `CASE WHEN c.message IN (${PLUS_FIRST_MONTH_FEEDBACK_MESSAGES.map(message => "'" + message.replaceAll("'", "''") + "'").join(", ")}) THEN 'automation:plus-feedback' WHEN c.message = '${PLUS_ACTIVATION_MESSAGE.replaceAll("'", "''")}' THEN 'automation:plus-activation' WHEN regexp_replace(trim(c.message),'\\s+',' ','g') ~ANY($1::text[]) THEN 'automation:recovery' ELSE 'campaign:'||c.id::text END`;
const recoveryGroup = (timestamp: string) =>
    `'automation:recovery:' || (${timestamp} AT TIME ZONE 'America/Sao_Paulo')::date::text`;
// Keep the daily cohort stable as pending recipients are sent or retried.
const recipientRecoveryGroup = recoveryGroup("COALESCE(r.scheduled_at,c.created_at)");
const RECOVERY_CAMPAIGN_DAYS = `
    SELECT c.id campaign_id, ${recipientRecoveryGroup} group_id,
        MIN(COALESCE(r.scheduled_at,c.created_at)) created_at, COUNT(*)::int total,
        COUNT(*) FILTER (WHERE r.status='sent')::int sent,
        COUNT(*) FILTER (WHERE r.status='failed')::int failed
    FROM support_blast_campaigns c
    JOIN support_blast_recipients r ON r.campaign_id=c.id
    WHERE (${campaignGroup})='automation:recovery'
    GROUP BY c.id,2
`;



const standaloneSender = `COALESCE(o.context->>'sender',CASE WHEN o.dedupe_key LIKE 'support:bulk:support:%' OR o.dedupe_key LIKE 'support:addon-expiry:%' OR o.dedupe_key LIKE 'support:addon-renewal-failure:%' THEN 'support' ELSE 'blast' END)`;
const standaloneBlast = `(o.dedupe_key LIKE 'support:bulk:%' OR o.dedupe_key LIKE 'support:payout:%' OR o.dedupe_key LIKE 'support:payout-pix-warning:%' OR o.dedupe_key LIKE 'support:addon-expiry:%' OR o.dedupe_key LIKE 'support:addon-renewal-failure:%')
    AND NOT EXISTS(SELECT 1 FROM support_blast_campaigns c WHERE c.id::text=split_part(o.dedupe_key,':',4))`;
const legacyRecovery = `c.chat_id LIKE 'imenu-blast:%' AND m.direction='outbound'
    AND m.dedupe_key IS NULL AND regexp_replace(trim(m.body),'\\s+',' ','g') ~ANY($1::text[])
    AND NOT EXISTS(SELECT 1 FROM support_blast_recipients r WHERE r.phone=c.phone AND r.message=m.body AND ABS(EXTRACT(EPOCH FROM r.sent_at-m.created_at))<300)
    AND NOT EXISTS(SELECT 1 FROM whatsapp_outbound_messages o WHERE o.context->>'message'=m.body AND (split_part(o.chat_id,'@',1)=c.phone OR o.restaurant_id=c.restaurant_id) AND ABS(EXTRACT(EPOCH FROM o.updated_at-m.created_at))<300)`;

const EVENTS = `WITH notifications AS (${MESSAGE_ROWS_SQL}),recovery_days AS (${RECOVERY_CAMPAIGN_DAYS}),events_raw AS (
    SELECT ${campaignGroup} AS group_id,c.created_at,c.message,c.sender,c.status,
        NULL::text AS phone,NULL::text AS error,c.id::text campaign_id,NULL::uuid restaurant_id,
        1 AS total,0 AS sent,0 AS failed
    FROM support_blast_campaigns c
    WHERE (${campaignGroup}) <> 'automation:recovery'
    UNION ALL
    SELECT d.group_id,d.created_at,c.message,c.sender,c.status,NULL,NULL,c.id::text,NULL,d.total,d.sent,d.failed
    FROM recovery_days d JOIN support_blast_campaigns c ON c.id=d.campaign_id
    UNION ALL
    SELECT CASE WHEN o.dedupe_key LIKE 'support:payout-pix-warning:%' THEN 'payout-pix-warning:'||split_part(o.dedupe_key,':',3)
        WHEN o.dedupe_key LIKE 'support:payout:%' THEN 'payout:'||split_part(o.dedupe_key,':',3)
        WHEN o.dedupe_key LIKE 'support:addon-renewal-failure:%' THEN 'renewal-failure:'||(o.created_at AT TIME ZONE 'America/Sao_Paulo')::date::text
        WHEN o.dedupe_key LIKE 'support:addon-expiry:%' THEN 'expiry:'||split_part(o.dedupe_key,':',4) ELSE 'manual:'||split_part(o.dedupe_key,':',4) END,
        o.created_at,COALESCE(o.context->>'message','Texto não registrado no histórico antigo.'),
        ${standaloneSender},
        o.status,split_part(o.chat_id,'@',1),o.last_error,NULL,o.restaurant_id,
        1,(o.status='sent')::int,(o.status='failed')::int
    FROM whatsapp_outbound_messages o
    WHERE ${standaloneBlast}
    UNION ALL
    SELECT ${recoveryGroup("m.created_at")},m.created_at,m.body,'blast',m.send_status,c.phone,m.error,NULL,c.restaurant_id,
        1,(m.send_status='sent')::int,(m.send_status='failed')::int
    FROM support_messages m JOIN support_conversations c ON c.id=m.conversation_id
    WHERE ${legacyRecovery}
    UNION ALL SELECT CASE WHEN n.category='automation' THEN 'customer:'||n.subtype||':'||(n.created_at AT TIME ZONE 'America/Sao_Paulo')::date::text ELSE n.id END,
    COALESCE(n.sent_at,n.created_at),COALESCE(n.message,'Texto não registrado no histórico antigo.'),CASE WHEN n.category='automation' THEN 'restaurant' ELSE 'support' END,n.status,n.phone,n.error,NULL,n.restaurant_id,1,(n.status='sent')::int,(n.status='failed')::int
    FROM notifications n WHERE n.category <> 'automation'
),events AS (SELECT * FROM events_raw)`;

export async function getDailyBlastSends() {
    const { rows } = await query<{ label: string; support: number; blast: number }>(`
        WITH period AS (
            SELECT (NOW() AT TIME ZONE 'America/Sao_Paulo')::date AS today
        ), sends AS (
            SELECT c.sender, r.sent_at, r.phone
            FROM support_blast_recipients r JOIN support_blast_campaigns c ON c.id = r.campaign_id
            WHERE r.status = 'sent' AND r.sent_at IS NOT NULL
            UNION ALL
            SELECT CASE WHEN o.dedupe_key LIKE 'support:addon-purchase:%' THEN 'support' ELSE ${standaloneSender} END,
                COALESCE(o.sent_at, o.updated_at), split_part(o.chat_id, '@', 1)
            FROM whatsapp_outbound_messages o
            WHERE o.status = 'sent' AND (o.dedupe_key LIKE 'support:addon-purchase:%' OR (${standaloneBlast}))
            UNION ALL
            SELECT CASE WHEN m.dedupe_key LIKE 'support:followup:%' THEN 'support' ELSE 'blast' END,
                m.created_at, c.phone
            FROM support_messages m JOIN support_conversations c ON c.id = m.conversation_id
            WHERE m.direction = 'outbound' AND m.send_status = 'sent'
                AND (m.dedupe_key LIKE 'support:followup:%' OR (${legacyRecovery}))
        ), daily AS (
            SELECT (s.sent_at AT TIME ZONE 'America/Sao_Paulo')::date AS day,
                COUNT(*) FILTER (WHERE s.sender = 'support')::int AS support,
                COUNT(*) FILTER (WHERE s.sender = 'blast')::int AS blast
            FROM sends s CROSS JOIN period p
            WHERE s.sent_at >= ((p.today - 29)::timestamp AT TIME ZONE 'America/Sao_Paulo')
                AND s.sent_at < ((p.today + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')
            GROUP BY 1
        )
        SELECT to_char(p.today - days.ago, 'DD/MM') AS label,
            COALESCE(d.support, 0) AS support, COALESCE(d.blast, 0) AS blast
        FROM period p CROSS JOIN generate_series(0, 29) AS days(ago)
        LEFT JOIN daily d ON d.day = p.today - days.ago
        ORDER BY days.ago DESC`, [patterns]);
    return rows;
}


type ProfileTarget={restaurant_id:string;name:string;kind:string};
async function withDestinations<T extends {id?:string;phone?:string|null;restaurant_id?:string|null}>(rows:T[]) {
 const phones=[...new Set(rows.map(row=>(row.phone||"").replace(/\D/g,"").slice(-11)).filter(p=>p.length>=10))];
 const ids=[...new Set(rows.map(row=>row.restaurant_id).filter(Boolean))];
 if(!phones.length&&!ids.length)return rows.map(row=>({...row,profiles:[] as ProfileTarget[]}));
 const matched=await query<{restaurant_id:string;name:string;owner_phone:string;store_phone:string}>(`WITH contacts AS (
 SELECT r.id restaurant_id,r.name,RIGHT(regexp_replace(COALESCE(NULLIF(TRIM(u.raw_user_meta_data->>'phone'),''),r.phone,''),'[^0-9]','','g'),11) owner_phone,
 RIGHT(regexp_replace(COALESCE(r.store_whatsapp,''),'[^0-9]','','g'),11) store_phone
 FROM restaurants r LEFT JOIN auth.users u ON u.id=r.user_id)
 SELECT * FROM contacts WHERE restaurant_id::text=ANY($2::text[]) OR owner_phone=ANY($1::text[]) OR store_phone=ANY($1::text[]) ORDER BY name,restaurant_id`,[phones,ids]);
 return rows.map(row=>{const phone=(row.phone||"").replace(/\D/g,"").slice(-11);return {...row,profiles:matched.rows.filter(m=>row.restaurant_id?m.restaurant_id===row.restaurant_id:phone&&(m.owner_phone===phone||m.store_phone===phone)).map(m=>({restaurant_id:m.restaurant_id,name:m.name,kind:m.owner_phone===phone&&m.store_phone===phone?'Dono e loja':m.owner_phone===phone?'Dono':m.store_phone===phone?'Loja':row.id?.startsWith('congratulations:')?'Dono':row.id?.startsWith('customer:')?'Cliente':'Contato'}))};});
}
async function automatedMessages(){
 const messages=await query<{kind:string;message:string;sender:string}>(`${EVENTS} SELECT DISTINCT ON(kind) kind,message,sender FROM (SELECT *,CASE WHEN group_id LIKE 'expiry:%' THEN 'expiry' WHEN group_id LIKE 'payout:%' THEN 'payout' WHEN group_id LIKE 'followup:%' THEN 'followup' WHEN group_id LIKE 'congratulations:%' THEN 'congratulations' WHEN group_id LIKE 'customer:%' THEN 'customer' END kind FROM events) e WHERE kind IS NOT NULL ORDER BY kind,created_at DESC`,[patterns]);
 return AUTOMATED_BLASTS.map(row=>{const actual=messages.rows.find(m=>m.kind===row.id);return {...row,message:row.message||actual?.message||null};});
}

export async function getBlastHistory(params:URLSearchParams) {
 const page=devPage(params), id=params.get("group");
 const pageSize=DEV_BLAST_PAGE_SIZE, offset=page*pageSize;
 if(id?.startsWith("automation:recovery:") && params.get("view")==="campaigns") {
  const [rows,count]=await Promise.all([
   query(`WITH recovery_days AS (${RECOVERY_CAMPAIGN_DAYS})
          SELECT 'campaign:'||c.id::text||':'||split_part(d.group_id,':',3) id,c.id::text campaign_id,d.created_at,c.message,c.sender,c.status,d.total,d.sent,d.failed
          FROM recovery_days d JOIN support_blast_campaigns c ON c.id=d.campaign_id
          WHERE d.group_id=$2 ORDER BY d.created_at DESC,c.id LIMIT $3 OFFSET $4`,[patterns,id,pageSize,offset]),
   query<{total:number}>(`WITH recovery_days AS (${RECOVERY_CAMPAIGN_DAYS})
                         SELECT COUNT(*)::int total FROM recovery_days WHERE group_id=$2`,[patterns,id]),
  ]);
  return paged(rows.rows,count.rows[0].total,page,pageSize);
 }
 if(id && params.get("view")==="campaigns") {
  const where = (id === "automation:plus-feedback" || id === "automation:plus-activation") ? `(${campaignGroup})=$2` : `'campaign:'||c.id::text=$2`;
  const [rows,count]=await Promise.all([
   query(`SELECT 'campaign:'||c.id::text id,c.id::text campaign_id,c.created_at,c.message,c.sender,c.status,c.total,COUNT(r.id) FILTER(WHERE r.status='sent')::int sent,COUNT(r.id) FILTER(WHERE r.status='failed')::int failed FROM support_blast_campaigns c LEFT JOIN support_blast_recipients r ON r.campaign_id=c.id WHERE ${where} GROUP BY c.id ORDER BY c.created_at DESC,c.id LIMIT $3 OFFSET $4`,[patterns,id,pageSize,offset]),
   query<{total:number}>(`SELECT COUNT(*)::int total FROM support_blast_campaigns c WHERE ${where}`,[patterns,id])]);return paged(rows.rows,count.rows[0].total,page,pageSize);
 }
 if(id) {
  const recipients=`${EVENTS},recipients_raw AS (
      SELECT r.id::text,r.phone,r.message,r.status,r.error,r.sent_at,r.scheduled_at,r.created_at,NULL::uuid restaurant_id
      FROM support_blast_recipients r JOIN support_blast_campaigns c ON c.id=r.campaign_id
      WHERE 'campaign:'||c.id::text=$2 OR CASE WHEN (${campaignGroup})='automation:recovery' THEN
          ${recipientRecoveryGroup}=$2 OR 'campaign:'||c.id::text||':'||split_part(${recipientRecoveryGroup},':',3)=$2
          ELSE (${campaignGroup})=$2 END
      UNION ALL
      SELECT group_id||':'||row_number() OVER()::text,phone,message,status,error,created_at,NULL::timestamptz,created_at,restaurant_id
      FROM events WHERE group_id=$2 AND campaign_id IS NULL
  ),recipients AS (SELECT * FROM recipients_raw)`;
  const [rows,count]=await Promise.all([query(`${recipients} SELECT * FROM recipients ORDER BY created_at DESC,id LIMIT $3 OFFSET $4`,[patterns,id,pageSize,offset]),query<{total:number}>(`${recipients} SELECT COUNT(*)::int total FROM recipients`,[patterns,id])]);return paged(await withDestinations(rows.rows),count.rows[0].total,page,pageSize);
 }
 const [rows,count]=await Promise.all([query(`${EVENTS} SELECT group_id id,MAX(created_at) created_at,MIN(message) message,MIN(sender) sender,CASE WHEN COUNT(DISTINCT restaurant_id)=1 THEN MIN(restaurant_id::text) END restaurant_id,CASE WHEN COUNT(DISTINCT phone)=1 THEN MIN(phone) END phone,CASE WHEN COUNT(*)=1 THEN MAX(campaign_id) END campaign_id,SUM(total)::int total,COALESCE(SUM(sent),0)::int sent,COALESCE(SUM(failed),0)::int failed FROM events GROUP BY group_id ORDER BY MAX(created_at) DESC,group_id LIMIT $2 OFFSET $3`,[patterns,pageSize,offset]),query<{total:number}>(`${EVENTS} SELECT COUNT(DISTINCT group_id)::int total FROM events`,[patterns])]);
 const progress=await query(`SELECT ${campaignGroup} id,COUNT(DISTINCT c.id)::int campaigns,COALESCE(SUM(cnt.total),0)::int total,COALESCE(SUM(cnt.sent),0)::int sent,COALESCE(SUM(cnt.failed),0)::int failed,CASE WHEN BOOL_OR(c.status='running') THEN 'running' WHEN BOOL_OR(c.status='paused') THEN 'paused' ELSE MIN(c.status) END status FROM support_blast_campaigns c CROSS JOIN LATERAL (SELECT c.total total,COUNT(r.id) FILTER(WHERE r.status='sent')::int sent,COUNT(r.id) FILTER(WHERE r.status='failed')::int failed FROM support_blast_recipients r WHERE r.campaign_id=c.id) cnt WHERE (${campaignGroup})=ANY($2::text[]) GROUP BY 1`,[patterns,rows.rows.map(row=>row.id)]);
 const byId=new Map(progress.rows.map(row=>[row.id,row]));for(const row of rows.rows){const p=byId.get(row.id);if(p){row.total+=p.total-p.campaigns;row.sent+=p.sent;row.failed+=p.failed;row.status=p.status;}}
 return {...paged(await withDestinations(rows.rows),count.rows[0].total,page,pageSize),automations:await automatedMessages()};
}
