import Link from "next/link";
import { faPalette } from "@fortawesome/free-solid-svg-icons";

import BlogArticle, { BlogCallout, BlogSection, BlogSteps } from "@/components/common/blog/BlogArticle";
import { createBlogArticleMetadata, getBlogArticle } from "@/lib/seo/blogArticles";

const article = getBlogArticle("como-personalizar-cores-cardapio-digital")!;
export const metadata = createBlogArticleMetadata(article);

const sections = [
    { id: "escolher-cores", label: "Como escolher a cor de destaque" },
    { id: "tema-e-contraste", label: "Como conferir tema e contraste" },
    { id: "personalizar-no-imenu", label: "Como personalizar no iMenu" },
    { id: "perguntas-frequentes", label: "Perguntas frequentes" },
];

const faq = [
    {
        question: "Posso usar as cores da minha marca no cardápio digital?",
        answer: "Sim. Com o iMenu Plus ativo, escolha uma cor da paleta ou selecione uma cor personalizada em Loja, na seção Personalize seu cardápio.",
    },
    {
        question: "A cor de destaque funciona no tema escuro?",
        answer: "Sim. O iMenu aplica a cor de destaque nos temas claro e escuro. Confira a prévia no tema escolhido para avaliar a leitura antes de compartilhar o link.",
    },
    {
        question: "Onde encontro a personalização do cardápio no iMenu?",
        answer: "Abra Loja e procure a seção Personalize seu cardápio. A tela reúne o tema, a cor de destaque e a prévia do cardápio.",
    },
];

export default function ComoPersonalizarCoresCardapioDigitalPage() {
    return (
        <BlogArticle
            article={article}
            icon={faPalette}
            takeaways={[
                "Como usar uma cor da marca para destacar ações do cardápio",
                "O que conferir na versão clara ou escura pelo celular",
                "Onde ajustar o tema, escolher a cor e conferir a prévia no iMenu",
            ]}
            sections={sections}
            faq={faq}
            relatedSlugs={["como-montar-cardapio-delivery", "cardapio-digital-com-fotos-e-videos", "imenu-plus"]}
            ctaTitle="Crie seu cardápio digital com o iMenu"
        >
            <BlogSection id="escolher-cores" title="Como escolher as cores do cardápio digital">
                <p>
                    Comece por uma cor reconhecível da sua marca e use-a como destaque para facilitar a navegação.
                    No iMenu, você pode combinar essa cor com um tema claro ou escuro e conferir o resultado na prévia.
                    A personalização de tema e cor de destaque faz parte do iMenu Plus.
                </p>
                <p>
                    Uma hamburgueria que usa preto e laranja no letreiro pode testar o laranja nos botões
                    sobre um fundo escuro. Uma confeitaria com identidade em rosa claro pode escolher um
                    tom de rosa mais intenso para os destaques e manter o tema claro. Em ambos os casos,
                    use as fotos e os nomes dos produtos para deixar o cardápio fácil de percorrer.
                </p>
            </BlogSection>
            <BlogSection id="tema-e-contraste" title="Tema claro ou escuro: confira como o cliente vai ler">
                <p>
                    Olhe primeiro para os nomes, os preços e a ação que leva à sacola. Se algum deles
                    estiver difícil de ver, experimente um tom mais claro ou mais escuro e compare na prévia.
                    Fotos de pratos claros, como sobremesas, também podem ganhar ou perder destaque conforme o fundo.
                </p>
                <BlogCallout title="Confira no celular" variant="tip">
                    Abra o link público e procure um produto, leia o preço e localize o botão para adicioná-lo à sacola.
                    Faça essa checagem com brilho normal e na iluminação em que seus clientes costumam usar o celular.
                </BlogCallout>
            </BlogSection>
            <BlogSection id="personalizar-no-imenu" title="Como mudar o tema e a cor do cardápio no iMenu">
                <BlogSteps items={[
                    { title: "Abra a página Loja", description: "No painel, abra Loja e encontre Personalize seu cardápio." },
                    { title: "Escolha o tema", description: "Selecione claro ou escuro e observe a prévia." },
                    { title: "Escolha a cor de destaque", description: "Use uma opção da paleta ou abra o seletor para escolher uma cor personalizada." },
                    { title: "Confira o cardápio publicado", description: "Depois de salvar a escolha, abra o link em um celular e examine os preços, os botões e a sacola." },
                ]} />
                <p>
                    Para preparar as categorias e descrições antes de divulgar o link, veja também
                    o <Link href="/blog/como-montar-cardapio-delivery">guia de como montar um cardápio para delivery</Link>.
                </p>
            </BlogSection>
        </BlogArticle>
    );
}
