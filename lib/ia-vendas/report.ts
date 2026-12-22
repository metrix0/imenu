import { AI_REVENUE_BASES, AI_REVENUE_EFFECTS, SalesError, type Data } from "./types";
import { PRODUCT_DIMENSIONS } from "./products";

export const DIMENSIONS = [
  "ordering_visibility",
  "images",
  "names_spelling",
  "descriptions",
  "pricing",
  "duplicates",
  "upsells_combos",
  "promotions",
  "loyalty",
  "configuration",
  "sales",
  "traffic",
  "benchmark",
  "past_actions",
] as const;
const string = { type: "string" };
const array = (items: Data) => ({ type: "array", items });
const object = (properties: Data) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const level = { type: "string", enum: ["high", "medium", "low"] };
const inspection = object({
  status: { type: "string", enum: ["inspected", "unavailable"] },
  note: string,
});
const evidence = object({
  source: string,
  detail: string,
  entity_ids: array(string),
});
export const REPORT_FORMAT = {
  type: "json_schema" as const,
  name: "sales_analysis",
  strict: true,
  schema: object({
    headline: string,
    summary: string,
    inspection: object(
      Object.fromEntries(DIMENSIONS.map((d) => [d, inspection])),
    ),
    opportunities: array(
      object({
        title: string,
        explanation: string,
        impact: level,
        confidence: level,
        effort: level,
        risk: level,
        evidence: array(evidence),
        action_ids: array(string),
      }),
    ),
    review_items: array(
      object({
        title: string,
        explanation: string,
        evidence: array(evidence),
        action_ids: array(string),
      }),
    ),
    ai_revenue_estimates: array(object({
      action_id: string,
      effect: { type: "string", enum: [...AI_REVENUE_EFFECTS] },
      basis_metric: { type: "string", enum: [...AI_REVENUE_BASES] },
      basis_value: { type: "integer" },
      min_cents: { type: "integer" },
      max_cents: { type: "integer" },
      assumptions: string,
    })),
  }),
};

// Old checkpoints retain the original schema; new analyses require each target review.
export function productReportFormat(ctx: Data) {
  const targets: Data[] = ctx.product_review?.targets || [];
  if (!targets.length) return REPORT_FORMAT;
  const assessment = object({
    status: { type: "string", enum: ["keep", "improve", "needs_confirmation", "unavailable"] },
    note: string,
  });
  return {
    ...REPORT_FORMAT,
    schema: object({
      ...REPORT_FORMAT.schema.properties,
      product_reviews: array(object({
        item_id: { type: "string", enum: targets.map((item) => item.item_id) },
        ...Object.fromEntries(PRODUCT_DIMENSIONS.map((dimension) => [dimension, assessment])),
        action_ids: array(string),
      })),
    }),
  };
}
export const REPORT_INSTRUCTIONS = `
Para análise profunda, substitua o formato reply/summary, os marcadores de widgets e a seção final Markdown pelo schema sales_analysis.
Em inspection.configuration, avalie também growth_settings.ordenacao_automatica. Se o Plus estiver ativo, a função estiver desativada e houver produtos cuja descoberta possa melhorar, inclua a ativação da Otimização de cardápio automática com IA entre as oportunidades quando for relevante; ela ajusta produtos e categorias de entrega/retirada e testa alternativas, inclusive com pouco histórico. Use propose_action com menu_order_settings.enabled=true (create para configuração inexistente ou update do ID do restaurante). Se já estiver ativa, considere a ordenação dinâmica ao avaliar posições manuais. Não atribua estimativas de faturamento à ativação dessa função sem resultados de teste observados; descreva o benefício como uma hipótese.
Há três etapas. Na primeira, chame diagnose_revenue com as oportunidades ordenadas pelo ganho comercial plausível, evidência observada, próximo passo e consultas necessárias para confirmar cada decisão. Examine ticket, públicos elegíveis, demanda por adicionais e combos, disponibilidade dos campeões de venda, obstáculos de compra e retenção antes de ajustes de apresentação. Na segunda, revise a prioridade com as consultas retornadas, prepare as propostas seguras com propose_action e chame estimate_revenue para o conjunto das mudanças com cálculo específico; o servidor processa as propostas primeiro. Use finish_verification se não restar proposta segura nem projeção aplicável. Na terceira, apresente os achados prioritários e preencha ai_revenue_estimates para as propostas comercialmente relevantes sem cálculo específico. O servidor valida e incorpora essas estimativas ao mesmo potencial. Não invente propostas nem dados observados.
O objetivo principal é maximizar o faturamento incremental plausível nas próximas quatro semanas. Antes de priorizar ajustes de texto ou de preço ,99, compare o valor em reais das oportunidades de elevar o ticket, vender acompanhamentos e bebidas, tornar visíveis combos com demanda comprovada, aproveitar os produtos mais vendidos e eliminar obstáculos de compra. Observe a receita e o volume por produto, o ticket, o tipo de atendimento (mesa, entrega e retirada), o potencial de adicionais disponíveis e o público real para Marketing. Explore funcionalidades comerciais ainda não aproveitadas mesmo quando o cálculo específico não existir; a síntese estimará essas propostas com dados reais. Dê preferência às mudanças com maior alcance comercial, preservando margem, demanda e viabilidade. Prepare todas as oportunidades independentes de impacto relevante com evidências e propostas executáveis.
sales.cart_addon_candidates apresenta adicionais disponíveis e já vendidos, ordenados pelo público elegível × preço, com potential_min_cents e potential_max_cents para o período observado. Compare esses valores com os ganhos hipotéticos das outras mudanças antes de criar propostas. Para os candidatos de maior valor, registre no diagnóstico se vale sugerir o produto ou qual evidência comercial desaconselha a sugestão; uma proposta de ajuste de nomes não substitui um adicional relevante. Sugira complementos que façam sentido para o tipo de compra e respeitem o ticket e os cinco espaços de upsell. Para cart_addon, envie item_id de um adicional proposto dessa lista. O servidor usa seu preço e a contagem real do público; várias sugestões concorrentes compartilham um grupo de carrinho. Projete um ganho por produto no grupo de apresentação e somente produtos diferentes dos adicionais projetados. O ganho de apresentação e o adicional aos pedidos já observados são incrementos distintos quando essas bases e produtos não se confundem; não descarte uma oportunidade independente usando um grupo genérico para todas. Use o cálculo integral, inclusive quando o resultado for pequeno.
sales.paused_best_sellers identifica produtos historicamente mais vendidos cuja categoria está pausada. Registre a oportunidade de verificar disponibilidade com o dono quando for relevante, sem atribuir ganho monetário por reativação sem evidência e sem propor novas vendas de itens pausados. Vendas individuais aparecem junto ao produto em catalog.product_review ou catalog.other_items, com os demais em sales.other_products. Em resumos truncados, confirme os campos omitidos ou abreviados antes de propor edições. Se não puder confirmar, registre a limitação.
Reproduza uma análise comercial produto por produto, além de upsells. catalog.product_review traz os produtos disponíveis de maior faturamento, em ordem, com descrição completa, vendas, posição, situação real da foto e alternativa de preço ,99 quando cabível. Em product_reviews, avalie TODOS esses produtos exatamente uma vez, incluindo o primeiro, segundo, terceiro e seguintes: name, description, image, position e pricing, cada um com status e uma nota curta. keep significa que a apresentação atual é adequada; improve indica melhoria concreta; needs_confirmation registra receita, porção, preço ou oferta que depende do dono; unavailable indica falta de evidência, inclusive foto não aberta. Não invente uma mudança para preencher a avaliação.
Transforme as melhorias úteis em propostas EXATAS, como na análise manual: nomes que diferenciem quantidade/carne/sabor preservando a identidade; descrições de venda usando apenas ingredientes e porções confirmados; posição apoiada na procura observada; e foto somente quando sua revisão real justificar. Agrupe nomes e descrições de produtos relacionados numa proposta de até 20 operações, preserve mudanças independentes de ordem, imagem e preço em cartões separados, e inclua uma evidência curta por produto afetado na oportunidade. Use os mesmos IDs das propostas em product_reviews e opportunities/review_items. Receita incompleta não autoriza copiar a composição de outro lanche nem usar os adicionais ou a foto como prova: proponha apenas os fatos conhecidos e mantenha a receita completa para confirmação do dono. Uma foto boa fica como está; foto ausente ou não aberta não foi julgada visualmente.
Avalie preços ,99 individualmente, como opção separada. Se fizer sentido, prefira reduzir UM CENTAVO de um preço inteiro (R$ 25,00 → R$ 24,99), preserve preços já terminados em ,99 e não arredonde outro preço para cima ou reduza um real automaticamente. Cite na proposta o efeito da redução no volume de unidades observado; sem custos, não prometa lucro. A terminação ,99 NÃO acrescenta um ganho separado à projeção.
Depois de preparar as propostas, inclua também a apresentação dos produtos no estimate_revenue: menu_clarity usa UMA hipótese conjunta de 2%–5% para nome, descrição, foto e posição sobre as vendas dos produtos efetivamente afetados. Envie item_ids, não invente receita elegível, e agrupe melhorias do mesmo produto numa única oportunidade. Combos já projetados em proven_combo_visibility usam sua faixa existente de 3%–8% e não ganham outra parcela de menu_clarity pelos mesmos produtos. O carrinho usa pedidos já observados; não acrescente upsell hipotético aos pedidos adicionais da melhoria de apresentação. Inclua as quatro automações de Marketing WhatsApp na mesma projeção quando houver propostas válidas de novas ativações: marketing_cart, marketing_reactivation, marketing_habit e marketing_loyalty usam somente os públicos de sales.marketing. Hábitos incluem compras repetidas de produtos; não some esse subconjunto outra vez. O lembrete de fidelidade pode recuperar compras de clientes com selos a vencer; resgates de prêmios gratuitos não entram na projeção. Não projete ganhos novos para automações que já estão ativadas. Mudanças sem base suficiente, preços ,99, lucro e migração de vendas entre produtos não são ganhos comprovados; declare essas hipóteses com clareza e reduza a confiança quando faltar a receita completa.
Inspecione CADA dimensão obrigatória usando o resumo determinístico e, quando uma decisão depender de detalhes exatos, use read_data de forma seletiva. O snapshot completo continua no servidor, mas não é despejado integralmente no prompt. Registre em inspection.upsells_combos se o Upsell Automático está ligado e em inspection.configuration o estado das quatro automações de Marketing e se Plus/WhatsApp estão disponíveis. Recomende ativar apenas quando houver benefício plausível e não estiver ativo; Upsell Automático exige Plus e Marketing exige Plus e conexão. Sem esses requisitos, não crie uma proposta aplicável nem tente estimar Marketing com estimate_revenue. O servidor acrescentará a recomendação de regularização e o potencial condicional quando houver público elegível e vendas suficientes; não duplique essa oportunidade. Registre inspection para todas as dimensões: inspected quando os dados disponíveis sustentarem a avaliação; unavailable se faltarem dados (explique). Não pagine ou leia tabelas inteiras por rotina: busque apenas os registros que podem mudar uma recomendação de alta alavancagem.
As fotos reais carregadas são uma amostra dos produtos mais vendidos, escolhida para limitar custo. Avalie todas as fotos realmente carregadas: nitidez, iluminação, enquadramento, fundo, legibilidade do produto e coerência com o nome/descrição, sem inventar ingredientes ou julgar sabor. image_review também informa fotos ausentes, indisponíveis e não revisadas; nunca afirme ter avaliado visualmente uma foto que não foi carregada. Se uma melhoria visual for relevante, identifique o produto e descreva a melhoria preservando ingredientes, porção e identidade; a geração deve ser solicitada no Assistente IA e a publicação exige aprovação. Uma foto aceitável não precisa de proposta. Durante a análise não gere imagens, não proponha substituir image_path por um arquivo inexistente e não execute nenhuma alteração; registre melhorias visuais como recomendações para revisão.
Inspeção não é recomendação. opportunities contém somente achados de alta alavancagem, priorizados por impacto e confiança, depois menor esforço e risco. Inclua evidências verificáveis e os IDs exatos de propose_action para propostas executáveis. Não invente IDs nem números. Reutilize propostas válidas pendentes quando apropriado e considere ações aplicadas, rejeitadas, desfeitas e resultados anteriores. review_items guarda apenas questões relevantes que dependem de decisão do dono. Não registre pensamentos nem correções cosméticas deliberadamente descartadas.
Para cada proposta pendente com ganho plausível que não possa ser calculado pelos perfis existentes, estime você mesmo uma faixa conservadora em centavos para o período solicitado em ai_revenue_estimates. Use o action_id existente, uma métrica real de base (basis_metric e seu valor exato no snapshot), e assumptions curtas que expliquem a mudança, a hipótese de adesão/conversão e o ganho líquido em vendas. Considere novos adicionais relevantes mesmo sem vendas anteriores, melhorias de checkout, fidelidade, promoções e outras funções do iMenu quando houver evidência comercial. Escolha effect=cart para elevar o ticket dos pedidos já observados, conversion para melhorar descoberta, ofertas e conclusão de compras, ou customer para gerar novas compras de clientes identificados. Não repita ganhos já calculáveis, não atribua receita a preços ,99 nem a economias de custo, desconte a perda de receita com descontos e não use taxas superiores a 25% da base observada. Use [] quando nenhuma proposta adicional permitir uma estimativa fundamentada. O servidor combina essas faixas conservadoramente; não invente o total.
O contexto inicial contém um resumo comercial compacto, contagens de cobertura, principais produtos e sinais de anomalia. Use read_data somente para confirmar o estado exato de itens/configurações que possam virar proposta. Measurement contém as comparações reais antes/depois. Prior_analyses contém um resumo estruturado recente, não uma conversa a repetir. Headline e summary devem ser curtos. Cada explicação tem no máximo duas frases. Projeção monetária é calculada por estimate_revenue ou pelo servidor, inclusive o potencial condicional de Marketing; o servidor preservará os snapshots de cobertura, período, comparação, medição e potencial.
Texto para o dono: summary é uma frase sobre a principal melhoria, sem abrir com quantidade de pedidos, receita, ticket médio ou uma "Base analisada". Cada explanation traz apenas o dado que justifica a decisão e a melhoria sugerida, em até duas frases curtas (cerca de 40 palavras); detalhes adicionais ficam em evidence, sem repetir a mesma conclusão nem descrever todas as operações do cartão Aplicar. Não crie checklist de prioridades ou prazo de execução.
Use linguagem simples também em evidence.detail, review_items e hipóteses de projeção: nunca exponha nomes de campos, SQL, IDs internos, nomes de ferramentas, "embedding", "mediana anônima", "benchmark" ou "atribuição causal". Traduza configurações para seu efeito no restaurante (por exemplo, "o kit permite escolher só um hambúrguer"). source e entity_ids são referências internas; detail é texto visível ao dono. Comparações devem dizer "restaurantes parecidos no iMenu" e usar apenas números reais que ajudem a decidir. A interface apresenta uma única estimativa em R$ e % no topo, após o resumo, e cada proposta junto da oportunidade; não repita o cálculo no texto.
Justifique a prioridade pelo efeito comercial esperado, sem confundir certeza sobre um erro com certeza de aumento nas vendas. Uma seleção incompleta de kit é um problema operacional confirmado, mas não implica impacto alto na receita sem evidência. Vendas de combos demonstram demanda, não comprovam que a posição atual reduz vendas: trate a nova posição como uma hipótese. Separe correções independentes, como ocultar uma duplicata, quando elas exigirem decisões distintas.
Preserve nomes promocionais, como "Pague 4 leve 5", salvo evidência de que a oferta é incorreta e uma mudança justificada; prefira esclarecer quantidade e escolhas sem retirar o apelo comercial. Configurações que possam impedir compras, como frete ou horário incoerentes, merecem atenção proporcional ao efeito e devem ser sinalizadas claramente para revisão quando a operação real precisa ser confirmada.
As taxas de adesão e melhora usadas na projeção são hipóteses, não resultados observados. Escreva assumptions em um único parágrafo curto, explicando quais mudanças entram na estimativa, as hipóteses principais e quais ganhos não puderam ser calculados. Não repita a fórmula. Use números em português do Brasil: 10%, 0,6% e R$ 6,00.
`;

function validate(value: any, schema: Data): boolean {
  if (schema.type === "integer") return Number.isSafeInteger(value);
  if (schema.type === "string")
    return (
      typeof value === "string" && (!schema.enum || schema.enum.includes(value))
    );
  if (schema.type === "array")
    return (
      Array.isArray(value) && value.every((v) => validate(v, schema.items))
    );
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => k in schema.properties) &&
    schema.required.every((k: string) =>
      validate(value[k], schema.properties[k]),
    )
  );
}
export function makeReport(
  ctx: Data,
  cards: Data[],
  actions: Data[],
  run: string,
  value?: Data,
): Data {
  // Historical model responses and Batch checkpoints predate the optional estimates.
  if (value && !validate({ ai_revenue_estimates: [], ...value }, productReportFormat(ctx).schema))
    throw new SalesError("O formato da análise não foi concluído.");
  const targets: Data[] = ctx.product_review?.targets || [];
  const productReviews: Data[] = value?.product_reviews || [];
  if (value && targets.length) {
    const ids = new Set(productReviews.map((item) => item.item_id));
    if (productReviews.length !== targets.length || ids.size !== targets.length ||
        targets.some((item) => !ids.has(item.item_id)) ||
        productReviews.some((item) => PRODUCT_DIMENSIONS.some((d) => !item[d].note.trim())))
      throw new SalesError("A avaliação dos produtos mais vendidos não foi concluída.");
  }
  const allowed = new Set(actions.map((a) => a.id));
  const linked = new Set<string>();
  const link = (entry: Data, index: number) => ({
    ...entry,
    id: `${run}:${index}`,
    action_ids: entry.action_ids.filter((id: string) => {
      if (!allowed.has(id) || linked.has(id)) return false;
      linked.add(id);
      return true;
    }),
  });
  const priority: Record<string, number> = { high: 3, medium: 2, low: 1 };
  const opportunities = (value?.opportunities || [])
    .map(link)
    .sort(
      (a: Data, b: Data) =>
        priority[b.impact] - priority[a.impact] ||
        priority[b.confidence] - priority[a.confidence] ||
        priority[a.effort] - priority[b.effort] ||
        priority[a.risk] - priority[b.risk],
    );
  const reviewItems = (value?.review_items || []).map((v: Data, i: number) =>
    link(v, opportunities.length + i),
  );
  // Preserve every proposal made in this run even if synthesis was interrupted or omitted its ID.
  for (const a of actions.filter(
    (a) => a.run_id === run && !linked.has(a.id),
  )) {
    reviewItems.push({
      id: `${run}:action:${a.id}`,
      title: a.title,
      explanation: a.reason,
      evidence: [],
      action_ids: [a.id],
    });
  }
  const inspected = value?.inspection
    ? { ...value.inspection }
    : Object.fromEntries(
        DIMENSIONS.map((d) => [
          d,
          {
            status: "not_inspected",
            note: "Síntese não concluída; inspeção não confirmada.",
          },
        ]),
      );
  if (value) {
    if (
      ctx.image_review?.unavailable > 0 ||
      ctx.image_review?.not_reviewed > 0
    ) {
      const loaded = Number(ctx.image_review.loaded || 0),
        unavailable = Number(ctx.image_review.unavailable || 0),
        notReviewed = Number(ctx.image_review.not_reviewed || 0),
        details = [
          `${loaded} fotos revisadas visualmente`,
          unavailable ? `${unavailable} não puderam ser abertas` : "",
          notReviewed ? `${notReviewed} não foram revisadas visualmente` : "",
        ]
          .filter(Boolean)
          .join("; ");
      inspected.images = {
        status: unavailable > 0 || loaded === 0 ? "unavailable" : "inspected",
        note: `${details}. ${inspected.images.note}`,
      };
    }
    for (const [dimension, source] of [
      ["traffic", ctx.traffic],
      ["benchmark", ctx.peers],
      ["past_actions", ctx.measurement],
    ] as const) {
      if (source?.available === false)
        inspected[dimension] = {
          status: "unavailable",
          note: source.reason || "Dados indisponíveis nesta análise.",
        };
    }
  }
  const snapshot = (type: string, fallback: Data) =>
    cards.filter((c) => c.type === type).at(-1) || fallback;
  return {
    version: 1,
    status: value ? "complete" : "partial",
    headline: value?.headline || "Análise interrompida",
    summary:
      value?.summary ||
      "O relatório não foi concluído. As propostas preparadas foram preservadas para revisão. Você pode tentar uma nova análise.",
    inspection: inspected,
    opportunities,
    review_items: reviewItems,
    ...(targets.length ? {
      product_reviews: targets.flatMap((target) => {
        const review = productReviews.find((item) => item.item_id === target.item_id);
        if (!review) return [];
        return [{
          ...review,
          item_name: target.name,
          image_status: target.image_status,
          image: target.image_status === "loaded" ? review.image : {
            status: target.image_status === "missing" ? "needs_confirmation" : "unavailable",
            note: target.image_status === "missing"
              ? "Não há foto cadastrada. É preciso uma referência real da porção para melhorar a imagem."
              : "Esta foto não foi aberta; sua qualidade e composição não foram avaliadas visualmente.",
          },
          action_ids: review.action_ids.filter((id: string) => allowed.has(id)),
        }];
      }),
    } : {}),
    coverage: {
      ...ctx.coverage,
      ...(targets.length ? { product_reviews: {
        expected: targets.length,
        assessed: productReviews.length,
        complete: !!value && productReviews.length === targets.length,
      } } : {}),
      dimensions: Object.fromEntries(
        DIMENSIONS.map((d) => [d, inspected[d].status]),
      ),
    },
    benchmark_snapshot: snapshot("benchmark", { available: false }),
    measurement_snapshot: snapshot("measurement", { available: false }),
    potential_estimate: snapshot("potential", {
      available: false,
      reason: "Não foi calculada uma projeção nesta análise.",
    }),
    traffic_snapshot: ctx.traffic || { available: false },
    sales_snapshot: ctx.sales || null,
    period: { start: ctx.sales?.start || null, end: ctx.sales?.end || null },
    generated_at: new Date().toISOString(),
  };
}
