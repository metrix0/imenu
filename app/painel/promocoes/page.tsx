"use client";

import { PageSaveHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import {Restaurant} from "@/lib/types/types";
import Tabs from "@/components/ui/Tabs";
import Button from "@/components/ui/Button";
import Toast from "@/components/ui/Toast";
import ListLoader from "@/components/ui/ListLoader";

import CouponsList from "@/components/restaurant-owner/promocoes/CouponsList";
import CouponForm from "@/components/restaurant-owner/promocoes/CouponForm";
import {notFound} from "next/navigation";
import PromotionsPanel from "@/components/restaurant-owner/promocoes/PromotionsPanel";
import AutomaticPromotionsPanel from "@/components/restaurant-owner/promocoes/AutomaticPromotionsPanel";


export default function PromocoesPage() {

    const { restaurantId, setRestaurantId } = useCreationStore();

    const [restaurant, setRestaurant] = useState<any>({id: restaurantId || '', url_slug: ''});
    const [loading, setLoading] = useState(!restaurantId);
    const [tab, setTab] = useState("Promoções");
    const [showForm, setShowForm] = useState(false);
    const [editingCoupon, setEditingCoupon] = useState<any>(null);

    const [showToast, setShowToast] = useState(false);
    const [toastConfig, setToastConfig] = useState<{ message: string; type: "success" | "error" }>({
        message: "",
        type: "success",
    });

    useEffect(() => {
        const loadRestaurant = async () => {
            if (restaurantId) {
                setLoading(false);
                return;
            }

            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.user) return setLoading(false);

            const { data } = await supabase
                .from("restaurants")
                .select("id, url_slug")
                .eq("user_id", session.user.id)
                .single();


            if (data) {setRestaurantId(data.id);
            setRestaurant ({
                    id: data.id,
                    url_slug: data.url_slug
                })
            }
            setLoading(false);
        };

        loadRestaurant();
    }, [restaurantId, setRestaurantId]);

    useEffect(() => {
        const loadRestaurant = async () => {
            if (restaurant.url_slug !== '') {
                setLoading(false);
                return;
            }

            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.user) return setLoading(false);

            const { data } = await supabase
                .from("restaurants")
                .select("url_slug")
                .eq("user_id", session.user.id)
                .single();


            if(data){
                setRestaurant({
                    id: restaurantId || '',
                    url_slug: data.url_slug
                })
            }
            }
            setLoading(false);

        loadRestaurant();
    }, [restaurantId, setRestaurantId]);

    if (loading) {
        return (
            <div className="flex justify-center items-center h-64">
                <ListLoader lines={4} />
            </div>
        );
    }

    return (
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-24">
            <style>{`
                .panel-essencial [data-panel-path="/painel/promocoes"] .promotions-products input[type="checkbox"] {
                    border-color: #eef0f2 !important;
                    box-shadow: none !important;
                }
            `}</style>

<PageSaveHeader>
            <h1 className="text-3xl panel-type-3xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Promoções</h1>
            <p className="text-gray-500 panel-text-secondary mt-1 2xl:text-lg mb-6">Descontos em produtos, promoções automáticas e cupons.</p>
</PageSaveHeader>


            <Tabs
                tabs={["Promoções", "Produtos", "Cupons"]}
                active={tab}
                onChange={(t) => {
                    setTab(t);
                    setShowForm(false);
                    setEditingCoupon(null);
                }}
            />

            {tab === "Cupons" && !showForm && (
                <CouponsList
                    restaurantId={restaurantId!}
                    onCreate={() => setShowForm(true)}
                    onEdit={(coupon) => {
                        setEditingCoupon(coupon);
                        setShowForm(true);
                    }}
                    onToast={(message, type) => {
                        setToastConfig({ message, type });
                        setShowToast(true);
                    }}
                    restaurant={restaurant}
                />
            )}

            {tab === "Produtos" && (
                <div className="promotions-products">
                    <PromotionsPanel
                        restaurantId={restaurantId!}
                        onToast={(message, type) => {
                            setToastConfig({ message, type });
                            setShowToast(true);
                        }}
                    />
                </div>
            )}

            {tab === "Promoções" && restaurantId && (
                <AutomaticPromotionsPanel restaurantId={restaurantId} onToast={(message, type) => {
                    setToastConfig({ message, type });
                    setShowToast(true);
                }} />
            )}

            {tab === "Cupons" && showForm && (
                <CouponForm
                    restaurantId={restaurantId!}
                    initialData={editingCoupon}
                    onCancel={() => {
                        setShowForm(false);
                        setEditingCoupon(null);
                    }}
                    onSaved={() => {
                        setShowForm(false);
                        setEditingCoupon(null);
                        setToastConfig({ message: "Cupom salvo com sucesso!", type: "success" });
                        setShowToast(true);
                    }}
                    onError={(message: string) => {
                        setToastConfig({ message, type: "error" });
                        setShowToast(true);
                    }}
                    restaurant={restaurant}
                />
            )}

            {showToast && (
                <Toast
                    eventKey={toastConfig}
                    message={toastConfig.message}
                    type={toastConfig.type}
                    onClose={() => setShowToast(false)}
                />
            )}
        </div>
    );
}
