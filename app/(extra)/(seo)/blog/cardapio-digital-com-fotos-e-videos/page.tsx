import Link from "next/link";
import { faFilm } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, {
    BlogChecklist,
    BlogSection,
    BlogSteps,
} from "@/components/common/blog/BlogArticle";
import { MAX_MENU_VIDEO_MB } from "@/lib/menu/itemMedia";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("cardapio-digital-com-fotos-e-videos")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "como-montar", label: "Como montar a galeria do prato" },
    { id: "como-adicionar", label: "Como adicionar fotos e vídeo no iMenu" },
    { id: "como-gravar", label: "Roteiro de 15 segundos" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Posso colocar várias fotos no mesmo produto do cardápio?",
        answer: "Sim. Com iMenu Plus, você pode adicionar até três fotos por produto ou usar uma das posições extras para um vídeo. A primeira foto é gratuita.",
    },
    {
        question: "Posso trocar a foto principal depois?",
        answer: "Sim. Em Configurações do item, na seção Fotos e Vídeo, você pode trocar a capa. Se tiver Plus, pode reorganizar as fotos da galeria.",
    },
    {
        question: "Qual é o limite de duração do vídeo do cardápio?",
        answer: `Cada item pode ter um vídeo de até 30 segundos e ${MAX_MENU_VIDEO_MB} MB. Adicione a foto principal antes de enviar o vídeo.`,
    },
    {
        question: "O que acontece com a galeria de fotos e vídeo se o Plus vencer?",
        answer: "A foto principal continua visível. A galeria fica salva e volta a aparecer quando o iMenu Plus estiver ativo.",
    },
];

export default function CardapioDigitalComFotosEVideosPage() {
    return (
        <BlogArticle
            article={article}
            icon={faFilm}
            takeaways={[
                "Um critério para escolher a foto de capa",
                "Um roteiro de 15 segundos para gravar o prato",
                "Um passo a passo para montar a galeria no iMenu",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["como-montar-cardapio-delivery", "criar-cardapio-com-ia", "imenu-plus"]}
            signup={{ label: "Criar cardápio grátis", shortcut: { id: "como-gravar", label: "Ver roteiro de 15 s" } }}
            ctaTitle="Comece pela foto de capa de cada prato"
        >
            <BlogSection id="como-montar" title="O que mostrar em cada foto de um cardápio digital">
                <p>
                    A primeira foto é a capa do produto. Mostre a porção que o cliente recebe, com
                    o prato inteiro em destaque. Use outros ângulos para responder perguntas que a capa
                    deixa em aberto. Uma foto lateral mostra a altura de um hambúrguer. Uma foto
                    da fatia mostra o recheio do bolo. Uma foto do combo aberto mostra quais
                    acompanhamentos chegam junto.
                </p>
                <p>
                    Reserve o vídeo para algo que fica mais claro em movimento, como o corte de
                    uma pizza ou o ponto de um brigadeiro de colher. A descrição do produto
                    continua sendo o lugar para informar ingredientes, tamanho e o que está incluído.
                </p>
            </BlogSection>

            <BlogSection id="como-adicionar" title="Como colocar fotos e vídeo no cardápio do iMenu">
                <BlogSteps items={[
                    { title: "Abra as configurações do item", description: "No painel Cardápio, encontre o produto e abra Configurações do item." },
                    { title: "Envie a foto principal", description: "Em Fotos e Vídeo, adicione a imagem na primeira posição. Ela fica como capa e é gratuita." },
                    { title: "Monte a galeria", description: "Com iMenu Plus ativo, preencha as posições extras com fotos ou um vídeo. Cada item comporta até três mídias no total." },
                    { title: "Confira o cardápio publicado", description: "Abra o produto pelo link do cardápio para conferir o enquadramento das fotos e a reprodução do vídeo no celular." },
                ]} />
                <p>
                    Com o <Link href="/blog/imenu-plus" className="font-semibold text-brand underline">iMenu Plus</Link>,
                    cada produto aceita um vídeo de até 30 segundos e {MAX_MENU_VIDEO_MB} MB.
                    Use a primeira posição para a foto de capa e uma das outras duas para o vídeo.
                </p>
            </BlogSection>

            <BlogSection id="como-gravar" title="Como gravar um vídeo de 15 segundos para o cardápio">
                <p>
                    Para um hambúrguer, use a foto principal para mostrar a porção completa e o
                    vídeo para revelar o recheio. Apoie o celular perto de uma janela e grave
                    três trechos curtos com o mesmo prato.
                </p>
                <BlogSteps items={[
                    { title: "0 a 4 segundos · Mostre o pedido inteiro", description: "Enquadre o sanduíche e só os acompanhamentos incluídos no preço. Deixe a bebida de fora se for cobrada à parte." },
                    { title: "4 a 10 segundos · Mostre o corte", description: "Separe as metades devagar para mostrar a espessura da carne e as camadas do recheio." },
                    { title: "10 a 15 segundos · Mostre a altura", description: "Aproxime uma metade da câmera e mantenha o corte visível por alguns segundos. Confira o resultado na tela do celular." },
                ]} />
                <p>
                    Para uma <Link href="/blog/sistema-de-encomendas-online" className="font-semibold text-brand underline">confeitaria que trabalha com encomendas</Link>,
                    repita a sequência com o bolo inteiro, o corte e a fatia. Se usar só uma foto,
                    escolha o ângulo que melhor mostra o tamanho da porção vendida.
                </p>
                <BlogChecklist items={[
                    "Use luz difusa e um fundo que contraste com a comida",
                    "Mostre a porção e os acompanhamentos que fazem parte do preço",
                    "Enquadre os detalhes mais importantes no centro",
                    "Reproduza o vídeo no celular e confira se ele faz sentido mesmo sem áudio",
                ]} />
            </BlogSection>
        </BlogArticle>
    );
}
