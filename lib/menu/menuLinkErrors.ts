export const menuLinkErrors = {
    invalid_link_input: {
        title: "Link inválido",
        message: "Informe apenas um link público de cardápio, sem anexar arquivos na mesma análise.",
        status: 400,
    },
    invalid_link_url: {
        title: "Endereço inválido",
        message: "O endereço informado não é um link público válido. Copie o endereço completo do cardápio no navegador.",
        status: 400,
    },
    invalid_link_length: {
        title: "Link muito longo",
        message: "O endereço contém mais de 2.048 caracteres. Copie o link direto do cardápio ou envie fotos ou PDF.",
        status: 400,
    },
    link_unreachable: {
        title: "Site inacessível",
        message: "Não conseguimos estabelecer uma conexão com o site do cardápio. Confira se o link abre no navegador e tente novamente, ou envie fotos ou PDF.",
        status: 422,
    },
    link_timeout: {
        title: "Site demorou para responder",
        message: "O site do cardápio não enviou uma resposta a tempo. Aguarde e tente novamente, ou envie fotos ou PDF.",
        status: 422,
    },
    link_too_large: {
        title: "Página muito grande",
        message: "O conteúdo da página ultrapassou o tamanho que conseguimos ler. Envie fotos ou PDF do cardápio.",
        status: 422,
    },
    link_unreadable: {
        title: "Conteúdo ilegível",
        message: "O site enviou uma resposta que não conseguimos ler. Abra o cardápio no navegador e envie fotos ou PDF.",
        status: 422,
    },
    link_blocked: {
        title: "Leitura bloqueada pelo site",
        message: "O site recusou o acesso do scanner. Mesmo que o cardápio abra no navegador, precisamos de fotos ou PDF para importar os produtos.",
        status: 422,
    },
    link_unavailable: {
        title: "Página indisponível",
        message: "O endereço retornou uma página indisponível em vez do cardápio. Confira se o link está correto ou envie fotos ou PDF.",
        status: 422,
    },
    link_unsupported_content: {
        title: "Link não abre uma página",
        message: "O endereço retorna um arquivo ou um formato de conteúdo que o scanner de links não consegue ler. Se for uma imagem ou PDF, baixe o arquivo e envie aqui.",
        status: 422,
    },
    link_render_failed: {
        title: "Cardápio não carregou",
        message: "Conseguimos acessar o endereço, mas o conteúdo do cardápio não carregou para o scanner. Tente novamente ou envie fotos ou PDF.",
        status: 422,
    },
    link_shortener_failed: {
        title: "Link encurtado não abriu",
        message: "O endereço abre um encurtador, mas o scanner não chegou à página do cardápio. Copie o endereço completo que aparece após abrir o link.",
        status: 422,
    },
    link_redirect_loop: {
        title: "Link não chegou ao cardápio",
        message: "O endereço redirecionou várias vezes sem abrir uma página de cardápio. Copie o link direto ou envie fotos ou PDF.",
        status: 422,
    },
    link_reader_unavailable: {
        title: "Cardápio não carregou",
        message: "O scanner tentou abrir o endereço e uma leitura alternativa, mas não recebeu uma página de cardápio legível. Abra o cardápio no navegador e envie fotos ou PDF.",
        status: 422,
    },
    link_reader_no_products: {
        title: "Nenhum produto encontrado",
        message: "A página que recebemos do site não continha uma lista legível de produtos com preços. Abra o cardápio e envie capturas de tela ou PDF.",
        status: 422,
    },
    link_anota_unreadable: {
        title: "Cardápio do Anota AI não carregou",
        message: "Não recebemos uma página de cardápio do Anota AI que pudéssemos ler. Abra o cardápio no navegador e envie fotos ou PDF.",
        status: 422,
    },
    link_anota_no_products: {
        title: "Nenhum produto encontrado",
        message: "Ao abrir o link, recebemos uma página do Anota AI sem uma lista de produtos com preços. Abra o cardápio e envie capturas de tela ou PDF.",
        status: 422,
    },
    link_no_content: {
        title: "Página sem conteúdo de cardápio",
        message: "A página abriu, mas recebemos pouco ou nenhum texto para identificar produtos e preços. Abra o cardápio e envie capturas de tela ou PDF.",
        status: 422,
    },
    no_products: {
        title: "Nenhum produto encontrado",
        message: "A página foi lida, mas a análise não encontrou produtos com preços para importar. Confira se o link abre o cardápio completo ou envie fotos ou PDF.",
        status: 422,
    },
} as const;

export type MenuLinkErrorCode = keyof typeof menuLinkErrors;

export function getMenuLinkError(code: string | null | undefined) {
    if (!code || !Object.prototype.hasOwnProperty.call(menuLinkErrors, code)) return undefined;
    return menuLinkErrors[code as MenuLinkErrorCode];
}

export class MenuLinkError extends Error {
    readonly status: number;

    constructor(readonly code: MenuLinkErrorCode) {
        const error = menuLinkErrors[code];
        super(error.message);
        this.name = "MenuLinkError";
        this.status = error.status;
    }
}

// Reuse completed failures caused by the content returned by an identical link.
// Network errors and other potentially temporary failures can be retried immediately.
export const reusableMenuLinkErrors: readonly MenuLinkErrorCode[] = [
    "link_anota_no_products",
    "link_reader_no_products",
    "link_no_content",
    "link_unsupported_content",
    "no_products",
];
