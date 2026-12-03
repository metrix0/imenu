// app/painel/configuracoes/atualizar-email/page.tsx
"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/database/supabaseClient";
import { useRouter } from "next/navigation";
import { PanelIcon } from "@/components/ui/PanelIcon";

// UI Components
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { Mail as LucideMail, ArrowLeft as LucideArrowLeft, CircleCheck as LucideCircleCheck } from "lucide-react";

// Tipos de Estado
type Stage = "INPUT_EMAIL" | "AWAITING_CONFIRMATION" | "SUCCESS";

export default function UpdateEmailPage() {
    const router = useRouter();

    const [stage, setStage] = useState<Stage>("INPUT_EMAIL");
    const [currentEmail, setCurrentEmail] = useState<string>("");
    const [newEmail, setNewEmail] = useState<string>("");

    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState<string>("");
    const [needsSignIn, setNeedsSignIn] = useState(false);

    // Carrega e-mail atual
    useEffect(() => {
        (async () => {
            const { data } = await supabase.auth.getUser();
            if (!data?.user) {
                router.push("/admin/login");
                return;
            }
            setCurrentEmail(data.user.email ?? "");
        })();
    }, [router]);

    // Handler de envio
    const handleRequestConfirmationLink = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        setMessage("");
        setNeedsSignIn(false);

        const cleaned = (newEmail || "").trim().toLowerCase();

        if (!cleaned) {
            setMessage("Por favor, digite o novo e-mail.");
            return;
        }
        if (cleaned === currentEmail) {
            setMessage("O novo e-mail deve ser diferente do atual.");
            return;
        }

        setLoading(true);

        try {
            const { data: { session } } = await supabase.auth.getSession();
            const response = await fetch("/api/auth/change-email", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${session?.access_token || ""}`,
                },
                body: JSON.stringify({ email: cleaned }),
            });
            const result = await response.json();
            if (!response.ok) {
                if (result.code === "reauthentication_needed" || response.status === 401) {
                    setNeedsSignIn(true);
                    setMessage("Entre novamente na sua conta para confirmar a troca de e-mail.");
                } else {
                    setMessage(result.error || "Não foi possível solicitar a troca de e-mail.");
                }
                return;
            }

            // Sucesso
            setNewEmail(cleaned);
            setStage("AWAITING_CONFIRMATION");

        } catch (err: any) {
            console.error("Erro inesperado:", err);
            setMessage("Ocorreu um erro inesperado. Tente novamente.");
        } finally {
            setLoading(false);
        }
    };

    // ------------------------------
    // RENDERIZAÇÃO
    // ------------------------------

    // 1. Tela de Input
    if (stage === "INPUT_EMAIL") {
        return (
            <div className="flex min-h-[calc(100dvh-4rem)] w-full items-center justify-center px-4 py-6 md:px-0 md:py-0">
                <Card className="w-full max-w-2xl">
                    <div className="mb-6">
                        <h1 className="text-2xl panel-type-2xl font-medium text-gray-900 panel-text-primary">Atualizar E-mail</h1>
                        <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary mt-2">
                            Seu e-mail atual é <span className="font-medium text-gray-900 panel-text-primary">{currentEmail}</span>
                        </p>
                    </div>

                    {message && (
                        <div className="mb-6 p-3 bg-red-50 border panel-control-border border-red-200 text-red-700 text-sm panel-type-sm rounded-md panel-control-radius">
                            {message}
                            {needsSignIn && <div className="mt-3"><Button type="button" variant="secondary" onClick={() => router.push("/restaurante/login?next=atualizando-email")}>Entrar novamente</Button></div>}
                        </div>
                    )}

                    <form onSubmit={handleRequestConfirmationLink} className="space-y-6">
                        <Input
                            label="Novo E-mail"
                            type="email"
                            placeholder="exemplo@loja.com"
                            value={newEmail}
                            onChange={(e) => setNewEmail(e.target.value)}
                            icon={<PanelIcon icon={LucideMail} />}
                        />

                        <div className="space-y-3">
                            <Button
                                variant="primary"
                                type="submit" // Garante submit no Enter
                                loading={loading}
                                className="w-full"
                            >
                                Enviar Link de Confirmação
                            </Button>

                            <Button
                                variant="secondary"
                                type="button"
                                className="w-full"
                                onClick={() => router.push("/painel/configuracoes")}
                            >
                                <PanelIcon icon={LucideArrowLeft} className="mr-2" /> Voltar
                            </Button>
                        </div>
                    </form>
                </Card>
            </div>
        );
    }

    // 2. Tela de Aguardando Confirmação
    if (stage === "AWAITING_CONFIRMATION") {
        return (
            <div className="flex min-h-[calc(100dvh-4rem)] w-full items-center justify-center px-4 py-6 md:px-0 md:py-0">
                <Card className="w-full max-w-2xl text-center py-10">
                    <div className="mb-6 flex justify-center">
                        <div className="h-16 w-16 bg-indigo-50 rounded-full flex items-center justify-center">
                            <PanelIcon icon={LucideMail} className="text-brand panel-accent text-3xl panel-type-3xl" />
                        </div>
                    </div>

                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary mb-3">Verifique seu E-mail</h2>

                    <p className="text-gray-600 panel-text-secondary mb-8 leading-relaxed">
                        Enviamos um link de confirmação para:<br />
                        <strong className="text-gray-900 panel-text-primary">{newEmail}</strong>
                        <br /><br />
                        Por favor, clique no link enviado para confirmar a alteração.
                    </p>

                    <Button
                        variant="secondary"
                        onClick={() => setStage("INPUT_EMAIL")}
                        className="w-full"
                    >
                        Corrigir e-mail ou tentar novamente
                    </Button>
                </Card>
            </div>
        );
    }

    // 3. Tela de Sucesso (Opcional, caso o redirecionamento falhe ou seja rápido)
    if (stage === "SUCCESS") {
        return (
            <div className="flex min-h-[calc(100dvh-4rem)] w-full items-center justify-center px-4 py-6 md:px-0 md:py-0">
                <Card className="w-full max-w-2xl text-center py-10">
                    <div className="mb-6 flex justify-center">
                        <PanelIcon icon={LucideCircleCheck} className="text-green-500 text-5xl" />
                    </div>
                    <h2 className="text-xl panel-type-xl font-bold panel-weight-medium text-gray-900 panel-text-primary mb-2">E-mail atualizado!</h2>
                    <p className="text-gray-500 panel-text-secondary">Redirecionando para configurações...</p>
                </Card>
            </div>
        );
    }

    return null;
}
