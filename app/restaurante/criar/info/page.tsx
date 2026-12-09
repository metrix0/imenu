// app/restaurante/criar/info/page.tsx
"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { supabase } from "@/lib/database/supabaseClient";
import posthog from "posthog-js";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/SaveStatus";

export default function InfoPage() {
    const router = useRouter();
    const { restaurantId, email } = useCreationStore();

    const [nome, setNome] = useState("");
    const [telefone, setTelefone] = useState("");
    const [password, setPassword] = useState("");
    const [message, setMessage] = useState("");
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        posthog.capture("info_page_access", {
            page: "/restaurante/criar/info",
            timestamp: new Date().toISOString(),
        });
    }, []);

    const handleCreateAccount = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        
        if (!email || !restaurantId) {
            setMessage("Erro: Sessão de criação expirada. Volte ao início.");
            return;
        }

        setLoading(true);
        setMessage("");

        try {
            const { error: authError } = await supabase.auth.signUp({
                email: email,
                password: password,
                
                options: {
                    data: {
                        phone: telefone,
                        full_name: nome 
                          
                    }
                }
            });

            if (authError) {
                // Deal with errors (e.g.: "User already registered")
                throw new Error(authError.message);
            }

            // 3. OTP
            router.push(`/restaurante/criar/info/otp`);

        } catch (error) {
            setMessage((error as Error).message);
            setLoading(false);
        }
    };

    return (
        <main className="min-h-screen flex items-center justify-center p-6 bg-gray-50 panel-bg-canvas">
            <Card className="w-full max-w-md space-y-6">
                <PageHeader title="Tudo pronto!" description={<>Falta só criar sua conta de acesso. Seu e-mail é <strong className="text-gray-900 panel-text-primary">{email || "..."}</strong>.</>} />
                <form onSubmit={handleCreateAccount} className="space-y-5">
                    <div>
                        <Input label="Seu Nome"
                            id="nome" type="text" value={nome}
                            onChange={(e) => setNome(e.target.value)}
                            required
                            placeholder="João Vitor"
                        />
                    </div>
                    <div>
                        <Input label="Telefone (WhatsApp)"
                            id="telefone" type="tel" value={telefone}
                            onChange={(e) => setTelefone(e.target.value)}
                            required
                            placeholder="(19) 99999-8888"
                        />
                    </div>
                    <div>
                        <Input label="Crie uma Senha"
                            id="password" type="password" value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required minLength={6}
                            placeholder="••••••••"
                        />
                    </div>
                    <Button type="submit" disabled={loading || !email} loading={loading} className="w-full">
                        CRIAR CONTA
                    </Button>
                    {message && (
                        <p className="text-center text-sm panel-type-sm text-red-600">{message}</p>
                    )}
                </form>
            </Card>
        </main>
    );
}