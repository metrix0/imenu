"use client";

import { useState } from "react";
import { Copy } from "lucide-react";
import AffiliatesSection from "@/components/dev/AffiliatesSection";
import DevPage from "@/components/dev/DevPage";
import Button from "@/components/ui/Button";

const FOLLOW_UP_MESSAGE = "Olá! Tudo bem? Júlia falando! 😊\n\nQueremos te ajudar a aproveitar melhor nossa parceria com o iMenu!\n\nVocê sabia que *cada restaurante que assina o iMenu Plus por um ano vai te render R$ 300 em comissões? 10x Restaurantes rendem R$ 3.000!*\n\nSeparamos 3 vídeos para facilitar suas indicações:\nhttps://drive.google.com/drive/folders/1qxFGZkBRTeBf-LtaktqiJyYdTWl_PxsJ?usp=sharing\n\nQue tal indicar o iMenu para 3 donos de restaurantes que você conhece? Você faz a indicação e nós te ajudamos com todo o processo de venda! 🧡";

export default function Page() {
    const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");

    async function copyFollowUp() {
        try {
            await navigator.clipboard.writeText(FOLLOW_UP_MESSAGE);
            setCopyStatus("copied");
        } catch {
            setCopyStatus("error");
        }
    }

    return <DevPage title="Affiliates" compactActions actions={
        <Button type="button" variant="secondary" leftIcon={<Copy size={14} />} onClick={() => void copyFollowUp()}>
            {copyStatus === "copied" ? "Copied!" : copyStatus === "error" ? "Copy failed — retry" : "Copy follow up message"}
        </Button>
    }><AffiliatesSection /></DevPage>;
}
