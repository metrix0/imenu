import { normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import { query, withTransaction } from "@/lib/database/sql";
import { DEFAULT_DELIVERY_RANGES } from "@/lib/delivery/defaultRanges";
import { hasOrderHours } from "@/lib/menu/orderAvailability";
import { nextStoreMidnight } from "@/lib/menu/storeHoursOverride";
import { generateUnnamedRestaurantName } from "@/lib/restaurantCreation";
import { seedEmptyMenuExample } from "@/lib/menu/onboarding";
import { seedPizzaExample } from "@/lib/pizza/onboarding";
import { NextResponse } from "next/server";
import { hasIMenuPlusAccess } from "@/lib/addons/access";
import { requireRestaurantOwner, RestaurantOwnerAuthError } from "@/lib/auth/restaurantOwner";

function normalizeSlug(value: string): string {
    return String(value || "")
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
}

function normalizeStoredPhone(value: unknown): string | null {
    const digits = String(value ?? "").replace(/\D/g, "").slice(0, 13);
    return digits || null;
}

function normalizePublicWhatsApp(value: unknown): string {
    const digits = String(value ?? "").replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("55") && digits.length >= 12) return digits;
    if (digits.length === 10 || digits.length === 11) return `55${digits}`;
    return digits;
}

function getPublicRestaurantLogoUrl(value: unknown): string {
    const logoPath = String(value ?? "").trim();
    if (!logoPath) return "";
    if (/^https?:\/\//i.test(logoPath)) return logoPath;

    const supabaseUrl = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
    if (!supabaseUrl) return logoPath;

    const encodedPath = logoPath
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");

    return `${supabaseUrl}/storage/v1/object/public/restaurant-logos/${encodedPath}`;
}

type SlugQuery = (sql: string, params: string[]) => Promise<{ rows: unknown[] }>;

async function slugExists(slug: string, restaurantId: string, execute: SlugQuery = query): Promise<boolean> {
    if (slug === "testar-robo") return true;
    const { rows } = await execute(
        `
        SELECT 1
        FROM public.restaurants
        WHERE url_slug = $1
          AND id <> $2
        LIMIT 1
        `,
        [slug, restaurantId]
    );
    return rows.length > 0;
}

async function generateUniqueSlug(
    source: string,
    restaurantId: string,
    execute: SlugQuery = query,
): Promise<string> {
    const base = normalizeSlug(source) || "restaurante";
    if (!(await slugExists(base, restaurantId, execute))) return base;

    for (let attempt = 0; attempt < 40; attempt += 1) {
        const suffix = Math.floor(1000 + Math.random() * 9000);
        const candidate = `${base}-${suffix}`;
        if (!(await slugExists(candidate, restaurantId, execute))) return candidate;
    }

    const fallback = `${base}-${Date.now().toString().slice(-7)}`;
    if (!(await slugExists(fallback, restaurantId, execute))) return fallback;
    throw new Error("Não foi possível gerar um endereço único para a loja.");
}

export async function PATCH(
    request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const { id } = await context.params;

    if (!id) {
        return NextResponse.json(
            { error: "Restaurant ID is required" },
            { status: 400 }
        );
    }

    let body: Record<string, unknown>;
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    try {
        let ownerId: string | undefined;
        if (Object.hasOwn(body, "phone")) {
            const { user } = await requireRestaurantOwner(request, id);
            if (typeof body.phone !== "string" || !/^\d{11}$/.test(body.phone) || Object.hasOwn(body, "user_id")) {
                return NextResponse.json({ error: "Dados do responsável inválidos." }, { status: 400 });
            }
            ownerId = user.id;
        }

        const currentResult = await query(
            `SELECT id, url_slug FROM public.restaurants WHERE id = $1 LIMIT 1`,
            [id]
        );

        if (currentResult.rows.length === 0) {
            return NextResponse.json(
                { error: "Restaurant not found" },
                { status: 404 }
            );
        }

        const currentRestaurant = currentResult.rows[0];
        const hasExplicitSlug = Object.prototype.hasOwnProperty.call(
            body,
            "url_slug"
        );

        if (hasExplicitSlug) {
            const requestedSlug = normalizeSlug(String(body.url_slug ?? ""));
            if (requestedSlug.length < 3) {
                return NextResponse.json(
                    {
                        error:
                            "O endereço da loja precisa ter pelo menos 3 caracteres.",
                    },
                    { status: 400 }
                );
            }
            if (await slugExists(requestedSlug, id)) {
                return NextResponse.json(
                    {
                        error:
                            "Este endereço já está sendo usado por outro restaurante.",
                    },
                    { status: 409 }
                );
            }
            body.url_slug = requestedSlug;
        } else if (
            body.name &&
            !String(currentRestaurant.url_slug ?? "").trim()
        ) {
            body.url_slug = await generateUniqueSlug(String(body.name), id);
        }

        const allowedFields: Record<string, string> = {
            latitude: "latitude",
            longitude: "longitude",
            address: "address",
            delivery_fee_json: "delivery_fee_json",
            availability_json: "availability_json",
            name: "name",
            phone: "phone",
            store_whatsapp: "store_whatsapp",
            user_id: "user_id",
            logo_url: "logo_url",
            banner_url: "banner_url",
            description: "description",
            min_order_cents: "min_order_cents",
            rating: "rating",
            url_slug: "url_slug",
            is_closed: "is_closed",
            first_time: "first_time",
            creation_step: "creation_step",
            payment_method: "payment_method",
            payment_info: "payment_info",
            payment_info_type: "payment_info_type",
            allowed_payment_methods: "allowed_payment_methods",
            pickup_enabled: "pickup_enabled",
            delivery_disabled: "delivery_disabled",
            prep_time_min_minutes: "prep_time_min_minutes",
            prep_time_max_minutes: "prep_time_max_minutes",
            prep_time_source: "prep_time_source",
        };

        const jsonFields = [
            "address",
            "delivery_fee_json",
            "availability_json",
        ];
        const fieldsToUpdate: string[] = [];
        const values: unknown[] = [id];

        for (const key of Object.keys(body)) {
            const dbColumn = allowedFields[key];
            if (!dbColumn) continue;

            let value = body[key];

            if (jsonFields.includes(dbColumn) || dbColumn.includes("_json")) {
                value = JSON.stringify(value);
            }

            if (dbColumn === "allowed_payment_methods") {
                value = normalizeAllowedPaymentMethods(value);
            }

            if (dbColumn === "store_whatsapp" || dbColumn === "phone") {
                value = normalizeStoredPhone(value);
            }

            if (dbColumn === "delivery_disabled" && typeof value !== "boolean") continue;

            if (dbColumn === "creation_step") {
                const step = Number(value);
                if (![1, 2, 3, 4, 5].includes(step)) continue;
                value = step;
            }

            values.push(value);
            fieldsToUpdate.push(`${dbColumn} = $${values.length}`);
        }

        if (body.use_default_delivery_ranges === true &&
            Number(body.creation_step) === 5 &&
            !Object.prototype.hasOwnProperty.call(body, "delivery_fee_json")) {
            values.push(JSON.stringify(DEFAULT_DELIVERY_RANGES));
            fieldsToUpdate.push(`delivery_fee_json = CASE
                WHEN delivery_fee_mode IS DISTINCT FROM 'neighborhood'
                    AND (delivery_fee_json IS NULL OR delivery_fee_json IN ('null'::jsonb, '[]'::jsonb, '{}'::jsonb))
                THEN $${values.length}::jsonb
                ELSE delivery_fee_json
            END`);
        }

        if (fieldsToUpdate.length === 0) {
            return NextResponse.json(
                { error: "No valid fields provided to update" },
                { status: 400 }
            );
        }

        // Preserve legacy step-4 completion while new registrations finish after step 5.
        const completingOnboarding = [4, 5].includes(Number(body.creation_step)) && body.first_time === false;
        if (completingOnboarding) {
            fieldsToUpdate.push(
                "onboarding_completed_at = CASE WHEN first_time IS DISTINCT FROM FALSE THEN NOW() ELSE onboarding_completed_at END"
            );
        }

        const returnedFields = "id, name, url_slug, store_whatsapp, creation_step, first_time"
            + (completingOnboarding ? ", onboarding_completed_at" : "");
        if (ownerId) values.push(ownerId);
        const ownerFilter = ownerId ? ` AND user_id = $${values.length}` : "";
        const updateSql = `
            UPDATE public.restaurants
            SET ${fieldsToUpdate.join(", ")}, updated_at = NOW()
            WHERE id = $1${ownerFilter}
            RETURNING ${returnedFields}${completingOnboarding ? ", availability_json, preorder_only" : ""}
        `;
        const { rows } = completingOnboarding || ownerId
            ? await withTransaction(async (client) => {
                const previous = completingOnboarding ? (await client.query<{ first_time: boolean | null; name: string | null; pizza_settings: unknown }>(
                    "SELECT first_time, name, pizza_settings FROM public.restaurants WHERE id = $1 FOR UPDATE",
                    [id],
                )).rows[0] : undefined;
                let updated = await client.query(updateSql, values);
                const restaurant = updated.rows[0];
                if (ownerId) {
                    if (!restaurant) throw new RestaurantOwnerAuthError("Acesso negado.", 403);
                    // Notifications read contact metadata. Keep the login phone and all other metadata intact.
                    const account = await client.query(
                        `UPDATE auth.users
                         SET raw_user_meta_data = jsonb_set(COALESCE(raw_user_meta_data, '{}'::jsonb), '{phone}', to_jsonb($2::text)),
                             updated_at = NOW()
                         WHERE id = $1`,
                        [ownerId, body.phone],
                    );
                    if (account.rowCount !== 1) throw new Error("Não foi possível salvar o celular do responsável.");
                }
                if (!completingOnboarding) return updated;
                if (restaurant && (!restaurant.name?.trim() || !restaurant.url_slug?.trim())) {
                    const name = restaurant.name?.trim() ? restaurant.name : generateUnnamedRestaurantName();
                    const slug = restaurant.url_slug?.trim()
                        ? restaurant.url_slug
                        : await generateUniqueSlug(name, id, (sql, params) => client.query(sql, params));
                    updated = await client.query(
                        `UPDATE public.restaurants SET name = $2, url_slug = $3 WHERE id = $1 RETURNING ${returnedFields}`,
                        [id, name, slug],
                    );
                }
                if (previous && previous.first_time !== false) {
                    if (restaurant && restaurant.preorder_only !== true && !hasOrderHours(restaurant.availability_json)) {
                        await client.query(
                            `UPDATE public.restaurants SET is_closed = NULL, manual_open_until = $2::timestamptz
                             WHERE id = $1`,
                            [id, nextStoreMidnight(new Date())],
                        );
                    }
                    await seedPizzaExample(client, id, previous.name, previous.pizza_settings);
                    await seedEmptyMenuExample(client, id);
                }
                return updated;
            })
            : await query(updateSql, values);
        return NextResponse.json({
            success: true,
            updatedId: rows[0].id,
            url_slug: rows[0].url_slug,
            store_whatsapp: rows[0].store_whatsapp,
            creation_step: rows[0].creation_step,
            first_time: rows[0].first_time,
            ...(completingOnboarding && { onboarding_completed_at: rows[0].onboarding_completed_at }),
        });
    } catch (error) {
        if (error instanceof RestaurantOwnerAuthError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        console.error("Error updating restaurant:", error);
        return NextResponse.json(
            {
                error:
                    error instanceof Error
                        ? error.message
                        : "Internal server error",
            },
            { status: 500 }
        );
    }
}

export async function GET(
    _request: Request,
    context: { params: Promise<{ id: string }> }
) {
    const { id } = await context.params;

    if (!id) {
        return NextResponse.json(
            { error: "Restaurant ID is required" },
            { status: 400 }
        );
    }

    try {
        const { rows } = await query(
            `
            SELECT
                id,
                name,
                phone,
                store_whatsapp,
                logo_url,
                address,
                latitude,
                longitude,
                url_slug,
                payment_method,
                payment_info,
                payment_info_type,
                allowed_payment_methods,
                pickup_enabled,
                delivery_disabled,
                creation_step,
                first_time,
                prep_time_min_minutes,
                prep_time_max_minutes,
                prep_time_source,
                menu_watermark_disabled
            FROM public.restaurants
            WHERE id = $1
            LIMIT 1
            `,
            [id]
        );

        if (rows.length === 0) {
            return NextResponse.json(
                { error: "Restaurant not found" },
                { status: 404 }
            );
        }

        const { menu_watermark_disabled, ...restaurant } = rows[0];
        const menuWatermarkHidden = menu_watermark_disabled === true && await hasIMenuPlusAccess(id).catch(error => {
            console.error("[PUBLIC_RESTAURANT] Unable to check Plus access:", error);
            return false;
        });
        return NextResponse.json({
            ...restaurant,
            menu_watermark_hidden: menuWatermarkHidden,
            phone: normalizePublicWhatsApp(
                restaurant.store_whatsapp || restaurant.phone
            ),
            logo_url: getPublicRestaurantLogoUrl(restaurant.logo_url),
        });
    } catch (error) {
        console.error("Error fetching restaurant:", error);
        return NextResponse.json(
            { error: "Internal server error" },
            { status: 500 }
        );
    }
}
