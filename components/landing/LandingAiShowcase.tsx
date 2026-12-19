"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Check, MousePointer2, Pause, Play, Plus, Sparkles } from "lucide-react";
import { PanelIcon, WhatsApp } from "@/components/ui/PanelIcon";
import { LANDING_AI_FEATURES } from "./LandingAiFeatures";
import styles from "./LandingRevamp.module.css";

const stories = {
    scan: ["Scan", "Crie seu cardápio em segundos", "Envie uma foto, um PDF ou um link. A IA organiza os produtos, preços e categorias para você revisar e publicar."],
    assistant: ["Assistente", "Atualize seu cardápio por mensagem", "Peça ao Assistente IA para criar fotos, melhorar descrições ou alterar preços. Revise e aplique as mudanças em 1 clique."],
    sales: ["Vendas", "Aumente seu faturamento em 1 clique", "A IA compara suas vendas com as de mais de 4 mil restaurantes e sugere melhorias no seu cardápio."],
    whatsapp_ai: ["WhatsApp", "Automatize os pedidos pelo WhatsApp", "O robô tira dúvidas sobre o cardápio, combina os detalhes da entrega e finaliza o pedido pelo WhatsApp."],
};

function Pizza() {
    return <Image src="/images/menu-examples/pizza-de-exemplo.webp" width={128} height={128} alt="" className="size-16 rounded-lg object-cover" />;
}

function ApplyPreview({ result }: { result: string }) {
    return <div className={styles.apply}>
        <span>Aplicar</span>
        <span><PanelIcon icon={Check} iconSize={17} />{result}</span>
        <PanelIcon icon={MousePointer2} className={styles.cursor} iconSize={23} />
    </div>;
}

function Scene({ id }: { id: string }) {
    const drink = <Image src="/images/menu-examples/coca-cola-350ml.webp" width={96} height={96} alt="" className="size-14 rounded-lg object-contain" />;
    switch (id) {
        case "scan":
            return <>
                <div className={styles.paper}>
                    <strong>La Grucia</strong>
                    <span>Margherita ····· 49,90</span>
                    <span>Calabresa ······ 52,90</span>
                    <span>Refrigerante ··· 6,00</span>
                </div>
                <div className={styles.product}>
                    <strong className="flex items-center gap-2 text-green"><PanelIcon icon={Check} /> Cardápio importado</strong>
                    <div className={styles.line}><Pizza /><div><b>Calabresa</b><br />R$ 52,90</div></div>
                    <div className={styles.line}>{drink}<div><b>Refrigerante</b><br />R$ 6,00</div></div>
                </div>
            </>;
        case "assistant":
            return <>
                <div className={styles.prompt}>Melhore a descrição da Calabresa</div>
                <div className={styles.product}>
                    <div className="flex items-center gap-3">
                        <Pizza />
                        <div><b>Pizza de Calabresa</b><br />R$ 52,90</div>
                    </div>
                    <div className={styles.rewrite}>
                        <p>Calabresa com cebola.</p>
                        <p>{"Massa crocante, molho de tomate, calabresa dourada e rodelas finas de cebola.".split(" ").map((word, i) =>
                            <span key={i} style={{ animationDelay: (1.2 + i * .105) + "s" }}>{word} </span>)}</p>
                    </div>
                    <ApplyPreview result="Descrição atualizada" />
                </div>
            </>;
        case "sales":
            return <div className={styles.product}>
                <strong className="flex items-center gap-2 text-brand"><PanelIcon icon={Sparkles} /> Sugestão do Vendas IA</strong>
                <div className={styles.bundle}>
                    <div className={styles.pair}>
                        <Pizza />
                        <PanelIcon icon={Plus} iconSize={19} className="text-brand" />
                        {drink}
                    </div>
                    <div className={styles.offer}>
                        <span>Pizza de Calabresa <b>R$ 52,90</b></span>
                        <span>Combo com refri <b>R$ 57,90</b></span>
                    </div>
                    <strong className={styles.gain}>+ R$ 5,00 por combo vendido</strong>
                </div>
                <ApplyPreview result="Combo no cardápio" />
            </div>;
        case "whatsapp_ai":
            return <div className={styles.chat}>
                <p>Tem pizza de calabresa?</p>
                <p>Tem sim! A grande sai por R$ 52,90. Quer pedir?</p>
                <p>Quero uma pra retirar, por favor!</p>
                <p><PanelIcon icon={WhatsApp} className="mr-1 inline text-[#008069]" /> Pedido confirmado!</p>
            </div>;
    }
}

export default function LandingAiShowcase() {
    const ref = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState(0);
    const [visible, setVisible] = useState(false);
    const [paused, setPaused] = useState(false);
    const feature = LANDING_AI_FEATURES[active];

    useEffect(() => {
        const node = ref.current;
        if (!node) return;
        if (!("IntersectionObserver" in window)) {
            setVisible(true);
            return;
        }
        const observer = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= .35), { threshold: .35 });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    return <div ref={ref} data-enter="" className={styles.tour} data-running={visible && !paused}>
        <div role="group" aria-label="Recursos com inteligência artificial" className={styles.choices}>
            {LANDING_AI_FEATURES.map(({ id, title, icon }, index) => (
                <button key={id} type="button" aria-pressed={index === active} aria-controls="ia-example"
                    onClick={() => setActive(index)}>
                    <PanelIcon icon={icon} iconSize={21} aria-hidden="true" />
                    <span className="hidden md:inline">{title.split(":")[0]}</span>
                    <span className="md:hidden">{stories[id][0]}</span>
                    {index === active && <span aria-hidden="true" className={styles.progress}
                        onAnimationEnd={() => setActive(current => (current + 1) % LANDING_AI_FEATURES.length)} />}
                </button>
            ))}
        </div>
        <div id="ia-example" className={styles.example}>
            {LANDING_AI_FEATURES.map(({ id }, index) => {
                const [, headline, description] = stories[id];
                return <div key={id} className={styles.story} hidden={index !== active}>
                    <h3>{headline}</h3>
                    <p>{description}</p>
                </div>;
            })}
            <div className={styles.scene} aria-hidden="true" key={"scene-" + active}>
                <Scene id={feature.id} />
            </div>
            <button type="button" className={styles.pause} onClick={() => setPaused(!paused)}
                aria-label={paused ? "Continuar apresentação" : "Pausar apresentação"}>
                <PanelIcon icon={paused ? Play : Pause} iconSize={16} />
            </button>
        </div>
    </div>;
}
