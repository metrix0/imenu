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
        title: "Como mudaram os pedidos em restaurantes antes e durante o Natal de 2026?",
        shortTitle: "Pedidos antes e durante o Natal de 2026",
        metaTitle: "Pedidos em restaurantes antes e durante o Natal de 2026 | iMenu",
        metaDescription: "Compare o movimento no fim de semana antes do Natal, na véspera e no dia 25. Duas pesquisas do iMenu mostram o volume de pedidos e a mudança de horários.",
        excerpt: "O movimento caiu 1,5% no fim de semana anterior ao Natal. Em outra amostra, os pedidos de 24 e 25 de dezembro caíram 64,4% frente às quintas e sextas anteriores.",
        category: "Vendas",
        readingTime: "5 min de leitura",
        publishedAt: "2026-12-22",
        updatedAt: "2026-12-29",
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
        slug: "ticket-medio-restaurantes-2026",
        title: "Qual é o ticket médio dos restaurantes em 2026? Dados de 15 mil pedidos",
        shortTitle: "Ticket médio dos restaurantes em 2026",
        metaTitle: "Ticket Médio dos Restaurantes em 2026: Pesquisa iMenu",
        metaDescription: "O ticket médio foi de R$ 41,80 em 15.432 pedidos de 460 restaurantes. Veja a mediana, compare delivery e retirada e calcule o ticket da sua loja.",
        excerpt: "Dados reais de novembro de 2026 mostram quanto vale um pedido na amostra iMenu e como usar a média e a mediana para tomar decisões de preço.",
        category: "Vendas",
        readingTime: "6 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-29",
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
        title: "KOMO Sushi e mais dois restaurantes: 1.037 pedidos em 28 dias",
        shortTitle: "KOMO Sushi, MIZU e Ideal Pizzaria",
        metaTitle: "KOMO Sushi: 265 pedidos em 28 dias e mais 2 casos | iMenu",
        metaDescription: "KOMO Sushi registrou 265 pedidos em 28 dias. Compare volume, vendas e ticket médio com o MIZU Sushi Bar e a Ideal Pizzaria nas primeiras quatro semanas de cada loja.",
        excerpt: "Veja como o volume de pedidos mudou a cada duas semanas no KOMO Sushi, no MIZU Sushi Bar e na Ideal Pizzaria e quanto os clientes gastaram por pedido.",
        category: "Vendas",
        readingTime: "3 min de leitura",
        publishedAt: "2026-12-06",
        updatedAt: "2026-12-29",
    },
    {
        slug: "como-imprimir-pedidos-delivery-pelo-celular",
        title: "Como imprimir pedidos de delivery pelo celular sem computador",
        shortTitle: "Imprimir pedidos pelo celular",
        metaTitle: "Como Imprimir Pedidos de Delivery pelo Celular | iMenu",
        metaDescription: "Imprima pedidos de delivery pelo celular sem computador. Baixe a comanda em PDF, teste o papel de 58 mm, 80 mm ou A4 e resolva cortes na impressão.",
        excerpt: "No iMenu, o celular gera a comanda em PDF. Você abre o arquivo em um app compatível com a impressora e manda imprimir. Dá para testar sem esperar um pedido real.",
        category: "Delivery",
        readingTime: "5 min de leitura",
        publishedAt: "2026-11-26",
        updatedAt: "2026-12-29",
    },
    {
        slug: "nfce-para-restaurantes",
        title: "NFC-e para restaurantes: como emitir nota fiscal no salão e no delivery",
        shortTitle: "NFC-e para restaurantes",
        metaTitle: "NFC-e para Restaurantes: Como Emitir Nota Fiscal | iMenu",
        metaDescription: "Veja como emitir NFC-e no salão e no delivery, configurar o iMenu em São Paulo e baixar o XML e o DANFE das notas por período.",
        excerpt: "Guia de emissão de nota fiscal para restaurantes, com checklist de configuração, diferenças entre salão e delivery e organização dos documentos.",
        category: "Gestão",
        readingTime: "6 min de leitura",
        publishedAt: "2026-11-25",
        updatedAt: "2026-12-29",
    },
    {
        slug: "cardapio-digital-com-fotos-e-videos",
        title: "Cardápio digital com fotos e vídeos: como mostrar melhor seus pratos",
        shortTitle: "Cardápio digital com fotos e vídeos",
        metaTitle: "Cardápio Digital com Fotos e Vídeos: Como Montar | iMenu",
        metaDescription: "Veja como fotografar porções e gravar um prato em 15 segundos. No iMenu, a foto de capa é grátis. Com o Plus, adicione até três mídias por produto.",
        excerpt: "A primeira foto de cada produto é grátis. Com o iMenu Plus, você pode usar até três fotos ou combinar duas fotos e um vídeo curto para mostrar o prato por dentro.",
        category: "Cardápio",
        readingTime: "4 min de leitura",
        publishedAt: "2026-11-20",
        updatedAt: "2026-12-29",
    },
    {
        slug: "programa-de-afiliados-imenu",
        title: "Programa de Afiliados iMenu: ganhe 50% de comissão recorrente",
        shortTitle: "Programa de Afiliados iMenu",
        metaTitle: "Programa de Afiliados iMenu | 50% de Comissão Recorrente",
        metaDescription: "Entenda como funciona a comissão de 50% do iMenu Plus, por quanto tempo o link identifica uma indicação e quanto rendem as renovações confirmadas.",
        excerpt: "Indique o iMenu a restaurantes. Quando uma conta indicada paga pelo Plus, você recebe 50% daquele pagamento. A comissão também vale para as renovações confirmadas.",
        category: "Vendas",
        readingTime: "2 min de leitura",
        publishedAt: "2026-11-15",
        updatedAt: "2026-12-29",
    },
    {
        slug: "integracao-ifood-imenu",
        title: "Integração iFood com iMenu: pedidos e impressão de comandas",
        shortTitle: "Integração iFood no iMenu",
        metaTitle: "Integração iFood com iMenu: Pedidos e Impressão | iMenu",
        metaDescription: "Veja onde conferir a disponibilidade da integração iFood com iMenu, como validar o primeiro pedido recebido e o que revisar antes de imprimir comandas.",
        excerpt: "Consulte a disponibilidade em Integrações → Delivery e Parceiros. Quando a loja estiver conectada, confira itens, valores e impressão antes de usar o fluxo no horário de pico.",
        category: "Delivery",
        readingTime: "8 min de leitura",
        publishedAt: "2026-11-08",
        updatedAt: "2026-12-29",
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
        readingTime: "10 min de leitura",
        publishedAt: "2026-10-27",
        updatedAt: "2026-12-29",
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
        metaDescription: "Confira Pix, cartão e dinheiro no fechamento de caixa do restaurante. Veja como registrar retiradas, exportar pedidos para o Excel e investigar diferenças.",
        excerpt:
            "Um passo a passo prático para conferir pagamentos e identificar diferenças no fim do dia, com o Fechamento de Caixa do iMenu.",
        category: "Gestão",
        readingTime: "7 min de leitura",
        publishedAt: "2026-10-23",
        updatedAt: "2026-12-29",
    },
    {
        slug: "sistema-de-encomendas-online",
        title: "Sistema de encomendas online grátis para pedidos agendados",
        shortTitle: "Sistema de encomendas online",
        metaTitle: "Sistema de Encomendas Online Grátis | iMenu",
        metaDescription: "Organize encomendas de bolos, doces e salgados com um link grátis. Defina dias de retirada, horários e antecedência mínima para cada pedido.",
        excerpt: "Defina quando aceita entregas e retiradas. O cliente escolhe os produtos e precisa reservar um horário disponível antes de concluir a encomenda.",
        category: "Gestão",
        readingTime: "12 min de leitura",
        publishedAt: "2026-10-17",
        updatedAt: "2026-12-29",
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
        title: "Cardápio Vitrine grátis para consulta por link ou QR Code",
        shortTitle: "Cardápio Vitrine: consulta sem pedidos",
        metaTitle: "Cardápio Vitrine Grátis por Link ou QR Code | iMenu",
        metaDescription: "Mostre fotos, preços e opções sem carrinho. Veja como ativar o Cardápio Vitrine grátis e baixar o QR Code de consulta sem mudar seu delivery.",
        excerpt: "O cliente consulta fotos e preços no celular e faz o pedido com a sua equipe. A Vitrine usa os produtos que você já cadastrou e tem um link próprio, sem carrinho.",
        category: "Cardápio",
        readingTime: "6 min de leitura",
        publishedAt: "2026-10-10",
        updatedAt: "2026-12-29",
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
        metaDescription: "Calcule a taxa de entrega por bairro com um exemplo de 20 entregas. Veja uma tabela de taxas e prazos e configure a cobrança no seu delivery.",
        excerpt: "Se 20 entregas no mesmo bairro custaram R$ 140, cada uma saiu por R$ 7 em média. Veja como montar sua tabela e decidir quanto o cliente paga.",
        category: "Delivery",
        readingTime: "11 min de leitura",
        publishedAt: "2026-09-06",
        updatedAt: "2026-12-29",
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
        title: "Aplicativo grátis para garçom fazer pedidos pelo celular",
        shortTitle: "Aplicativo para garçom",
        metaTitle: "Aplicativo para Garçom Grátis: Pedidos pelo Celular | iMenu",
        metaDescription: "Cadastre mesas, lance pedidos e acompanhe itens em aberto pelo celular. O Painel Garçom do iMenu é grátis e funciona no navegador, sem instalar um app.",
        excerpt: "O garçom escolhe a mesa, adiciona os itens e confere o pedido no celular. A equipe usa um link próprio e o cliente pode pedir sem escanear um QR Code.",
        category: "Gestão",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-31",
        updatedAt: "2026-12-29",
    },
    {
        slug: "melhor-qr-code-mesa-restaurante",
        title: "Melhor QR Code para restaurante: 4 sistemas para pedidos na mesa",
        shortTitle: "Melhor QR Code para restaurante",
        metaTitle: "Melhor QR Code para Restaurante: 4 Opções | iMenu",
        metaDescription: "Compare iMenu, Goomer, Anota AI e Saipos para pedidos na mesa. Confira preço mensal, limites de pedidos e quais opções incluem impressão.",
        excerpt: "Compare quatro sistemas para pedir pelo celular na mesa. Veja o que é grátis, quanto custa o plano de entrada e quando a impressão exige outro plano.",
        category: "Cardápio",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-24",
        updatedAt: "2026-12-29",
    },
    {
        slug: "cardapio-digital-qr-code-restaurante",
        title: "Cardápio digital com QR Code grátis para pedidos na mesa",
        shortTitle: "Cardápio digital com QR Code",
        metaTitle: "Cardápio Digital com QR Code Grátis para Mesas | iMenu",
        metaDescription: "Crie um QR Code grátis por mesa ou use um código universal. Veja como receber pedidos identificados no painel e testar o cardápio antes de imprimir.",
        excerpt: "O cliente escaneia o código, escolhe os itens e envia o pedido pelo navegador. O restaurante recebe o número da mesa junto com o pedido, sem mensalidade.",
        category: "Cardápio",
        readingTime: "11 min de leitura",
        publishedAt: "2026-08-23",
        updatedAt: "2026-12-29",
    },
    {
        slug: "robo-whatsapp-para-restaurante",
        title: "Chatbot de WhatsApp para restaurante",
        shortTitle: "Chatbot de WhatsApp para restaurante",
        metaTitle: "Chatbot WhatsApp para Restaurante – Teste sem Cadastro | iMenu",
        metaDescription:
            "Teste um chatbot de WhatsApp para restaurante sem cadastro. Compare o robô grátis que envia o cardápio com a IA do iMenu Plus que fecha pedidos na conversa.",
        excerpt:
            "O robô grátis envia o cardápio. Com a IA do iMenu Plus, o cliente faz o pedido inteiro pelo WhatsApp.",
        category: "Vendas",
        readingTime: "6 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-12-29",
    },
    {
        slug: "criar-cardapio-com-ia",
        title: "Como criar um cardápio com IA grátis por foto, PDF ou link",
        shortTitle: "Criar cardápio com IA",
        metaTitle: "Criar Cardápio com IA Grátis por Foto, PDF ou Link | iMenu",
        metaDescription: "Importe seu cardápio grátis com IA no iMenu. Envie até 8 imagens ou PDFs por análise ou use um link público. Revise produtos e preços antes de publicar.",
        excerpt: "Use uma foto do cardápio impresso, um PDF ou um link público. A IA organiza os itens por categoria e você confere os preços antes de salvar.",
        category: "Cardápio",
        readingTime: "10 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-12-29",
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
        title: "Controle de estoque no cardápio digital por produto",
        shortTitle: "Controle de estoque no cardápio digital",
        metaTitle: "Controle de estoque no cardápio digital | iMenu",
        metaDescription: "Aprenda a definir o estoque por produto, conferir a baixa de unidades e testar o que acontece quando o último item é vendido no delivery.",
        excerpt: "Se sobraram oito fatias de torta, informe oito unidades no cardápio. O iMenu desconta as vendas registradas e deixa o item indisponível quando o saldo chega a zero.",
        category: "Cardápio",
        readingTime: "9 min de leitura",
        publishedAt: "2026-08-17",
        updatedAt: "2026-12-29",
    },
    {
        slug: "comissao-ifood",
        title: "Comissão do iFood: quanto é e como calcular por pedido",
        shortTitle: "Comissão do iFood",
        metaTitle: "Comissão do iFood: Quanto é e Como Calcular | iMenu",
        metaDescription:
            "O iFood cobra 12% no Básico e 23% no Entrega. Calcule a comissão por pedido sem cadastro e veja quanto sobra após a taxa de pagamento e a mensalidade.",
        excerpt:
            "O iFood cobra 12% de comissão no Básico e 23% no Entrega. Se o cliente pagar pelo app, a taxa de pagamento soma mais 3,2%.",
        category: "Gestão",
        readingTime: "4 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-12-29",
    },
    {
        slug: "ifood-vale-a-pena-restaurante",
        title: "iFood vale a pena para restaurante? Compare com o canal próprio",
        shortTitle: "iFood vale a pena?",
        metaTitle: "iFood Vale a Pena para Restaurante? Como Decidir | iMenu",
        metaDescription: "Compare a margem por pedido e os clientes novos de cada canal. Veja como testar uma alternativa ao iFood por 30 dias sem sair do aplicativo.",
        excerpt: "Descubra quanto cada canal deixa por pedido e teste uma alternativa ao iFood em 30 dias, mantendo o marketplace ativo.",
        category: "Delivery",
        readingTime: "4 min de leitura",
        publishedAt: "2026-10-07",
        updatedAt: "2026-12-29",
    },
    {
        slug: "como-vender-delivery-pelo-whatsapp",
        title: "Como vender delivery pelo WhatsApp sem perder pedidos",
        shortTitle: "Delivery pelo WhatsApp",
        metaTitle: "Como vender delivery pelo WhatsApp: guia | iMenu",
        metaDescription: "Venda delivery pelo WhatsApp com cardápio, mensagens prontas e confirmação do pedido. Veja como centralizar o atendimento e passar do robô para a equipe.",
        excerpt:
            "Do primeiro clique à confirmação: estrutura, mensagens copiáveis e uma rotina que evita pedidos incompletos e conversas perdidas.",
        category: "Vendas",
        readingTime: "13 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-12-29",
    },
    {
        slug: "como-montar-cardapio-delivery",
        title: "Como montar um cardápio de delivery com exemplos práticos",
        shortTitle: "Como montar cardápio delivery",
        metaTitle: "Como montar um cardápio de delivery que vende | iMenu",
        metaDescription: "Veja exemplos de cardápio de delivery para hamburgueria e pizzaria. Organize categorias, monte um combo, calcule o preço e teste o pedido no celular.",
        excerpt: "Comece pelos pratos que chegam bem ao cliente. Veja como organizar as categorias, explicar o que vem em cada combo e testar o preço final antes de divulgar.",
        category: "Cardápio",
        readingTime: "15 min de leitura",
        publishedAt: "2026-08-15",
        updatedAt: "2026-12-29",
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
