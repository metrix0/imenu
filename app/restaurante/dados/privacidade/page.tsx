"use client";

export default function PrivacidadePage() {
    return (
        <div className="max-w-3xl mx-auto p-8">
            <h1 className="text-3xl font-bold mb-4">
                Política de Privacidade – iMenu
            </h1>
            <p>Última atualização: {new Date().toLocaleDateString("pt-BR")}</p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                1. Dados que Coletamos
            </h2>
            <p>
                Coletamos dados de restaurantes (nome, email, telefone, senha e dados
                do cardápio), dados de clientes (nome, telefone, endereço e pedido) e
                dados automáticos como IP, cookies e analytics.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                2. Uso dos Dados
            </h2>
            <p>
                Utilizamos os dados para operação da plataforma, processamento de
                pedidos, análises internas e cumprimento de obrigações legais.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                3. Pagamentos
            </h2>
            <p>
                Pagamentos são processados pelo Mercado Pago. O iMenu não armazena
                dados financeiros e não é responsável por reembolsos.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                4. Compartilhamento
            </h2>
            <p>
                Dados podem ser compartilhados com restaurantes, provedores de
                hospedagem, serviços de análise e processadores de pagamento.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                5. Direitos do Titular (LGPD)
            </h2>
            <p>
                Você pode solicitar acesso, correção, exclusão, revogação e outras
                garantias da LGPD pelo email suporte.imenu.app@gmail.com.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                6. Segurança
            </h2>
            <p>
                Empregamos criptografia, HTTPS e controles internos de acesso para
                proteger informações.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                7. Armazenamento
            </h2>
            <p>
                Os dados são mantidos enquanto a conta estiver ativa ou quando exigido
                por lei.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                8. Alterações
            </h2>
            <p>Esta política pode ser atualizada periodicamente.</p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                9. Integração com o Instagram
            </h2>
            <p>
                Quando um restaurante autoriza a integração com o Instagram, o
                iMenu recebe dados da Meta, como identificadores e nome de usuário
                da conta profissional, identificadores e nomes de participantes,
                mensagens diretas, anexos e informações de envio e leitura. O iMenu
                armazena também o token de acesso da integração de forma criptografada.
            </p>
            <p className="mt-2">
                Usamos esses dados para vincular a conta profissional, exibir as
                conversas na área Conversas do restaurante e permitir que sua equipe
                responda às mensagens. As respostas são encaminhadas ao Instagram
                pela API da Meta. Os dados das conversas ficam restritos ao
                restaurante autorizado e aos serviços necessários à operação da plataforma.
            </p>
            <p className="mt-2">
                O histórico de mensagens é mantido por até 60 dias e os arquivos de
                mídia recebidos por até 3 dias. Ao desconectar a conta em Conversas,
                o iMenu remove o vínculo e o token de acesso. O histórico já recebido
                permanece sujeito ao prazo de retenção ou à solicitação de exclusão.
            </p>

            <h2 id="exclusao-de-dados" className="text-2xl font-semibold mt-6 mb-2">
                10. Exclusão de Dados do Instagram
            </h2>
            <p>
                Se você é responsável pelo restaurante, acesse o painel do iMenu,
                abra Conversas, selecione Instagram e escolha Desconectar para
                interromper a integração. Você também pode revogar o acesso do
                iMenu nas configurações de integrações da Meta.
            </p>
            <p className="mt-2">
                Restaurantes e participantes de conversas podem solicitar a exclusão
                dos seus dados do Instagram armazenados no iMenu enviando um email
                com o assunto “Exclusão de dados do Instagram” para{" "}
                <a className="underline" href="mailto:suporte.imenu.app@gmail.com">
                    suporte.imenu.app@gmail.com
                </a>
                . Informe o nome de usuário do Instagram e, se for responsável pelo
                restaurante, o email de cadastro no iMenu. Poderemos solicitar
                informações adicionais para confirmar a identidade e localizar os dados.
            </p>
            <p className="mt-2">
                Após a verificação, atenderemos à solicitação de exclusão dos dados
                identificados, observadas as obrigações legais aplicáveis, e
                comunicaremos o resultado ao solicitante por email. A exclusão no
                iMenu não exclui automaticamente as mensagens armazenadas no Instagram.
            </p>
        </div>
    );
}
