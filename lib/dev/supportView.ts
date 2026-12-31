import type { Connection } from "@/lib/dev/supportTypes";
import type { BadgeVariant } from "@/components/ui/Badge";

export function humanGreeting() {
    const names = ["a Ellen", "a Júlia", "o Rodrigo"];
    return `Olá! Sou ${names[Math.floor(Math.random() * names.length)]} do iMenu. Vou te atender por aqui. 🧡`;
}

const respect = "Pedimos também que mantenha uma comunicação respeitosa com nossa equipe.";
const policy = "O iMenu preza pelo respeito mútuo e não tolera comportamentos abusivos em seus canais de atendimento. Agradecemos sua compreensão. 🧡";
export const humanReplyShortcuts = [
    { label: "Respeito", text: `${respect} ${policy}` },
    { label: "Pedidos repetitivos", text: `${respect} Pedidos repetitivos não tornam nosso atendimento mais rápido e podem atrapalhar o andamento da investigação. ${policy}` },
];

export function formatPhone(value: string | null): string {
    const digits = String(value || "").replace(/\D/g, "");
    const local = digits.startsWith("55") ? digits.slice(2) : digits;

    if (local.length === 11) {
        return (
            "(" +
            local.slice(0, 2) +
            ") " +
            local.slice(2, 7) +
            "-" +
            local.slice(7)
        );
    }

    if (local.length === 10) {
        return (
            "(" +
            local.slice(0, 2) +
            ") " +
            local.slice(2, 6) +
            "-" +
            local.slice(6)
        );
    }

    return value || "—";
}

export function getWhatsappUrl(value: string | null): string | null {
    let digits = String(value || "").replace(/\D/g, "");
    if (!digits) return null;
    if (!digits.startsWith("55") && (digits.length === 10 || digits.length === 11)) {
        digits = "55" + digits;
    }
    return "https://wa.me/" + digits;
}

export function statusPresentation(connection: Connection | null): { label: string; variant: BadgeVariant } {
    if (!connection || connection.desired_state === "disconnected") {
        return {
            label: "Não conectado",
            variant: "neutral",
        };
    }

    if (connection.status === "UNKNOWN") return {label:"Não verificado",variant:"neutral"};
    if (connection.status === "STOPPED") return {label:"Desconectado",variant:"neutral"};

    if (connection.status === "WORKING") {
        return {
            label: "Conectado",
            variant: "success",
        };
    }

    if (connection.status === "SCAN_QR_CODE") {
        return {
            label: "Escaneie o QR",
            variant: "info",
        };
    }

    if (connection.status === "FAILED") {
        return {
            label: "Falhou",
            variant: "danger",
        };
    }

    return {
        label: "Conectando",
        variant: "warning",
    };
}
