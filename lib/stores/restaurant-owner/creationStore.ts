// lib/creationStore.ts
"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from 'zustand/middleware';
import type { FiscalChannels } from '@/lib/nfce/channels';
import type { MobilePrintSettings } from '@/lib/printer/mobileReceipt';
import type { PanelHours } from './panelHoursCache';
import type { ManualRenewalKind } from '@/lib/addons/expiry';

type PlusSnapshot = { restaurantId: string; active: boolean; checkedAt: number; periodEndsAt?: string | null; periodCheckedAt?: number; renewalKind?: ManualRenewalKind | null };
export type FiscalSnapshot = { restaurantId: string; available: boolean; archive: boolean; configured: boolean; enabled: boolean; channels: FiscalChannels; checkedAt: number };

type MobilePrintSnapshot = { restaurantId: string; settings: MobilePrintSettings; checkedAt: number };
export type StoreHoursFields = Pick<PanelHours, 'availability_json' | 'is_closed' | 'manual_open_until' | 'paused_at' | 'vacation_period'>;
type StoreHoursSnapshot = StoreHoursFields & { restaurantId: string };
type StoreLogoSnapshot = { restaurantId: string; path: string | null };
type OnboardingCompletion = { restaurantId: string; slug: string; completedAt: string };

type CreationState = {
    restaurantId: string | null;
    email: string | null; 
    productSelectionCompleted: boolean;
    setRestaurantId: (id: string) => void;
    setEmail: (email: string) => void;
    setProductSelectionCompleted: (completed: boolean) => void;
    clear: () => void;
    plusSnapshot: PlusSnapshot | null;
    fiscalSnapshot: FiscalSnapshot | null;
    mobilePrintSnapshot: MobilePrintSnapshot | null;
    storeHoursSnapshot: StoreHoursSnapshot | null;
    rememberStoreHours: (restaurantId: string, hours: StoreHoursFields) => void;
    patchStoreHours: (restaurantId: string, patch: Partial<StoreHoursFields>) => void;
    storeLogoSnapshot: StoreLogoSnapshot | null;
    rememberStoreLogo: (snapshot: StoreLogoSnapshot) => void;
    rememberMobilePrint: (snapshot: MobilePrintSnapshot) => void;
    rememberPlus: (restaurantId: string, active: boolean, checkedAt: number, periodEndsAt?: string | null, renewalKind?: ManualRenewalKind | null) => void;
    rememberFiscal: (snapshot: FiscalSnapshot) => void;
    onboardingCompletion: OnboardingCompletion | null;
    completeOnboarding: (restaurantId: string, slug: string, completedAt: string | null) => void;
    restaurantSlug?: string | null;
    setRestaurantSlug: (slug: string | null) => void;
};

const emptyCreation = {
    restaurantId: null,
    restaurantSlug: null,
    email: null,
    productSelectionCompleted: false,
    onboardingCompletion: null,
    plusSnapshot: null,
    fiscalSnapshot: null,
    mobilePrintSnapshot: null,
    storeLogoSnapshot: null,
    storeHoursSnapshot: null,
};

export const useCreationStore = create<CreationState>()(
    persist(
        (set) => ({
            ...emptyCreation,
            setRestaurantId: (id) => set(state => state.restaurantId === id ? { restaurantId: id } : { restaurantId: id, restaurantSlug: null, plusSnapshot: null, fiscalSnapshot: null, mobilePrintSnapshot: null, storeLogoSnapshot: null, storeHoursSnapshot: null }),
            rememberPlus: (restaurantId, active, checkedAt, periodEndsAt, renewalKind) => set(state => {
                if (state.restaurantId !== restaurantId) return state;
                const previous = state.plusSnapshot?.restaurantId === restaurantId ? state.plusSnapshot : null;
                // Feature responses report entitlement but not its date. Do not lose a
                // verified deadline merely because a later feature read completed first.
                if (previous && previous.checkedAt > checkedAt) {
                    if (previous.active !== active || periodEndsAt === undefined || (previous.periodCheckedAt ?? 0) > checkedAt) return state;
                    return { plusSnapshot: { ...previous, periodEndsAt, periodCheckedAt: checkedAt, renewalKind: renewalKind ?? null } };
                }
                const sameAccess = previous?.active === active;
                return { plusSnapshot: {
                    restaurantId, active, checkedAt,
                    periodEndsAt: periodEndsAt !== undefined ? periodEndsAt : sameAccess ? previous?.periodEndsAt : null,
                    periodCheckedAt: periodEndsAt !== undefined ? checkedAt : sameAccess ? previous?.periodCheckedAt : undefined,
                    renewalKind: periodEndsAt !== undefined ? renewalKind ?? null : sameAccess ? previous?.renewalKind : null,
                } };
            }),
            rememberStoreHours: (restaurantId, hours) => set(state => state.restaurantId !== restaurantId ? state : {
                storeHoursSnapshot: { restaurantId, availability_json: hours.availability_json, is_closed: hours.is_closed, manual_open_until: hours.manual_open_until, paused_at: hours.paused_at, vacation_period: hours.vacation_period },
            }),
            patchStoreHours: (restaurantId, patch) => set(state => {
                const previous = state.storeHoursSnapshot;
                if (state.restaurantId !== restaurantId || previous?.restaurantId !== restaurantId) return state;
                const next = { ...previous };
                if ('availability_json' in patch) next.availability_json = patch.availability_json ?? null;
                if ('is_closed' in patch) next.is_closed = patch.is_closed ?? null;
                if ('manual_open_until' in patch) next.manual_open_until = patch.manual_open_until ?? null;
                if ('paused_at' in patch) next.paused_at = patch.paused_at ?? null;
                if ('vacation_period' in patch) next.vacation_period = patch.vacation_period ?? null;
                return { storeHoursSnapshot: next };
            }),
            rememberStoreLogo: snapshot => set(state =>
                state.restaurantId !== snapshot.restaurantId || (state.storeLogoSnapshot?.restaurantId === snapshot.restaurantId && state.storeLogoSnapshot.path === snapshot.path)
                    ? state : { storeLogoSnapshot: snapshot }),
            rememberFiscal: snapshot => set(state =>
                state.restaurantId !== snapshot.restaurantId || (state.fiscalSnapshot?.checkedAt ?? 0) > snapshot.checkedAt
                    ? state : { fiscalSnapshot: snapshot }),
            rememberMobilePrint: snapshot => set(state =>
                state.restaurantId !== snapshot.restaurantId || (state.mobilePrintSnapshot?.checkedAt ?? 0) > snapshot.checkedAt
                    ? state : { mobilePrintSnapshot: snapshot }),
            setEmail: (email) => set({ email: email }), 
            setProductSelectionCompleted: (completed) =>
                set({ productSelectionCompleted: completed }),
            clear: () => set(emptyCreation),
            completeOnboarding: (restaurantId, slug, completedAt) => set({
                ...emptyCreation,
                restaurantId,
                restaurantSlug: slug,
                onboardingCompletion: completedAt ? { restaurantId, slug, completedAt } : null,
            }),
            setRestaurantSlug: (slug) => set({ restaurantSlug: slug }),
        }),
        {
            name: 'restaurant-creation-storage',
            storage: createJSONStorage(() => localStorage),
        }
    )
);

/** Cached presentation only: every paid operation still requires server authorization. */
export function useRestaurantPlus(restaurantId: string | null | undefined): boolean | null {
    return useCreationStore(state => restaurantId && state.plusSnapshot?.restaurantId === restaurantId
        ? state.plusSnapshot.active : null);
}
