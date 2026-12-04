"use client";

import { supabase } from "@/lib/database/supabaseClient";
import type { Availability } from "@/components/restaurant-owner/configuracoes/WeeklyScheduleClick";

export const PANEL_HOURS_FRESH_MS = 30_000;
export const PANEL_HOURS_CHANGED = "imenu:panel-hours-changed";

export type PanelHours = {
    is_closed: string | null;
    manual_open_until: string | null;
    paused_at: string | null;
    availability_json: Availability | null;
    url_slug: string | null;
    first_time: boolean | null;
    onboarding_completed_at: string | null;
    preorder_only: boolean | null;
    allow_future_order_scheduling: boolean | null;
};

type Entry = {
    value?: PanelHours;
    checkedAt: number;
    pending?: Promise<PanelHours>;
    changes: Partial<PanelHours>;
};

// Memory only, isolated by restaurant. Failed reads are never cached.
const entries = new Map<string, Entry>();

export function readPanelHours(id: string): Promise<PanelHours> {
    let entry = entries.get(id);
    if (!entry) {
        entry = { checkedAt: 0, changes: {} };
        entries.set(id, entry);
    }
    if (entry.pending) return entry.pending;
    if (entry.value && Date.now() - entry.checkedAt < PANEL_HOURS_FRESH_MS) {
        return Promise.resolve(entry.value);
    }
    const current = entry;
    current.changes = {};
    current.pending = Promise.resolve(supabase.from("restaurants")
        .select("is_closed,manual_open_until,paused_at,availability_json,url_slug,first_time,onboarding_completed_at,preorder_only,allow_future_order_scheduling")
        .eq("id", id).single())
        .then(({ data, error }) => {
            if (error || !data) throw error ?? new Error("Restaurante não encontrado.");
            // A confirmed save made during this read must win over its stale response.
            current.value = { ...data, ...current.changes } as PanelHours;
            current.checkedAt = Date.now();
            return current.value;
        }).finally(() => {
            current.pending = undefined;
            current.changes = {};
        });
    return current.pending;
}

export function updatePanelHours(id: string, patch: Partial<PanelHours>) {
    const entry = entries.get(id);
    if (entry?.value) entry.value = { ...entry.value, ...patch };
    if (entry?.pending) Object.assign(entry.changes, patch);
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(PANEL_HOURS_CHANGED, { detail: { restaurantId: id, patch } }));
    }
}
