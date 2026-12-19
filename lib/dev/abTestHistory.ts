import type { LandingExperimentResult } from "@/lib/analytics/landingExperiment";

type ArchivedVariant = LandingExperimentResult & { label: string; details: string[] };

export type ArchivedAbTest = {
    id: string;
    title: string;
    snapshotAt: string;
    windowDays: number;
    winner: "A" | "B";
    probabilityWinner: { partial: number; mature: number };
    decisionNote: string;
    rows: ArchivedVariant[];
};

// Production results when the test was evaluated and B was selected.
export const AB_TEST_HISTORY: ArchivedAbTest[] = [
    {
        id: "landing-ai-features-v3",
        title: "Landing page — Título, botões e recursos de IA",
        snapshotAt: "2026-12-19T18:26:58.814Z",
        windowDays: 7,
        winner: "B",
        probabilityWinner: { partial: 0.807, mature: 0.866 },
        decisionNote: "Encerrado antecipadamente, antes de atingir 95% de probabilidade.",
        rows: [
            {
                variant: "A", label: "Controle",
                details: ["O novo Cardápio Digital · 100% Gratuito", "Registrar Grátis"],
                visitors: 383, registrations: 55, matureVisitors: 176, matureRegistrations: 22,
            },
            {
                variant: "B", label: "Alternativa",
                details: ["Cardápio Digital Grátis · com Inteligência Artificial", "Criar Cardápio Grátis", "Seção de recursos de IA"],
                visitors: 428, registrations: 71, matureVisitors: 186, matureRegistrations: 31,
            },
        ],
    },
];
