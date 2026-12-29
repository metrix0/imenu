import { runPostHogQuery } from "@/lib/analytics/posthogQuery";
import type { SetupStage } from "@/lib/analytics/plusSetup";

const steps = {
    welcome: "Boas-vindas",
    phone: "WhatsApp pessoal",
    marketing: "Marketing WhatsApp",
    bot: "Robô WhatsApp",
    menu: "Seu cardápio",
    explore: "Explore seu iMenu Plus",
} satisfies Record<SetupStage, string>;

export type PlusSetupReport = Awaited<ReturnType<typeof getPlusSetupReport>>;

export async function getPlusSetupReport(startAt: string, endAt: string) {
    const start = Math.floor(Date.parse(startAt) / 1000);
    const end = Math.ceil(Date.parse(endAt) / 1000);
    // Attribute outcomes to the opening, even when a setup crosses midnight.
    const rows = await runPostHogQuery(`
        SELECT toString(properties.action) AS action, toString(properties.step) AS step,
               uniqExact(distinct_id) AS owners
        FROM events
        WHERE event = 'imenu_plus_setup' AND properties.environment = 'production'
          AND timestamp >= toDateTime(${start})
          AND properties.setup_id IN (
              SELECT properties.setup_id FROM events
              WHERE event = 'imenu_plus_setup' AND properties.environment = 'production'
                AND properties.action = 'opened'
                AND timestamp >= toDateTime(${start}) AND timestamp < toDateTime(${end})
          )
        GROUP BY action, step
    `);
    const count = (action: string, step: string) =>
        Number(rows.find(([a, s]) => a === action && s === step)?.[2] ?? 0);
    return {
        opened: count("opened", "welcome"),
        started: count("started", "welcome"),
        deferred: count("deferred", "welcome"),
        completed: count("completed", "explore"),
        changed: count("phone_changed", "phone"),
        kept: count("phone_kept", "phone"),
        steps: Object.entries(steps).map(([id, label]) => ({
            id, label, reached: count("step_viewed", id), closed: count("closed", id),
        })),
    };
}
