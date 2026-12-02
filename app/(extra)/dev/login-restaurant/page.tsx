"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { supabase } from "@/lib/database/supabaseClient";

const ALLOWED_DEV_EMAIL = "joaovralmeida@hotmail.com";
const PREVIEW_ORIGIN = "https://preview.imenuapp.com.br";
const PRODUCTION_ORIGIN = "https://imenuapp.com.br";
const WWW_PRODUCTION_ORIGIN = "https://www.imenuapp.com.br";

function getRestaurantLoginOrigin(): string {
    if (window.location.origin === PREVIEW_ORIGIN) {
        return PRODUCTION_ORIGIN;
    }

    if (
        window.location.origin === PRODUCTION_ORIGIN ||
        window.location.origin === WWW_PRODUCTION_ORIGIN
    ) {
        return PREVIEW_ORIGIN;
    }

    return window.location.origin;
}

type AccessState = "checking" | "allowed" | "forbidden" | "signed-out";

type RestaurantResult = {
    id: string;
    name: string;
    url_slug: string | null;
    phone: string | null;
    store_whatsapp: string | null;
    user_id: string | null;
    owner_email: string | null;
    owner_name: string | null;
    created_at: string | null;
    custom_domain: string | null;
    last_sign_in_at: string | null;
};

function displayPhone(value: string | null): string {
    if (!value) return "—";

    const digits = value.replace(/\D/g, "");
    const localDigits =
        digits.startsWith("55") && digits.length >= 12
            ? digits.slice(2)
            : digits;

    if (localDigits.length === 11) {
        return `(${localDigits.slice(0, 2)}) ${localDigits.slice(
            2,
            7
        )}-${localDigits.slice(7)}`;
    }

    if (localDigits.length === 10) {
        return `(${localDigits.slice(0, 2)}) ${localDigits.slice(
            2,
            6
        )}-${localDigits.slice(6)}`;
    }

    return value;
}

export default function DevRestaurantAccessPage() {
    const router = useRouter();

    const [accessState, setAccessState] =
        useState<AccessState>("checking");
    const [search, setSearch] = useState("");
    const [restaurants, setRestaurants] = useState<RestaurantResult[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [enteringRestaurantId, setEnteringRestaurantId] = useState<
        string | null
    >(null);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;

        const checkAccess = async () => {
            const {
                data: { user },
                error: userError,
            } = await supabase.auth.getUser();

            if (!active) return;

            if (userError || !user) {
                setAccessState("signed-out");
                return;
            }

            if (
                user.email?.trim().toLowerCase() !== ALLOWED_DEV_EMAIL
            ) {
                setAccessState("forbidden");
                return;
            }

            setAccessState("allowed");
        };

        void checkAccess();

        return () => {
            active = false;
        };
    }, []);

    const runSearch = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();

        const normalizedSearch = search.trim();
        if (!normalizedSearch) {
            setRestaurants([]);
            setError("Digite um nome, e-mail, telefone ou ID.");
            return;
        }

        setIsSearching(true);
        setError("");

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();

            if (!session?.access_token) {
                setAccessState("signed-out");
                return;
            }

            const response = await fetch(
                `/api/dev/restaurants?q=${encodeURIComponent(
                    normalizedSearch
                )}`,
                {
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                    },
                    cache: "no-store",
                }
            );

            const payload = (await response.json()) as {
                restaurants?: RestaurantResult[];
                error?: string;
            };

            if (response.status === 401) {
                setAccessState("signed-out");
                return;
            }

            if (response.status === 403) {
                setAccessState("forbidden");
                return;
            }

            if (!response.ok) {
                throw new Error(payload.error || "Erro ao buscar restaurantes.");
            }

            setRestaurants(payload.restaurants || []);
        } catch (caught) {
            setRestaurants([]);
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Erro ao buscar restaurantes."
            );
        } finally {
            setIsSearching(false);
        }
    };

    const enterRestaurant = async (restaurant: RestaurantResult) => {
        setEnteringRestaurantId(restaurant.id);
        setError("");

        const targetWindow = window.open("", "_blank");
        if (!targetWindow) {
            setError("Permita pop-ups para abrir o painel do restaurante.");
            setEnteringRestaurantId(null);
            return;
        }
        targetWindow.opener = null;

        try {
            const {
                data: { session },
            } = await supabase.auth.getSession();

            if (!session?.access_token) {
                targetWindow.close();
                setAccessState("signed-out");
                return;
            }

            const response = await fetch("/api/dev/restaurants", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${session.access_token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    restaurantId: restaurant.id,
                    targetOrigin: getRestaurantLoginOrigin(),
                }),
                cache: "no-store",
            });

            const payload = (await response.json()) as {
                action_link?: string;
                error?: string;
            };

            if (response.status === 401) {
                targetWindow.close();
                setAccessState("signed-out");
                return;
            }

            if (response.status === 403) {
                targetWindow.close();
                setAccessState("forbidden");
                return;
            }

            if (!response.ok || !payload.action_link) {
                throw new Error(
                    payload.error ||
                        "Não foi possível entrar neste restaurante."
                );
            }

            targetWindow.location.replace(payload.action_link);
            setEnteringRestaurantId(null);
        } catch (caught) {
            targetWindow.close();
            setError(
                caught instanceof Error
                    ? caught.message
                    : "Não foi possível entrar neste restaurante."
            );
            setEnteringRestaurantId(null);
        }
    };

    if (accessState === "checking") {
        return (
            <main className="flex min-h-screen items-center justify-center bg-gray-50 panel-bg-canvas p-6">
                <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">Verificando acesso…</p>
            </main>
        );
    }

    if (accessState === "signed-out") {
        return (
            <main className="flex min-h-screen items-center justify-center bg-gray-50 panel-bg-canvas p-6">
                <div className="w-full max-w-md rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-8 text-center shadow-sm panel-surface-shadow">
                    <h1 className="text-xl panel-type-xl font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                        Faça login primeiro
                    </h1>
                    <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Entre com {ALLOWED_DEV_EMAIL} para acessar esta ferramenta.
                    </p>
                    <button
                        type="button"
                        onClick={() => router.push("/restaurante/login")}
                        className="mt-6 rounded-lg panel-radius-card bg-brand panel-primary-action px-5 py-2.5 text-sm panel-type-sm font-medium text-white"
                    >
                        Ir para o login
                    </button>
                </div>
            </main>
        );
    }

    if (accessState === "forbidden") {
        return (
            <main className="flex min-h-screen items-center justify-center bg-gray-50 panel-bg-canvas p-6">
                <div className="w-full max-w-md rounded-2xl panel-radius-card border panel-control-border border-red-200 bg-white p-8 text-center shadow-sm panel-surface-shadow">
                    <h1 className="text-xl panel-type-xl font-semibold panel-weight-medium text-red-700">
                        Acesso negado
                    </h1>
                    <p className="mt-2 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Esta página está disponível somente para {ALLOWED_DEV_EMAIL}.
                    </p>
                </div>
            </main>
        );
    }

    return (
        <main className="min-h-screen bg-gray-50 panel-bg-canvas px-4 py-10 sm:px-6">
            <div className="mx-auto max-w-5xl space-y-6">
                <header>
                    <p className="text-sm panel-type-sm font-medium text-brand panel-accent">/dev</p>
                    <h1 className="mt-1 text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Entrar em um restaurante
                    </h1>
                    <p className="mt-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                        Busque por nome, e-mail, ID, celular do responsável ou WhatsApp da loja.
                    </p>
                </header>

                <form
                    onSubmit={runSearch}
                    className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow"
                >
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <input
                            type="search"
                            value={search}
                            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
                                setSearch(event.target.value)
                            }
                            placeholder="Nome, e-mail, telefone ou UUID"
                            autoComplete="off"
                            autoFocus
                            className="min-w-0 flex-1 rounded-lg panel-radius-card border panel-control-border border-gray-300 panel-border-standard px-4 py-3 text-sm panel-type-sm outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20"
                        />
                        <button
                            type="submit"
                            disabled={isSearching}
                            className="rounded-lg panel-radius-card bg-brand panel-primary-action px-6 py-3 text-sm panel-type-sm font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isSearching ? "Buscando…" : "Buscar"}
                        </button>
                    </div>

                    {error && (
                        <p className="mt-3 text-sm panel-type-sm text-red-600">{error}</p>
                    )}
                </form>

                {!isSearching && restaurants.length === 0 && !error && (
                    <div className="rounded-2xl panel-radius-card border panel-control-border border-dashed border-gray-300 panel-border-standard bg-white p-10 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                        Os resultados aparecerão aqui.
                    </div>
                )}

                <div className="space-y-3">
                    {restaurants.map((restaurant) => (
                        <article
                            key={restaurant.id}
                            className="rounded-2xl panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-white p-5 shadow-sm panel-surface-shadow"
                        >
                            <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
                                <div className="min-w-0">
                                    <h2 className="truncate text-lg panel-type-lg font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                        {restaurant.name}
                                    </h2>
                                    <p className="mt-1 break-all font-mono text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                        {restaurant.id}
                                    </p>

                                    <dl className="mt-4 grid gap-x-8 gap-y-3 text-sm panel-type-sm sm:grid-cols-2">
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">E-mail do responsável</dt>
                                            <dd className="break-all font-medium text-gray-800 panel-text-primary">{restaurant.owner_email || "—"}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Nome do responsável</dt>
                                            <dd className="break-words font-medium text-gray-800 panel-text-primary">{restaurant.owner_name || "—"}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Celular do responsável</dt>
                                            <dd className="font-medium text-gray-800 panel-text-primary">{displayPhone(restaurant.phone)}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">WhatsApp da loja</dt>
                                            <dd className="font-medium text-gray-800 panel-text-primary">{displayPhone(restaurant.store_whatsapp)}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Domínio personalizado</dt>
                                            <dd className="break-all font-medium text-gray-800 panel-text-primary">{restaurant.custom_domain || "—"}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Cadastro</dt>
                                            <dd className="font-medium text-gray-800 panel-text-primary">
                                                {restaurant.created_at
                                                    ? new Date(restaurant.created_at).toLocaleDateString("pt-BR")
                                                    : "—"}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Último acesso do responsável</dt>
                                            <dd className="font-medium text-gray-800 panel-text-primary">
                                                {restaurant.last_sign_in_at
                                                    ? new Date(restaurant.last_sign_in_at).toLocaleDateString("pt-BR")
                                                    : "—"}
                                            </dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">Slug</dt>
                                            <dd className="break-all font-medium text-gray-800 panel-text-primary">{restaurant.url_slug || "—"}</dd>
                                        </div>
                                        <div>
                                            <dt className="text-xs panel-type-xs text-gray-500 panel-text-secondary">User ID</dt>
                                            <dd className="break-all font-mono text-xs panel-type-xs text-gray-700">{restaurant.user_id || "—"}</dd>
                                        </div>
                                    </dl>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => void enterRestaurant(restaurant)}
                                    disabled={enteringRestaurantId !== null}
                                    className="shrink-0 rounded-lg panel-radius-card bg-brand panel-primary-action px-5 py-3 text-sm panel-type-sm font-medium text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {enteringRestaurantId === restaurant.id
                                        ? "Entrando…"
                                        : "Entrar no painel"}
                                </button>
                            </div>
                        </article>
                    ))}
                </div>
            </div>
        </main>
    );
}
