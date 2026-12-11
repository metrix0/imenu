import { NextResponse } from "next/server";

import {buildExpiryMessage as buildMessage,CARD_RENEWAL_FAILURE_MESSAGE,CARD_RENEWAL_PENDING_MESSAGE,buildCardRenewalGraceMessage,type ReminderProducts} from "@/lib/services/addonExpiryMessage";
import { automationPhones, resolveAutomationRecipient, type AutomationContact } from "@/lib/services/automationRecipient";
import { query } from "@/lib/database/sql";
import { expiryUsageSql, getUsedPlusFeatures, type UsageRow } from "@/lib/dev/plusUsage";
import { isWahaHttpErrorStatus, sendWahaText } from "@/lib/services/wahaClient";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUSINESS_TIME_ZONE = "America/Sao_Paulo";

type ExpiringAddonRow = {
    addon_id: string;
    restaurant_id: string;
    product_key: string;
    reminder_kind: "pix" | "card";
    owner_phone: string | null;
    store_phone: string | null;
};

type FailedRenewalRow = {
    restaurant_id: string;
    addon_id: string;
    renewal_date: string;
    renewal_status: string;
    access_until: string | Date;
    still_active: boolean;
    owner_phone: string | null;
    store_phone: string | null;
};

type SupportConnectionRow = {
    session_name: string;
};

function isAuthorized(request: Request): boolean {
    const cronSecret = process.env.CRON_SECRET?.trim();
    return Boolean(
        cronSecret &&
            request.headers.get("authorization") === "Bearer " + cronSecret
    );
}

function businessDate(): string {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: BUSINESS_TIME_ZONE,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return value.year + "-" + value.month + "-" + value.day;
}

export async function GET(request: Request) {
    if (!isAuthorized(request)) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const support = await query<SupportConnectionRow>(
        "SELECT session_name FROM public.support_whatsapp_connection WHERE id = 'default' AND desired_state = 'connected' AND status = 'WORKING' LIMIT 1"
    );

    const sessionName = support.rows[0]?.session_name;
    if (!sessionName) {
        return NextResponse.json(
            { error: "WhatsApp de suporte não está conectado." },
            { status: 503 }
        );
    }

    const expiring = await query<ExpiringAddonRow>(
        `
        SELECT
            ra.restaurant_id,
            ra.id::text AS addon_id,
            ra.product_key,
            CASE WHEN ra.payment_provider = 'asaas' THEN 'card' ELSE 'pix' END AS reminder_kind,
            u.raw_user_meta_data->>'phone' AS owner_phone,
            r.store_whatsapp AS store_phone
        FROM public.restaurant_addons ra
        JOIN public.restaurants r ON r.id = ra.restaurant_id
        LEFT JOIN auth.users u ON u.id = r.user_id
        WHERE ra.current_period_ends_at IS NOT NULL
          AND (ra.current_period_ends_at AT TIME ZONE 'America/Sao_Paulo')::date =
              (NOW() AT TIME ZONE 'America/Sao_Paulo')::date + 1
          AND (
              (
                  (
                      ra.payment_provider = 'mercadopago'
                      OR (
                          ra.payment_provider = 'payzu'
                          AND UPPER(COALESCE(ra.payzu_payment_method, '')) = 'PIX'
                          AND ra.payzu_recurrence_id IS NULL
                      )
                  )
                  AND ra.status IN ('active', 'canceled', 'past_due')
              )
              OR (
                  ra.payment_provider = 'asaas'
                  AND ra.status = 'canceled'
                  AND ra.asaas_subscription_id IS NOT NULL
                  AND EXISTS (
                      SELECT 1
                      FROM public.restaurant_addon_payments payment
                      WHERE payment.addon_id = ra.id
                        AND UPPER(COALESCE(payment.billing_type, '')) = 'CREDIT_CARD'
                        AND (
                            payment.paid_at IS NOT NULL
                            OR UPPER(COALESCE(payment.status, '')) IN
                                ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH')
                        )
                  )
              )
          )
          AND ra.product_key = 'ia_plus'
        ORDER BY ra.restaurant_id, ra.product_key
        `
    );

    const grouped = new Map<
        string,
        { contact: AutomationContact; products: ReminderProducts; addonIds: string[] }
    >();

    for (const row of expiring.rows) {
        const current = grouped.get(row.restaurant_id) || {
            contact: { owner_phone: row.owner_phone, store_phone: row.store_phone },
            products: { pix: [], card: [] },
            addonIds: [],
        };

        current.products[row.reminder_kind].push(row.product_key);
        current.addonIds.push(row.addon_id);
        grouped.set(row.restaurant_id, current);
    }

    // Warn on confirmed failures from the due date, or pending renewals from the final grace day.
    const failures = await query<FailedRenewalRow>(`
        SELECT a.restaurant_id, a.id::text AS addon_id,
               public.imenu_plus_card_due_date(a)::text AS renewal_date,
               UPPER(renewal.status) AS renewal_status,
               public.imenu_plus_effective_end(a) AS access_until,
               public.imenu_plus_has_access(a) AS still_active,
               u.raw_user_meta_data->>'phone' AS owner_phone,
               r.store_whatsapp AS store_phone
        FROM public.restaurant_addons a
        JOIN public.restaurants r ON r.id = a.restaurant_id
        LEFT JOIN auth.users u ON u.id = r.user_id
        JOIN LATERAL (
            SELECT p.due_date, p.billing_type, p.status, p.paid_at, p.amount_cents
            FROM public.restaurant_addon_payments p
            WHERE p.addon_id = a.id
              AND p.due_date = public.imenu_plus_card_due_date(a)
            ORDER BY p.created_at DESC, p.id DESC
            LIMIT 1
        ) renewal ON TRUE
        WHERE a.product_key = 'ia_plus'
          AND a.payment_provider = 'asaas'
          AND a.asaas_subscription_id IS NOT NULL
          AND a.status IN ('active', 'past_due')
          AND a.canceled_at IS NULL
          AND public.imenu_plus_card_due_date(a) <= (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
          AND public.imenu_plus_effective_end(a) >= NOW() - INTERVAL '7 days'
          AND UPPER(renewal.billing_type) = 'CREDIT_CARD'
          AND (
              UPPER(renewal.status) IN ('OVERDUE', 'CREDIT_CARD_CAPTURE_REFUSED')
              OR (
                  UPPER(renewal.status) = 'PENDING'
                  AND (NOW() AT TIME ZONE 'America/Sao_Paulo')::date >=
                      (public.imenu_plus_effective_end(a) AT TIME ZONE 'America/Sao_Paulo')::date - 1
              )
          )
          AND renewal.paid_at IS NULL
          AND renewal.amount_cents > 0
          AND NOT EXISTS (
              SELECT 1 FROM public.restaurant_addon_payments paid
              WHERE paid.addon_id = a.id AND paid.due_date = renewal.due_date
                AND paid.paid_at IS NOT NULL
                AND UPPER(paid.status) IN ('CONFIRMED', 'RECEIVED', 'RECEIVED_IN_CASH')
          )
          AND NOT EXISTS (
              SELECT 1 FROM public.restaurant_addons other
              JOIN public.restaurants owned ON owned.id = other.restaurant_id
              WHERE COALESCE(owned.user_id, owned.id) = COALESCE(r.user_id, r.id)
                AND other.id <> a.id
                AND public.imenu_plus_has_access(other)
          )
        ORDER BY a.restaurant_id
    `);

    const date = businessDate();
    const notifications = [
        ...Array.from(grouped, ([restaurantId, notice]) => ({
            restaurantId, contact: notice.contact,
            dedupeKey: "support:addon-expiry:" + restaurantId + ":" + date,
            message: buildMessage(notice.products),
            expiry: notice,
        })),
        ...failures.rows.map(row => ({
            restaurantId: row.restaurant_id,
            contact: { owner_phone: row.owner_phone, store_phone: row.store_phone },
            dedupeKey: "support:addon-renewal-failure:" + row.restaurant_id + ":" + row.addon_id + ":" + row.renewal_date,
            message: !row.still_active ? CARD_RENEWAL_FAILURE_MESSAGE
                : row.renewal_status === "PENDING" ? CARD_RENEWAL_PENDING_MESSAGE
                : buildCardRenewalGraceMessage(row.access_until),
            expiry: null,
        })),
    ];

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    for (const { restaurantId, contact, dedupeKey, message: defaultMessage, expiry } of notifications) {
        const phone = automationPhones(contact)[0];
        if (!phone) {
            skipped += 1;
            continue;
        }

        const chatId = phone + "@c.us";

        const claim = await query(
            "INSERT INTO public.whatsapp_outbound_messages (dedupe_key, restaurant_id, chat_id, message_type, status, updated_at) VALUES ($1, $2, $3, 'text', 'sending', NOW()) ON CONFLICT (dedupe_key) DO UPDATE SET status='sending', updated_at=NOW(), last_error=NULL WHERE whatsapp_outbound_messages.status='failed' AND (whatsapp_outbound_messages.context->>'retryable'='true' OR whatsapp_outbound_messages.last_error='Número não existe no WhatsApp.') RETURNING dedupe_key",
            [dedupeKey, restaurantId, chatId]
        );

        if (claim.rowCount === 0) {
            skipped += 1;
            continue;
        }

        let dispatchStarted = false;
        try {
            let message = defaultMessage;
            if (expiry) {
                // Reuse the popup adoption calculation, only for newly claimed expiry reminders.
                // No GMV reads; metric errors must not prevent the renewal notice.
                try {
                    const usage = await query<UsageRow>(expiryUsageSql, [restaurantId, expiry.addonIds]);
                    const used = [...new Set(usage.rows.flatMap(row => getUsedPlusFeatures(row)))];
                    message = buildMessage(expiry.products, used);
                } catch (error) {
                    console.error("[ADDON_EXPIRY_WHATSAPP] Falha ao verificar uso:", error);
                }
            }
            await query("UPDATE whatsapp_outbound_messages SET context=$2::jsonb WHERE dedupe_key=$1", [dedupeKey, JSON.stringify({ message, sender: "support" })]);
            const resolved = await resolveAutomationRecipient(sessionName, contact).catch(error => {
                if (error instanceof Error && error.message === "Contato bloqueado.") throw error;
                return resolveAutomationRecipient(sessionName, contact);
            });
            if (!resolved) throw new Error("Número não existe no WhatsApp.");
            dispatchStarted = true;
            try {
                await sendWahaText(sessionName, resolved.chatId, message);
            } catch (error) {
                if (!isWahaHttpErrorStatus(error, 429)) throw error;
                await new Promise(resolve => setTimeout(resolve, 1000));
                await sendWahaText(sessionName, resolved.chatId, message);
            }

            await query(
                "UPDATE public.whatsapp_outbound_messages SET status = 'sent', chat_id = $2, last_error = NULL, updated_at = NOW() WHERE dedupe_key = $1",
                [dedupeKey, resolved.chatId]
            );
            sent += 1;
        } catch (error) {
            await query(
                "UPDATE public.whatsapp_outbound_messages SET status = 'failed', last_error = $2, context=COALESCE(context,'{}'::jsonb) || jsonb_build_object('retryable',$3::boolean), updated_at = NOW() WHERE dedupe_key = $1",
                [
                    dedupeKey,
                    error instanceof Error
                        ? error.message.slice(0, 500)
                        : "Falha ao enviar pelo WAHA",
                    !dispatchStarted || isWahaHttpErrorStatus(error, 429),
                ]
            );
            failed += 1;
        }
    }

    return NextResponse.json({
        date,
        restaurants: new Set(notifications.map(row => row.restaurantId)).size,
        sent,
        skipped,
        failed,
    }, { status: failed ? 503 : 200 });
}
