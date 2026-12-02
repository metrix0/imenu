"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";

import ApplicationPanelContent from "@/components/restaurant-owner/aplicativo/ApplicationPanelContent";
import Card from "@/components/ui/Card";
import { PageLoader } from "@/components/ui/Loader";
import { Smartphone as LucideSmartphone } from "lucide-react";

const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

export default function AplicativoPage() {
    const [isMobileViewport, setIsMobileViewport] = useState<boolean | null>(
        null
    );

    useEffect(() => {
        const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
        const updateViewport = () => setIsMobileViewport(mediaQuery.matches);

        updateViewport();
        mediaQuery.addEventListener("change", updateViewport);

        return () => {
            mediaQuery.removeEventListener("change", updateViewport);
        };
    }, []);

    if (isMobileViewport === null) {
        return (
            <PageLoader />
        );
    }

    if (!isMobileViewport) {
        return (
            <div className="p-6 md:p-0">
                <PageHeader className="mb-6" title="Aplicativo" description="Acesse o painel e receba notificações pelo celular." />
                <Card className="mx-auto max-w-xl text-center">
                    <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand/10 text-brand panel-accent">
                        <PanelIcon
                            icon={LucideSmartphone}
                            className="text-3xl panel-type-3xl"
                        />
                    </div>
                    <h2 className="mt-5 text-xl panel-type-xl font-medium text-gray-900 panel-text-primary">
                        Disponível apenas no celular
                    </h2>
                    <p className="mx-auto mt-3 max-w-md text-sm panel-type-sm leading-6 text-gray-600 panel-text-secondary 2xl:text-base">
                        Abra o painel do iMenu pelo celular para adicionar o
                        aplicativo à tela inicial e ativar as notificações de
                        novos pedidos.
                    </p>
                </Card>
            </div>
        );
    }

    return (
        <div className="p-4 pb-24 sm:p-6">
            <ApplicationPanelContent />
        </div>
    );
}
