import Image from "next/image";
import Link from "next/link";
import { faWandMagicSparkles } from "@fortawesome/free-solid-svg-icons";
import BlogArticle, { BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { FreeMenuSignupLink } from "@/components/landing/FreeMenuHero";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";
import MenuImportGuide from "./MenuImportGuide";

const article = getBlogArticle("criar-cardapio-com-ia")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "scanner", label: "Escanear cardápio" },
    { id: "passo-a-passo", label: "Como importar" },
    { id: "assistente", label: "Assistente IA" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Posso criar um cardápio com IA grátis?",
        answer: "Sim. Você pode escanear o cardápio e ver a prévia sem cadastro. Para revisar, salvar e compartilhar o link do cardápio, crie uma conta grátis no iMenu.",
    },
    {
        question: "Como importar meu cardápio do iFood?",
        answer: "O iFood bloqueia a leitura automática do link. Tire capturas de tela com os produtos e preços visíveis e envie as imagens ao scanner.",
    },
    {
        question: "A IA também importa as fotos dos pratos?",
        answer: "A prévia desta página mostra os dados dos produtos. Para aproveitar também as fotos, entre no painel e abra Cardápio, Inteligência Artificial e Scanear cardápio. Confira os recortes antes de salvar.",
    },
];

export default function CriarCardapioComIaPage() {
    return (
        <BlogArticle
            article={article}
            icon={faWandMagicSparkles}
            heroMedia={
                <MenuImportGuide>
                    <FreeMenuSignupLink className="w-full !px-2 text-sm !transition-none">
                        Criar conta grátis e salvar
                    </FreeMenuSignupLink>
                </MenuImportGuide>
            }
            guideLabel="Scanner grátis de cardápio"
            sections={sections}
            faq={faq}
            relatedSlugs={["assistente-ia-para-restaurante", "como-montar-cardapio-delivery", "cardapio-vitrine"]}
            ctaTitle="Publique seu cardápio e receba pedidos pelo link"
            ctaAction={<div data-seo-signup="final" className="mt-7"><FreeMenuSignupLink>Criar cardápio grátis</FreeMenuSignupLink></div>}
        >
            <BlogSection id="passo-a-passo" title="Como importar seu cardápio em 3 passos">
                <BlogSteps items={[
                    { title: "Envie o cardápio", description: <>No <a href="#scanner" className="font-semibold text-[#b63500] underline">scanner acima</a>, use fotos de frente, o PDF original ou um link que abra sem login.</> },
                    { title: "Confira os preços", description: "Compare cada tamanho com o original. Se o açaí de 300 ml custa R$ 15 e o de 500 ml custa R$ 21, confira os dois valores." },
                    { title: "Revise e salve", description: "Crie a conta nesta mesma aba. Na etapa Cardápio, ajuste nomes, categorias e preços antes de salvar. Depois, abra o link no celular e teste um pedido." },
                ]} />
            </BlogSection>

            <BlogSection id="assistente" title="Como melhorar as descrições com o Assistente IA">
                <div className="grid items-center gap-6 md:grid-cols-[1fr_300px]">
                    <div className="space-y-4">
                        <p>Depois da importação, abra o <Link href="/blog/assistente-ia-para-restaurante" className="font-semibold text-[#b63500] underline">Assistente IA</Link> e peça uma mudança específica.</p>
                        <blockquote className="border-l-4 border-orange-300 pl-4 font-semibold text-gray-950">
                            “Melhore a descrição do hambúrguer de costela sem mudar os ingredientes nem o preço.”
                        </blockquote>
                        <p>Confira a sugestão e toque em <strong>Aplicar</strong> se estiver correta. A primeira alteração pelo Assistente é grátis por restaurante. As próximas exigem iMenu Plus.</p>
                    </div>
                    <Image src="/images/IAPlus.png" alt="Exemplo do Assistente IA sugerindo uma descrição e uma foto de hambúrguer para aprovação" width={1602} height={1823} sizes="(max-width: 360px) 88vw, 300px" className="mx-auto h-auto w-full max-w-[300px] rounded-2xl" />
                </div>
            </BlogSection>
        </BlogArticle>
    );
}
