"use client";

import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "./creationStore";
import type { Availability } from "@/components/restaurant-owner/configuracoes/WeeklyScheduleClick";
import type { VacationPeriod } from "@/lib/menu/storeHoursOverride";

export const PANEL_HOURS_CHANGED = "imenu:panel-hours-changed";

export type PanelHours = {
    is_closed: string | null;
    manual_open_until: string | null;
    paused_at: string | null;
    vacation_period?: VacationPeriod | null;
    availability_json: Availability | null;
    url_slug: string | null;
    logo_url?: string | null;
    first_time: boolean | null;
    onboarding_completed_at: string | null;
    preorder_only: boolean | null;
    allow_future_order_scheduling: boolean | null;
};

type Entry = {
    value?: PanelHours;
    pending?: Promise<PanelHours>;
    changes: Partial<PanelHours>;
};

// Memory only, isolated by restaurant. Failed reads are never cached.
const entries = new Map<string, Entry>();

export function readPanelHours(id: string, refresh = false): Promise<PanelHours> {
    let entry = entries.get(id);
    if (!entry) {
        entry = { changes: {} };
        entries.set(id, entry);
    }
    if (entry.pending) return entry.pending;
    if (entry.value && !refresh) {
        useCreationStore.getState().rememberStoreHours(id, entry.value);
        return Promise.resolve(entry.value);
    }
    const current = entry;
    current.changes = {};
    current.pending = Promise.resolve(supabase.from("restaurants")
        .select("is_closed,manual_open_until,paused_at,vacation_period,availability_json,url_slug,logo_url,first_time,onboarding_completed_at,preorder_only,allow_future_order_scheduling")
        .eq("id", id).single())
        .then(({ data, error }) => {
            if (error || !data) throw error ?? new Error("Restaurante não encontrado.");
            // A confirmed save made during this read must win over its stale response.
            current.value = { ...data, ...current.changes } as PanelHours;
            useCreationStore.getState().rememberStoreHours(id, current.value);
            return current.value;
        }).finally(() => {
            current.pending = undefined;
            current.changes = {};
        });
    return current.pending;
}

/** Drop a completed panel's snapshot; concurrent reads remain coalesced. */
export function releasePanelHours(id: string) {
    const entry = entries.get(id);
    if (entry && !entry.pending) entries.delete(id);
    else if (entry) entry.value = undefined;
}

export function updatePanelHours(id: string, patch: Partial<PanelHours>) {
    const entry = entries.get(id);
    if (entry?.value) entry.value = { ...entry.value, ...patch };
    if (entry?.pending) Object.assign(entry.changes, patch);
    if ('availability_json' in patch || 'is_closed' in patch || 'manual_open_until' in patch || 'paused_at' in patch || 'vacation_period' in patch) {
        useCreationStore.getState().patchStoreHours(id, patch);
    }
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(PANEL_HOURS_CHANGED, { detail: { restaurantId: id, patch } }));
    }
}
