import type { Metadata } from "next";

export const BLOG_SITE_URL = "https://www.imenuapp.com.br";

export type BlogArticleDefinition = {
    slug: string;
    title: string;
    shortTitle: string;
    metaTitle: string;
    metaDescription: string;
    excerpt: string;
    category: "Vendas" | "Cardápio" | "Delivery" | "Gestão";
    readingTime: string;
    publishedAt: string;
    updatedAt: string;
};

export const BLOG_ARTICLES: BlogArticleDefinition[] = [
    {
        slug: "pedidos-restaurantes-natal-2026",
        title: "Véspera ou dia de Natal: como mudaram os pedidos em restaurantes em 2026?",
        shortTitle: "Pedidos em restaurantes no Natal de 2026",
        metaTitle: "Pedidos em Restaurantes no Natal de 2026 | Pesquisa iMenu",
        metaDescription: "Pesquisa iMenu com 4.822 pedidos concluídos em 123 restaurantes: quedas de 55,1% na véspera e 71,6% no Natal de 2026, frente aos dias de referência.",
        excerpt: "Na amostra de 123 restaurantes, o total de pedidos da véspera e do dia de Natal caiu 64,4% frente às quintas e sextas anteriores. Veja os dados de volume, horários e ticket.",
        category: "Vendas",
        readingTime: "5 min de leitura",
        publishedAt: "2026-12-27",
        updatedAt: "2026-12-27",
    },
    {
        slug: "como-organizar-cardapio-digital-com-ia",
        title: "Como organizar o cardápio digital com IA",
        shortTitle: "Organização de cardápio com IA",
        metaTitle: "Como Organizar o Cardápio Digital com IA | iMenu",
        metaDescription: "Aprenda a ativar a otimização automática do cardápio digital, fixar categorias e entender os resultados ou voltar à ordem manual no iMenu.",
        excerpt: "Veja como a inteligência artificial ajusta a ordem de categorias e produtos, como manter categorias fixas e como acompanhar o desempenho do cardápio.",
        category: "Cardápio",
        readingTime: "4 min de leitura",
        publishedAt: "2026-12-27",
        updatedAt: "2026-12-27",
    },
    {
        slug: "monitor-de-cozinha-kds",
        title: "Como usar o iMenu como monitor de cozinha (KDS)",
        shortTitle: "Monitor de cozinha no iMenu",
        metaTitle: "Monitor de Cozinha (KDS) Grátis para Restaurantes | iMenu",
        metaDescription: "Veja como usar Pedidos Ativos no monitor da cozinha para acompanhar o preparo, conferir adicionais e organizar a saída dos pedidos no iMenu.",
        excerpt: "Monte uma tela de pedidos na cozinha e combine com a equipe quem confere cada item e quem atualiza o status na hora da saída.",
        category: "Gestão",
        readingTime: "2 min de leitura",
        publishedAt: "2026-12-22",
        updatedAt: "2026-12-22",
    },
    {
        slug: "pedidos-restaurantes-fim-de-semana-antes-natal-2026",
        title: "O movimento aumentou no fim de semana antes do Natal de 2026?",
        shortTitle: "Pedidos no fim de semana antes do Natal",
        metaTitle: "Pedidos em restaurantes antes do Natal de 2026 | Pesquisa iMenu",
        metaDescription: "Em 110 restaurantes, a sexta antes do Natal teve 12,8% mais pedidos, mas o sábado caiu 12,6%. Veja a comparação de três fins de semana de dezembro.",
        excerpt: "A sexta-feira ganhou movimento e o sábado perdeu. Veja o que 7.227 pedidos em 110 restaurantes revelam sobre os três fins de semana antes do Natal.",
        category: "Vendas",
        readingTime: "3 min de leitura",
        publishedAt: "2026-12-22",
        updatedAt: "2026-12-22",
    },
    {
        slug: "centralizar-atendimento-whatsapp-restaurante",
        title: "Como centralizar o atendimento pelo WhatsApp do seu restaurante",
        shortTitle: "Centralizar atendimento pelo WhatsApp",
        metaTitle: "Como Centralizar o Atendimento pelo WhatsApp do Restaurante | iMenu",
        metaDescription: "Organize conversas, histórico e pedidos em uma caixa de entrada de WhatsApp para restaurantes. Veja como alternar entre robô e atendimento humano no iMenu.",
        excerpt: "Organize o atendimento em uma inbox, consulte o histórico do cliente e assuma conversas do robô sem perder o contexto do pedido.",
        category: "Gestão",
        readingTime: "5 min de leitura",
        publishedAt: "2026-12-15",
        updatedAt: "2026-12-18",
    },
    {
        slug: "ticket-medio-delivery-vs-retirada",
        title: "Delivery ou retirada: qual tem o maior ticket médio?",
        shortTitle: "Ticket médio de delivery e retirada",
        metaTitle: "Ticket Médio de Delivery vs. Retirada | Pesquisa iMenu",
        metaDescription: "Compare subtotal, taxa de entrega e ticket médio em 5.202 pedidos de delivery e retirada registrados em novembro de 2026 no iMenu.",
        excerpt: "Em 37 restaurantes com os dois canais, o total médio foi maior na entrega e o subtotal médio dos pedidos ficou próximo ao da retirada.",
        category: "Gestão",
        readingTime: "4 min de leitura",
        publishedAt: "2026-12-13",
        updatedAt: "2026-12-13",
    },
    {
        slug: "imprimir-pedidos-duas-lojas-mesmo-computador",
        title: "Como imprimir pedidos de duas lojas no mesmo computador",
        shortTitle: "Imprimir pedidos de duas lojas",
        metaTitle: "Como Imprimir Pedidos de Duas Lojas no Mesmo Computador | iMenu",
        metaDescription: "Configure o iMenu Impressora no Windows para imprimir comandas de duas lojas no mesmo computador. Use uma só impressora ou escolha uma para cada loja.",
        excerpt: "Veja como adicionar duas lojas no iMenu Impressora, configurar uma impressora por conta e conferir as comandas antes do primeiro turno.",
        category: "Delivery",
        readingTime: "4 min de leitura",
        publishedAt: "2026-12-10",
        updatedAt: "2026-12-10",
    },
    {
        slug: "como-personalizar-cores-cardapio-digital",
        title: "Como personalizar as cores do cardápio digital do seu restaurante",
        shortTitle: "Cores do cardápio digital",
        metaTitle: "Como Personalizar as Cores do Cardápio Digital | iMenu",
        metaDescription: "Veja como escolher as cores do cardápio digital, conferir o contraste no celular e configurar tema claro ou escuro e cor de destaque no iMenu.",
        excerpt: "Aprenda a escolher uma cor de destaque que combine com a marca e confira a leitura do cardápio digital antes de divulgar o link.",
        category: "Cardápio",
        readingTime: "4 min de leitura",
        publishedAt: "2026-12-09",
        updatedAt: "2026-12-09",
    },
    {
        slug: "exportar-pedidos-restaurante-excel",
        title: "Como exportar pedidos do restaurante para o Excel",
        shortTitle: "Exportar pedidos para o Excel",
        metaTitle: "Como Exportar Pedidos do Restaurante para o Excel | iMenu",
        metaDescription: "Aprenda a exportar pedidos do restaurante em Excel (.xlsx), filtrar por período e situação e conferir vendas por meio de pagamento.",
        excerpt: "Baixe a planilha de pedidos do iMenu, escolha os dados da exportação e organize a conferência das vendas no Excel.",
        category: "Gestão",
        readingTime: "4 min de leitura",
        publishedAt: "2026-12-09",
        updatedAt: "2026-12-09",
    },
    {
        slug: "ticket-medio-restaurantes-2026",
        title: "Qual é o ticket médio dos restaurantes em 2026? Dados de 15 mil pedidos",
        shortTitle: "Ticket médio dos restaurantes em 2026",
        metaTitle: "Ticket Médio dos Restaurantes em 2026: Pesquisa iMenu",
        metaDescription: "Pesquisa iMenu com 15.432 pedidos de 460 restaurantes: ticket médio de R$ 41,80, mediana de R$ 31,16 e como comparar os seus resultados.",
        excerpt: "Dados reais de novembro de 2026 mostram quanto vale um pedido na amostra iMenu e como usar a média e a mediana para tomar decisões de preço.",
        category: "Vendas",
        readingTime: "5 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-06",
    },
    {
        slug: "melhores-dias-horarios-vendas-restaurantes",
        title: "Quais são os melhores dias e horários de vendas dos restaurantes? Pesquisa iMenu",
        shortTitle: "Melhores dias e horários de vendas",
        metaTitle: "Melhores Dias e Horários de Vendas em Restaurantes | iMenu",
        metaDescription: "Análise de 15.432 pedidos em novembro de 2026: sábado liderou em pedidos por dia e 44,8% foram registrados entre 19h e 22h.",
        excerpt: "Veja o volume médio diário e os horários de pico dos pedidos registrados por 460 restaurantes no iMenu, com orientações para planejar equipe e estoque.",
        category: "Gestão",
        readingTime: "6 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-06",
    },
    {
        slug: "estudo-de-caso-sushi-265-pedidos",
        title: "KOMO Sushi: 265 pedidos em 28 dias com iMenu Plus",
        shortTitle: "KOMO Sushi: 265 pedidos em 28 dias",
        metaTitle: "KOMO Sushi: 265 pedidos em 28 dias | iMenu",
        metaDescription: "Dados reais do KOMO Sushi, restaurante japonês que registrou 265 pedidos concluídos em 28 dias usando o iMenu Plus.",
        excerpt: "O KOMO Sushi registrou 265 pedidos concluídos e cerca de R$ 22 mil em vendas em suas primeiras quatro semanas de pedidos no iMenu.",
        category: "Vendas",
        readingTime: "3 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-06",
    },
    {
        slug: "estudo-de-caso-sushi-127-pedidos",
        title: "MIZU Sushi Bar & Gastronomia Japonesa: 127 pedidos em 28 dias com iMenu Plus",
        shortTitle: "MIZU Sushi Bar: mais de R$ 11,5 mil em 28 dias",
        metaTitle: "MIZU Sushi Bar: mais de R$ 11,5 mil em 28 dias | iMenu",
        metaDescription: "Estudo de caso do MIZU Sushi Bar & Gastronomia Japonesa com iMenu Plus: 127 pedidos concluídos nas primeiras quatro semanas de operação na plataforma.",
        excerpt: "Veja como interpretar os 127 pedidos e mais de R$ 11,5 mil registrados pelo MIZU Sushi Bar & Gastronomia Japonesa com iMenu Plus em quatro semanas.",
        category: "Vendas",
        readingTime: "3 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-06",
    },
    {
        slug: "estudo-de-caso-pizzaria-645-pedidos",
        title: "Ideal Pizzaria: 645 pedidos em 28 dias com iMenu",
        shortTitle: "Ideal Pizzaria: 645 pedidos em 28 dias",
        metaTitle: "Ideal Pizzaria: 645 pedidos em 28 dias | iMenu",
        metaDescription: "Caso real da Ideal Pizzaria, que registrou 645 pedidos concluídos e mais de R$ 34 mil em suas primeiras quatro semanas no iMenu.",
        excerpt: "A Ideal Pizzaria registrou 645 pedidos concluídos e mais de R$ 34 mil em vendas nas primeiras quatro semanas de pedidos no iMenu.",
        category: "Vendas",
        readingTime: "3 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-06",
    },
    {
        slug: "como-imprimir-pedidos-delivery-pelo-celular",
        title: "Como imprimir pedidos de delivery pelo celular sem computador",
        shortTitle: "Imprimir pedidos pelo celular",
        metaTitle: "Como Imprimir Pedidos de Delivery pelo Celular | iMenu",
        metaDescription: "Aprenda a imprimir comandas de delivery pelo celular em impressoras térmicas, baixar pedidos em PDF e entender a diferença para a impressão automática.",
        excerpt: "Veja como imprimir comandas de pedidos pelo celular sem computador, escolher um aplicativo compatível e organizar a impressão manual na cozinha.",
        category: "Delivery",
        readingTime: "5 min de leitura",
        publishedAt: "2026-11-26",
        updatedAt: "2026-11-26",
    },
    {
        slug: "nfce-para-restaurantes",
        title: "NFC-e para restaurantes: como emitir nota fiscal no salão e no delivery",
        shortTitle: "NFC-e para restaurantes",
        metaTitle: "NFC-e para Restaurantes: Como Emitir Nota Fiscal | iMenu",
        metaDescription: "Entenda como emitir NFC-e no restaurante, quais dados preparar, quando o delivery exige identificação e como organizar XML e DANFE em PDF.",
        excerpt: "Guia de emissão de nota fiscal para restaurantes, com checklist de configuração, diferenças entre salão e delivery e organização dos documentos.",
        category: "Gestão",
        readingTime: "6 min de leitura",
        publishedAt: "2026-11-25",
        updatedAt: "2026-11-25",
    },
    {
        slug: "nfce-para-restaurantes-sao-paulo",
        title: "NFC-e para restaurantes em São Paulo: como emitir e organizar suas notas",
        shortTitle: "NFC-e para restaurantes em SP",
        metaTitle: "NFC-e para Restaurantes em SP: Como Emitir | iMenu",
        metaDescription: "Veja como configurar a NFC-e no restaurante em São Paulo: certificado digital A1, emissão automática, DANFE em PDF, XML e histórico de notas no iMenu.",
        excerpt: "Saiba como preparar os dados fiscais do seu restaurante, habilitar a emissão de NFC-e e localizar PDF, XML e arquivos por período no iMenu.",
        category: "Gestão",
        readingTime: "8 min de leitura",
        publishedAt: "2026-11-24",
        updatedAt: "2026-11-24",
    },
    {
        slug: "cardapio-digital-com-fotos-e-videos",
        title: "Cardápio digital com fotos e vídeos: como mostrar melhor seus pratos",
        shortTitle: "Cardápio digital com fotos e vídeos",
        metaTitle: "Cardápio Digital com Fotos e Vídeos | iMenu",
        metaDescription: "Aprenda a adicionar várias fotos e um vídeo por item no cardápio digital do iMenu. Veja como escolher a capa e gravar um vídeo para o seu prato.",
        excerpt: "Monte a galeria de um prato com uma boa foto de capa, imagens de outros ângulos e um vídeo curto. Veja o passo a passo no iMenu.",
        category: "Cardápio",
        readingTime: "4 min de leitura",
        publishedAt: "2026-11-20",
        updatedAt: "2026-11-20",
    },
    {
        slug: "programa-de-afiliados-imenu",
        title: "Programa de Afiliados iMenu: ganhe 50% de comissão recorrente",
        shortTitle: "Programa de Afiliados iMenu",
        metaTitle: "Programa de Afiliados iMenu | 50% de Comissão Recorrente",
        metaDescription: "Ganhe 50% de comissão recorrente como afiliado iMenu: cerca de R$ 300 por restaurante assinante ao ano e R$ 3.000 com 10 restaurantes.",
        excerpt: "Indique o iMenu a restaurantes e receba 50% de cada pagamento confirmado do iMenu Plus, incluindo renovações. Com 10 restaurantes assinantes por um ano, você pode ganhar cerca de R$ 3.000.",
        category: "Vendas",
        readingTime: "2 min de leitura",
        publishedAt: "2026-11-15",
        updatedAt: "2026-12-02",
    },
    {
        slug: "integracao-ifood-imenu",
        title: "Integração iFood com iMenu: como receber e imprimir pedidos em um só painel",
        shortTitle: "Integração iFood no iMenu",
        metaTitle: "Integração iFood com iMenu: Pedidos e Impressão | iMenu",
        metaDescription:
            "Saiba como funciona a integração iFood com iMenu: homologação, configuração, pedidos recebidos, impressão automática e atualização de status.",
        excerpt:
            "Veja como integrar pedidos do iFood ao painel do iMenu, imprimir comandas e acompanhar o preparo com segurança e as permissões certas.",
        category: "Delivery",
        readingTime: "8 min de leitura",
        publishedAt: "2026-11-08",
        updatedAt: "2026-11-08",
    },
    {
        slug: "automacao-marketing-whatsapp-restaurantes",
        title: "Automação de marketing pelo WhatsApp para restaurantes: guia completo",
        shortTitle: "Marketing automático pelo WhatsApp",
        metaTitle: "Automação de Marketing WhatsApp para Restaurantes | iMenu",
        metaDescription:
            "Aprenda a automatizar o WhatsApp do restaurante: recupere carrinhos, reative clientes, use hábitos de compra e lembretes de fidelidade.",
        excerpt:
            "Guia da aba Marketing do iMenu: como configurar as quatro automações, mensagens, cupons, descadastro e histórico de envios.",
        category: "Vendas",
        readingTime: "14 min de leitura",
        publishedAt: "2026-10-28",
        updatedAt: "2026-12-18",
    },
    {
        slug: "imenu-plus",
        title: "iMenu Plus: como vender mais com IA e automações de WhatsApp para restaurantes",
        shortTitle: "iMenu Plus: IA e automações",
        metaTitle: "iMenu Plus: IA e Automações de WhatsApp | iMenu",
        metaDescription:
            "Conheça o iMenu Plus: marketing automático no WhatsApp, recuperação de carrinho, Assistente IA, Vendas IA, bônus, diferenças do grátis e preço.",
        excerpt:
            "Veja como combinar automações de WhatsApp, Assistente IA e análise de vendas para trabalhar oportunidades, sem perder os recursos gratuitos do iMenu.",
        category: "Vendas",
        readingTime: "16 min de leitura",
        publishedAt: "2026-10-27",
        updatedAt: "2026-12-18",
    },
    {
        slug: "crm-para-restaurantes",
        title: "CRM para restaurantes: como organizar clientes e aumentar a recompra",
        shortTitle: "CRM para restaurantes",
        metaTitle: "CRM para Restaurantes: Clientes e Recompra | iMenu",
        metaDescription:
            "Entenda o CRM para restaurantes: histórico de pedidos, segmentação, favoritos e recompra. Conheça o CRM grátis do iMenu e as automações opcionais.",
        excerpt:
            "Conheça seus clientes pelo histórico de compras, identifique oportunidades de recompra e veja o que é grátis no CRM do iMenu.",
        category: "Gestão",
        readingTime: "11 min de leitura",
        publishedAt: "2026-10-27",
        updatedAt: "2026-10-27",
    },
    {
        slug: "como-fazer-fechamento-de-caixa-restaurante",
        title: "Como fazer fechamento de caixa no restaurante: passo a passo e conferência",
        shortTitle: "Fechamento de caixa no restaurante",
        metaTitle: "Como Fazer Fechamento de Caixa no Restaurante | iMenu",
        metaDescription:
            "Aprenda a fechar o caixa do restaurante, separar vendas por Pix, cartão e dinheiro e consultar o resumo diário no Histórico do iMenu.",
        excerpt:
            "Um passo a passo prático para conferir pagamentos e identificar diferenças no fim do dia, com o Fechamento de Caixa do iMenu.",
        category: "Gestão",
        readingTime: "7 min de leitura",
        publishedAt: "2026-10-23",
        updatedAt: "2026-10-23",
    },
    {
        slug: "sistema-de-encomendas-online",
        title: "Sistema de encomendas online: como receber pedidos agendados e organizar sua produção",
        shortTitle: "Sistema de encomendas online",
        metaTitle: "Sistema de Encomendas Online Grátis | iMenu",
        metaDescription:
            "Receba encomendas online de bolos, doces, salgados e delivery com dia, horário e antecedência mínima. Veja como ativar o Modo Encomendas grátis no iMenu.",
        excerpt:
            "Chega de negociar toda encomenda pelo WhatsApp: organize seu cardápio, defina dias e horários disponíveis e receba pedidos agendados com antecedência.",
        category: "Gestão",
        readingTime: "12 min de leitura",
        publishedAt: "2026-10-17",
        updatedAt: "2026-10-17",
    },
    {
        slug: "dominio-proprio-cardapio-digital",
        title: "Como usar domínio próprio no cardápio digital do iMenu: passo a passo",
        shortTitle: "Domínio próprio no cardápio digital",
        metaTitle: "Domínio Próprio no Cardápio Digital: Como Usar | iMenu",
        metaDescription:
            "Aprenda a colocar seu domínio próprio no cardápio digital do iMenu. Veja o passo a passo, a configuração DNS, exemplos e dicas para seu delivery.",
        excerpt:
            "Seu delivery pode usar um endereço com a marca do restaurante. Saiba como conectar domínio ou subdomínio, configurar o DNS e testar o cardápio.",
        category: "Cardápio",
        readingTime: "11 min de leitura",
        publishedAt: "2026-10-17",
        updatedAt: "2026-10-17",
    },
    {
        slug: "cardapio-vitrine",
        title: "Cardápio Vitrine: mostre seus produtos sem receber pedidos online",
        shortTitle: "Cardápio Vitrine: consulta sem pedidos",
        metaTitle: "Cardápio Vitrine: Menu Digital sem Pedidos | iMenu",
        metaDescription:
            "Conheça o Modo Vitrine do iMenu: um link separado para consultar produtos, fotos e preços sem fazer pedidos. Veja como ativar gratuitamente, sem assinatura.",
        excerpt:
            "Seu cliente quer conhecer o cardápio, e sua equipe continua cuidando do pedido. Use um link só para consulta, com os mesmos produtos e preços, sem alterar o delivery ou as mesas.",
        category: "Cardápio",
        readingTime: "6 min de leitura",
        publishedAt: "2026-10-10",
        updatedAt: "2026-10-10",
    },
    {
        slug: "assistente-ia-para-restaurante",
        title: "Assistente IA do iMenu: peça a mudança, aprove e veja seu cardápio atualizado",
        shortTitle: "Assistente IA para restaurante",
        metaTitle: "Assistente IA para Restaurante: Aprova e Aplica | iMenu",
        metaDescription:
            "Conheça o Assistente IA do iMenu: converse sobre seu cardápio, gere imagens e deixe o sistema aplicar as mudanças que você aprovar. Comece grátis.",
        excerpt:
            "Descrições, preços, organização e imagens: transforme um pedido em uma alteração pronta para aprovar. Você decide; o iMenu executa no seu restaurante.",
        category: "Gestão",
        readingTime: "8 min de leitura",
        publishedAt: "2026-10-04",
        updatedAt: "2026-10-04",
    },
    {
        slug: "analise-de-vendas-com-ia",
        title: "Vendas IA do iMenu: dos seus pedidos às melhorias aplicadas no cardápio",
        shortTitle: "Análise de vendas com IA",
        metaTitle: "Análise de Vendas com IA para Restaurante | iMenu",
        metaDescription:
            "Veja como o Vendas IA analisa pedidos, cardápio e fotos, encontra oportunidades e prepara mudanças que o iMenu aplica após sua aprovação com iMenu Plus.",
        excerpt:
            "Descubra o que merece atenção no seu restaurante, entenda as evidências e transforme oportunidades em alterações reais — sem editar cada produto à mão.",
        category: "Vendas",
        readingTime: "9 min de leitura",
        publishedAt: "2026-10-04",
        updatedAt: "2026-12-18",
    },
    {
        slug: "pedido-whatsapp-celular-confirmacao",
        title: "Pedido pelo WhatsApp no celular: como tornar a confirmação mais confiável",
        shortTitle: "Pedido pelo WhatsApp no celular",
        metaTitle: "Pedido pelo WhatsApp no Celular: Confirmação | iMenu",
        metaDescription:
            "Entenda por que o WhatsApp pode não abrir após um pedido no celular e como o iMenu torna a confirmação mais confiável sem atrapalhar o checkout.",
        excerpt:
            "Veja por que navegadores móveis podem bloquear a abertura do WhatsApp após o checkout e como o iMenu mantém a confirmação ligada ao pedido realmente criado.",
        category: "Vendas",
        readingTime: "7 min de leitura",
        publishedAt: "2026-09-14",
        updatedAt: "2026-09-14",
    },
    {
        slug: "taxa-de-entrega-por-bairro",
        title: "Taxa de entrega por bairro: como calcular e configurar no delivery",
        shortTitle: "Taxa de entrega por bairro",
        metaTitle: "Taxa de Entrega por Bairro: Como Calcular | iMenu",
        metaDescription:
            "Aprenda a calcular taxa de entrega por bairro, definir valores por região e automatizar a cobrança no cardápio digital do seu delivery.",
        excerpt:
            "Veja quando cobrar por bairro faz mais sentido do que por quilômetro, como proteger a margem e como configurar taxas e prazos diferentes por região.",
        category: "Delivery",
        readingTime: "11 min de leitura",
        publishedAt: "2026-09-06",
        updatedAt: "2026-09-06",
    },
    {
        slug: "promocoes-para-delivery",
        title: "Promoções para delivery: 8 ideias para vender mais sem perder margem",
        shortTitle: "Promoções para delivery",
        metaTitle: "Promoções para Delivery: 8 Ideias que Vendem | iMenu",
        metaDescription:
            "Veja 8 ideias de promoções para delivery com frete grátis, descontos, valor mínimo e brindes para aumentar vendas sem destruir a margem.",
        excerpt:
            "Use promoções com objetivo claro: aumentar ticket, movimentar dias fracos, reduzir a barreira do frete e criar ofertas automáticas sem depender de cupom.",
        category: "Vendas",
        readingTime: "12 min de leitura",
        publishedAt: "2026-09-06",
        updatedAt: "2026-09-06",
    },
    {
        slug: "aplicativo-para-garcom",
        title: "Aplicativo para garçom: como fazer pedidos pelo celular e organizar as mesas",
        shortTitle: "Aplicativo para garçom",
        metaTitle: "Aplicativo para Garçom: Pedidos pelo Celular | iMenu",
        metaDescription:
            "Veja como funciona um aplicativo para garçom, a diferença para comanda eletrônica e como lançar e acompanhar pedidos das mesas pelo celular.",
        excerpt:
            "Entenda como transformar o celular da equipe em um painel de mesas e pedidos, sem depender de papel e sem confundir app do garçom com autoatendimento.",
        category: "Gestão",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-31",
        updatedAt: "2026-08-31",
    },
    {
        slug: "melhor-qr-code-mesa-restaurante",
        title: "Melhor QR Code para restaurante em 2026: 4 sistemas para pedidos na mesa",
        shortTitle: "Melhor QR Code para restaurante",
        metaTitle: "Melhor QR Code para Restaurante em 2026: 4 Opções | iMenu",
        metaDescription:
            "Compare iMenu, Goomer, Anota AI e Saipos para pedidos por QR Code na mesa. Veja recursos, preço, diferenças e qual opção faz mais sentido.",
        excerpt:
            "Comparamos quatro sistemas de QR Code para mesa que permitem ao cliente acessar o cardápio e pedir pelo próprio celular.",
        category: "Cardápio",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-24",
        updatedAt: "2026-08-24",
    },
    {
        slug: "cardapio-digital-qr-code-restaurante",
        title: "Cardápio digital com QR Code para restaurante: como receber pedidos direto da mesa",
        shortTitle: "Cardápio digital com QR Code",
        metaTitle: "Cardápio Digital QR Code para Restaurante | iMenu",
        metaDescription:
            "Veja como usar cardápio digital com QR Code no restaurante para receber pedidos direto da mesa, identificar mesas e agilizar o atendimento.",
        excerpt:
            "Entenda como funciona o QR Code na mesa, a diferença entre apenas mostrar o menu e receber pedidos e como colocar o sistema para funcionar.",
        category: "Cardápio",
        readingTime: "11 min de leitura",
        publishedAt: "2026-08-23",
        updatedAt: "2026-08-23",
    },
    {
        slug: "robo-whatsapp-para-restaurante",
        title: "Robô de WhatsApp para restaurante: automatize atendimento sem perder o toque humano",
        shortTitle: "Robô de WhatsApp para restaurante",
        metaTitle: "Robô de WhatsApp para restaurante: guia | iMenu",
        metaDescription:
            "Veja como usar robô, chatbot e atendimento automático no WhatsApp do restaurante para enviar cardápio, status, entrega e pagamentos.",
        excerpt:
            "Um fluxo prático de chatbot para responder dúvidas repetitivas, levar o cliente ao cardápio e transferir exceções para a equipe.",
        category: "Vendas",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-12-18",
    },
    {
        slug: "criar-cardapio-com-ia",
        title: "Como criar cardápio com IA a partir de fotos, PDFs ou links",
        shortTitle: "Criar cardápio com IA",
        metaTitle: "Criar Cardápio com IA por Foto, PDF ou Link | iMenu",
        metaDescription:
            "Aprenda a criar um cardápio com IA usando fotos, PDFs ou links públicos, revisar categorias, produtos, descrições e preços e publicar mais rápido.",
        excerpt:
            "Importe produtos e categorias de fotos, PDFs ou links públicos de cardápios e revise antes de publicar.",
        category: "Cardápio",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-12-18",
    },
    {
        slug: "programa-fidelidade-restaurante",
        title: "Programa de fidelidade para restaurante: como criar selos e recompensas",
        shortTitle: "Programa de fidelidade para restaurante",
        metaTitle: "Programa de fidelidade para restaurante: guia | iMenu",
        metaDescription:
            "Crie um programa de fidelidade para restaurante com meta de pedidos, valor mínimo, recompensa e regras simples para incentivar recompra.",
        excerpt:
            "Defina quantos pedidos liberam o prêmio, escolha uma recompensa sustentável e acompanhe um ciclo simples de recompra e resgate.",
        category: "Vendas",
        readingTime: "9 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-12-18",
    },
    {
        slug: "controle-estoque-cardapio-digital",
        title: "Controle de estoque no cardápio digital: evite vender item esgotado",
        shortTitle: "Controle de estoque no cardápio digital",
        metaTitle: "Controle de estoque no cardápio digital | iMenu",
        metaDescription:
            "Veja como controlar quantidade por produto no cardápio digital, bloquear venda sem estoque e organizar a atualização do saldo durante o turno.",
        excerpt:
            "Controle unidades dos produtos que realmente podem acabar e deixe a disponibilidade do cardápio acompanhar o saldo da operação.",
        category: "Cardápio",
        readingTime: "9 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-08-17",
    },
    {
        slug: "taxa-ifood-para-restaurante",
        title: "Taxa do iFood para restaurante: comissão, pagamento e mensalidade",
        shortTitle: "Taxa do iFood para restaurante",
        metaTitle: "Taxa do iFood para Restaurante: Veja os Custos | iMenu",
        metaDescription:
            "Veja a taxa do iFood para restaurante, comissão dos planos, pagamento online, mensalidade e como calcular o custo real da sua loja.",
        excerpt:
            "Entenda quais cobranças entram na conta, como os percentuais são aplicados e onde conferir a taxa real do seu contrato.",
        category: "Gestão",
        readingTime: "7 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-10-07",
    },
    {
        slug: "comissao-ifood",
        title: "Comissão do iFood: quanto é e como calcular por pedido",
        shortTitle: "Comissão do iFood",
        metaTitle: "Comissão do iFood: Quanto é e Como Calcular | iMenu",
        metaDescription:
            "Veja a comissão do iFood nos planos Básico e Entrega, calcule o valor por pedido e entenda por que comissão não é o custo total.",
        excerpt:
            "Transforme 12% ou 23% em reais por pedido e separe comissão de pagamento, mensalidade e outros custos do delivery.",
        category: "Gestão",
        readingTime: "6 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-10-07",
    },
    {
        slug: "quanto-custa-vender-no-ifood",
        title: "Quanto custa vender no iFood? Faça a conta completa do restaurante",
        shortTitle: "Quanto custa vender no iFood",
        metaTitle: "Quanto Custa Vender no iFood? Conta Completa | iMenu",
        metaDescription:
            "Veja quanto custa vender no iFood por mês, separe comissão, pagamento, mensalidade e custos do restaurante e calcule sua margem.",
        excerpt:
            "Separe custos da plataforma e da operação para descobrir quanto o canal realmente consome do faturamento e da margem.",
        category: "Gestão",
        readingTime: "7 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-10-07",
    },
    {
        slug: "quanto-sobra-restaurante-ifood",
        title: "Quanto sobra para o restaurante no iFood depois das taxas?",
        shortTitle: "Quanto sobra no iFood",
        metaTitle: "Quanto Sobra para o Restaurante no iFood? | iMenu",
        metaDescription:
            "Calcule quanto sobra de um pedido do iFood depois de comissão e pagamento e entenda a diferença entre valor líquido e lucro.",
        excerpt:
            "Veja a fórmula do valor líquido, exemplos por pedido e quais custos ainda precisam sair antes de chegar ao lucro real.",
        category: "Gestão",
        readingTime: "6 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-10-07",
    },
    {
        slug: "ifood-vale-a-pena-restaurante",
        title: "iFood vale a pena para restaurante? Como decidir com margem e clientes",
        shortTitle: "iFood vale a pena?",
        metaTitle: "iFood Vale a Pena para Restaurante? Como Decidir | iMenu",
        metaDescription:
            "Descubra quando o iFood vale a pena para restaurante comparando margem, clientes novos, volume e custo do canal com pedidos diretos.",
        excerpt:
            "Use margem por pedido, aquisição de clientes e função do canal para decidir sem cair no erro de olhar só comissão ou faturamento.",
        category: "Delivery",
        readingTime: "7 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-10-07",
    },
    {
        slug: "quanto-ifood-cobra",
        title: "Quanto o iFood cobra do restaurante? Taxas, planos e cálculo real",
        shortTitle: "Quanto o iFood cobra",
        metaTitle: "Quanto o iFood cobra? Taxas e cálculo em 2026 | iMenu",
        metaDescription:
            "Veja quanto o iFood cobra em 2026, entenda as taxas dos planos Básico e Entrega e calcule quanto sobra e quanto cobrar no aplicativo.",
        excerpt:
            "Entenda comissão, pagamento online e mensalidade com exemplos de R$ 30 mil — sem confundir taxa nominal com custo efetivo.",
        category: "Gestão",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-10-07",
    },
    {
        slug: "alternativa-ao-ifood",
        title: "Alternativa ao iFood: como criar um canal próprio sem perder vendas",
        shortTitle: "Alternativa ao iFood",
        metaTitle: "Alternativa ao iFood: venda no canal próprio | iMenu",
        metaDescription:
            "Compare marketplace e canal próprio e siga um plano de 30 dias para receber pedidos sem depender exclusivamente do iFood.",
        excerpt:
            "Um plano prático para usar o marketplace como aquisição e transformar clientes recorrentes em vendas no seu canal próprio.",
        category: "Delivery",
        readingTime: "12 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-08-15",
    },
    {
        slug: "como-vender-delivery-pelo-whatsapp",
        title: "Como vender delivery pelo WhatsApp sem perder pedidos",
        shortTitle: "Delivery pelo WhatsApp",
        metaTitle: "Como vender delivery pelo WhatsApp: guia | iMenu",
        metaDescription:
            "Monte um processo de pedidos pelo WhatsApp com cardápio, mensagens prontas, confirmação, organização da cozinha e métricas.",
        excerpt:
            "Do primeiro clique à confirmação: estrutura, mensagens copiáveis e uma rotina que evita pedidos incompletos e conversas perdidas.",
        category: "Vendas",
        readingTime: "13 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-08-15",
    },
    {
        slug: "como-montar-cardapio-delivery",
        title: "Como montar um cardápio de delivery que facilita a escolha e protege a margem",
        shortTitle: "Como montar cardápio delivery",
        metaTitle: "Como montar um cardápio de delivery que vende | iMenu",
        metaDescription:
            "Aprenda a montar um cardápio delivery: mix, categorias, preços, fotos, descrições, adicionais e checklist antes de publicar.",
        excerpt:
            "Um método completo para decidir o que vender, organizar categorias, escrever descrições e testar o pedido antes de divulgar.",
        category: "Cardápio",
        readingTime: "15 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-08-15",
    },
    {
        slug: "como-aumentar-ticket-medio-restaurante",
        title: "Como aumentar o ticket médio do restaurante sem destruir a margem",
        shortTitle: "Aumentar o ticket médio",
        metaTitle: "Como aumentar o ticket médio do restaurante | iMenu",
        metaDescription:
            "Calcule seu ticket médio e aplique combos, adicionais e metas de pedido com um plano de testes que também acompanha a margem.",
        excerpt:
            "Estratégias mensuráveis de combo, upsell e complementos — com contas para separar faturamento maior de lucro maior.",
        category: "Vendas",
        readingTime: "12 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-08-15",
    },
    {
        slug: "como-criar-combo-no-delivery",
        title: "Como criar combos no delivery que parecem vantajosos e continuam lucrativos",
        shortTitle: "Como criar combo no delivery",
        metaTitle: "Como criar combos lucrativos no delivery | iMenu",
        metaDescription:
            "Aprenda a montar e precificar combos de delivery com custo, embalagem, taxa, margem mínima, exemplos e checklist de teste.",
        excerpt:
            "Escolha itens que fazem sentido juntos, calcule o piso de preço e valide o combo com margem de contribuição — não só desconto.",
        category: "Cardápio",
        readingTime: "11 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-08-15",
    },
];

export const EXISTING_BLOG_PAGES = [
    {
        path: "/cardapio-digital",
        title: "Os 5 melhores cardápios digitais grátis do Brasil",
        excerpt:
            "Compare as principais plataformas, os modelos de cobrança e os recursos que importam para restaurantes.",
        category: "Cardápio",
    },
    {
        path: "/cardapio-digital-gratuito",
        title: "Cardápio digital gratuito para restaurantes",
        excerpt:
            "Entenda como publicar um menu por link ou QR Code sem mensalidade e sem comissão por pedido.",
        category: "Cardápio",
    },
    {
        path: "/gestor-de-pedidos",
        title: "Gestor de pedidos para restaurante",
        excerpt:
            "Veja como centralizar pedidos, reduzir erros e acompanhar a operação com mais clareza.",
        category: "Gestão",
    },
    {
        path: "/anota-ai",
        title: "iMenu vs Anota Ai",
        excerpt: "Compare foco, simplicidade e modelo de cobrança das duas soluções.",
        category: "Comparativo",
    },
    {
        path: "/goomer",
        title: "iMenu vs Goomer",
        excerpt: "Entenda as diferenças entre cardápio digital e soluções de autoatendimento.",
        category: "Comparativo",
    },
    {
        path: "/saipos",
        title: "iMenu vs Saipos",
        excerpt: "Compare um cardápio digital direto com uma plataforma ampla de gestão e PDV.",
        category: "Comparativo",
    },
] as const;

export function getBlogArticlePath(slug: string): string {
    return `/blog/${slug}`;
}

export function getBlogArticle(slug: string): BlogArticleDefinition | undefined {
    return BLOG_ARTICLES.find((article) => article.slug === slug);
}

export function createBlogArticleMetadata(
    article: BlogArticleDefinition
): Metadata {
    const canonical = `${BLOG_SITE_URL}${getBlogArticlePath(article.slug)}`;

    return {
        title: article.metaTitle,
        description: article.metaDescription,
        alternates: { canonical },
        robots: { index: true, follow: true },
        openGraph: {
            type: "article",
            locale: "pt_BR",
            siteName: "iMenu",
            url: canonical,
            title: article.metaTitle,
            description: article.metaDescription,
            publishedTime: article.publishedAt,
            modifiedTime: article.updatedAt,
        },
        twitter: {
            card: "summary",
            title: article.metaTitle,
            description: article.metaDescription,
        },
    };
}
