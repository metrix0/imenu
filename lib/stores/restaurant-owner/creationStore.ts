// lib/creationStore.ts
"use client";
import { create } from "zustand";
import { persist, createJSONStorage } from 'zustand/middleware';
import type { FiscalChannels } from '@/lib/nfce/channels';
import type { MobilePrintSettings } from '@/lib/printer/mobileReceipt';

type PlusSnapshot = { restaurantId: string; active: boolean; checkedAt: number; periodEndsAt?: string | null; periodCheckedAt?: number };
export type FiscalSnapshot = { restaurantId: string; available: boolean; archive: boolean; configured: boolean; enabled: boolean; channels: FiscalChannels; checkedAt: number };

type MobilePrintSnapshot = { restaurantId: string; settings: MobilePrintSettings; checkedAt: number };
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
    storeLogoSnapshot: StoreLogoSnapshot | null;
    rememberStoreLogo: (snapshot: StoreLogoSnapshot) => void;
    rememberMobilePrint: (snapshot: MobilePrintSnapshot) => void;
    rememberPlus: (restaurantId: string, active: boolean, checkedAt: number, periodEndsAt?: string | null) => void;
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
};

export const useCreationStore = create<CreationState>()(
    persist(
        (set) => ({
            ...emptyCreation,
            setRestaurantId: (id) => set(state => state.restaurantId === id ? { restaurantId: id } : { restaurantId: id, restaurantSlug: null, plusSnapshot: null, fiscalSnapshot: null, mobilePrintSnapshot: null, storeLogoSnapshot: null }),
            rememberPlus: (restaurantId, active, checkedAt, periodEndsAt) => set(state => {
                if (state.restaurantId !== restaurantId) return state;
                const previous = state.plusSnapshot?.restaurantId === restaurantId ? state.plusSnapshot : null;
                // Feature responses report entitlement but not its date. Do not lose a
                // verified deadline merely because a later feature read completed first.
                if (previous && previous.checkedAt > checkedAt) {
                    if (previous.active !== active || periodEndsAt === undefined || (previous.periodCheckedAt ?? 0) > checkedAt) return state;
                    return { plusSnapshot: { ...previous, periodEndsAt, periodCheckedAt: checkedAt } };
                }
                const sameAccess = previous?.active === active;
                return { plusSnapshot: {
                    restaurantId, active, checkedAt,
                    periodEndsAt: periodEndsAt !== undefined ? periodEndsAt : sameAccess ? previous?.periodEndsAt : null,
                    periodCheckedAt: periodEndsAt !== undefined ? checkedAt : sameAccess ? previous?.periodCheckedAt : undefined,
                } };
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
