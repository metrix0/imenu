export const ADDON_PRODUCTS = {
  qr_code_mesa: { key: "qr_code_mesa", name: "iMenu QR Code Mesa", priceCents: 0, referencePrefix: "qr-table" },
  ia_plus: { key: "ia_plus", name: "iMenu Plus", priceCents: 4999, referencePrefix: "ia-plus" },
} as const;
export type AddonProduct = (typeof ADDON_PRODUCTS)[keyof typeof ADDON_PRODUCTS];
export const IA_PLUS = ADDON_PRODUCTS.ia_plus;
export const IA_PLUS_FEATURE_MESSAGE = "Essa é uma função do plano iMenu Plus";
import { Bot, Eraser, FileDown, FileBadge, FileSpreadsheet, Film, Headset, Megaphone, MessageCircle, Palette, ShoppingCart, Sparkles, TrendingUp, ListOrdered } from "lucide-react";

export const IA_PLUS_WHATSAPP_ORDERING = {
  id: "whatsapp_ai",
  title: "Robô WhatsApp com IA",
  description: "IA que finaliza pedidos pelo WhatsApp, responde sobre o cardápio e conversa com clientes.",
  icon: Bot,
} as const;

export const IA_PLUS_MENU_ORDERING = {
  id: "menu_ordering",
  title: "Otimização de cardápio automática com IA",
  description: "A IA ajusta a ordem das categorias e dos produtos com base nas vendas, horário e comportamento de vendas automaticamente.",
  icon: ListOrdered,
} as const;

export const IA_PLUS_BENEFITS = [
  { id: "marketing", title: "Automações de Marketing WhatsApp", milestoneLabel: "as automações de marketing", description: "Recupere carrinhos, reative clientes e incentive novos pedidos com mensagens automáticas no WhatsApp.", icon: Megaphone },
  { id: "nfce", title: "Notas Fiscais", milestoneLabel: "a emissão de notas fiscais", description: "Emita notas fiscais (NFC-e) automaticamente, sem limites.", icon: FileBadge },
  { id: "assistant", title: "Assistente IA: Melhore o Cardápio", milestoneLabel: "o Assistente IA", description: "Converse com a IA, gere imagens e melhore qualquer parte do seu cardápio. Aplique modificações com 1 clique.", icon: Sparkles },
  { id: "sales", title: "Vendas IA: Mais faturamento em 1 clique", milestoneLabel: "o Vendas IA", description: "IA que analisa suas vendas e compara com mais de 4.000 restaurantes, gerando modificações e aplicando com 1 clique.", icon: TrendingUp },
  { ...IA_PLUS_WHATSAPP_ORDERING, milestoneLabel: "o robô que finaliza pedidos no WhatsApp" },
  { id: "dark_menu", title: "Cardápio Tema Escuro e Customização de Cores", milestoneLabel: "a personalização do cardápio", description: "Personalize seu cardápio com tema escuro e cores de destaque da sua marca.", icon: Palette },
  { id: "conversas", title: "Inbox Omnichannel", milestoneLabel: "a central de conversas", description: "Centralize o atendimento pelo WhatsApp, troque mensagens e anexos, consulte o histórico e alterne entre robô e atendimento humano.", icon: MessageCircle },
] as const;
export const IA_PLUS_BONUSES = [
  { id: "exclusive_support", title: "Atendimento exclusivo", description: "Solicite integrações e novas funcionalidades com atendimento exclusivo e entrega em até 3 dias úteis.", icon: Headset },
  { id: "menu_media", title: "Múltiplas fotos e vídeo no cardápio", description: "Mostre cada produto com até três mídias no total, com múltiplas fotos e até um vídeo.", icon: Film },
  { id: "automatic_upsell", title: "Upsells automáticos", description: "Sugira automaticamente produtos que combinam com o pedido para aumentar o ticket médio.", icon: ShoppingCart },
  IA_PLUS_MENU_ORDERING,
  { id: "order_notifications", title: "Atualizações de pedidos pelo WhatsApp", description: "Notificações automáticas desde o aceite até a chegada/retirada, com mensagens personalizáveis.", icon: MessageCircle },
  { id: "menu_pdf", title: "Download Cardápio em PDF", description: "Baixe seu cardápio em PDF para imprimir ou compartilhar.", icon: FileDown },
  { id: "orders_export", title: "Planilha de pedidos", description: "Exporte seus pedidos para uma planilha customizável.", icon: FileSpreadsheet },
  { id: "menu_watermark", title: "Desativar marca d’água no cardápio", description: "Remova a assinatura do iMenu no rodapé do cardápio.", icon: Eraser },
] as const;
// Both expiry channels use the exact current product titles without overrides.
export function getIMenuPlusExpiryFeatures() {
  return { benefits: IA_PLUS_BENEFITS, bonuses: IA_PLUS_BONUSES };
}

export const IA_PLUS_PRICE_LABEL = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(IA_PLUS.priceCents / 100);

// The support bot reads this derived entry instead of maintaining a duplicate Plus list.
export function getIMenuPlusProductKnowledge(includePrice = false) {
  const benefits = IA_PLUS_BENEFITS.map(({ title, description }) => `${title}: ${description}`).join("; ");
  const bonuses = IA_PLUS_BONUSES.map(({ title, description }) => `${title}: ${description}`).join("; ");
  return {
    id: "product:imenu-plus",
    title: "iMenu Plus — benefícios e bônus atuais",
    content: `O iMenu Plus tem ${IA_PLUS_BENEFITS.length} recursos principais: ${benefits}. Inclui ${IA_PLUS_BONUSES.length} bônus: ${bonuses}. Scanear cardápio com IA, QR Code Mesa e Modo Vitrine também estão disponíveis gratuitamente; não são bônus exclusivos do Plus.${includePrice ? ` O iMenu Plus custa ${IA_PLUS_PRICE_LABEL} por mês.` : ""}`,
  };
}
