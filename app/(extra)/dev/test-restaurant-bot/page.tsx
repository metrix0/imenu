"use client";

import { useState } from "react";
import { Bot } from "lucide-react";
import DevPage from "@/components/dev/DevPage";
import PublicWhatsAppDemo from "@/components/landing/PublicWhatsAppDemo";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";

export default function TestRestaurantBotPage() {
    const [testOpen, setTestOpen] = useState(false);

    return (
        <DevPage title="Test Restaurant Bot">
            <div>
                <Button leftIcon={<Bot size={16} />} onClick={() => setTestOpen(true)}>
                    Testar robô WhatsApp
                </Button>
            </div>
            <Modal open={testOpen} onClose={() => setTestOpen(false)} height={680} fixedHeight showCloseButton className="!max-w-lg" bodyClassName="flex min-h-0 flex-1 flex-col">
                <div className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-5">
                    <h2 className="pr-12 text-xl font-semibold">Testar robô WhatsApp</h2>
                    {testOpen && <PublicWhatsAppDemo />}
                </div>
            </Modal>
        </DevPage>
    );
}
