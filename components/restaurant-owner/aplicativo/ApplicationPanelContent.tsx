"use client";

import { PageHeader } from "@/components/ui/SaveStatus";
import { PanelIcon } from "@/components/ui/PanelIcon";

import ApplicationSetup from "./ApplicationSetup";
import { Bell as LucideBell } from "lucide-react";

export default function ApplicationPanelContent() {
    return (
        <>
            <PageHeader>
<div className="mb-7">
                <h1 className="text-2xl font-bold text-gray-900">Aplicativo</h1>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                    Tenha o painel do iMenu sempre à mão com
                    <PanelIcon
                        icon={LucideBell}
                        className="mx-1.5 text-brand"
                        aria-hidden="true"
                    />
                    notificações ao vivo!
                </p>
            </div>
</PageHeader>

            <ApplicationSetup />
        </>
    );
}
