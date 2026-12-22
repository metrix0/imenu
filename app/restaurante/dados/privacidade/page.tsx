"use client";

const SUPPORT_WHATSAPP = "https://wa.me/5519997235394";
const SUPPORT_PHONE = "+55 19 99723-5394";
const SUPPORT_EMAIL = "suporte@imenuapp.com.br";

export default function PrivacidadePage() {
    return (
        <div className="max-w-3xl mx-auto p-8">
            <h1 className="text-3xl font-bold mb-4">
                Política de Privacidade – iMenu
            </h1>
            <p>Última atualização: 22 de dezembro de 2026</p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                1. Dados que Coletamos
            </h2>
            <p>
                Coletamos dados de cadastro e autenticação dos restaurantes, como nome,
                e-mail, telefone e dados do cardápio, além de dados de pagamento e
                repasse, como chaves Pix. Também coletamos dados de clientes (nome,
                telefone, endereço e pedido), mensagens e anexos nos recursos de
                atendimento, e dados de navegação, como endereço IP, cookies e eventos de uso.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                2. Uso dos Dados
            </h2>
            <p>
                Utilizamos os dados para operação da plataforma, processamento de
                pedidos, pagamentos e repasses, atendimento, análises internas,
                segurança, recursos de inteligência artificial quando utilizados e
                cumprimento de obrigações legais.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                3. Pagamentos
            </h2>
            <p>
                Pagamentos online são processados por provedores parceiros, como
                Mercado Pago, Asaas e PayZu, conforme a operação. O iMenu mantém
                registros necessários para acompanhar pagamentos, repasses e reembolsos,
                incluindo valores, status, referências de transações e chaves Pix
                cadastradas. O iMenu não armazena dados completos de cartão.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                4. Compartilhamento
            </h2>
            <p>
                Dados podem ser compartilhados com restaurantes, provedores de
                hospedagem, serviços de análise, provedores de inteligência artificial
                e processadores de pagamento, conforme os recursos utilizados. Quando
                uma integração é autorizada, os dados necessários ao seu funcionamento
                também são tratados pelo provedor da integração, como a Meta.
            </p>

            <h2 className="text-2xl font-semibold mt-6 mb-2">
                5. Direitos do Titular (LGPD)
            </h2>
            <p>
                Você pode solicitar acesso, correção, exclusão, revogação do consentimento
                e exercer os demais direitos previstos na LGPD pelo WhatsApp do suporte{" "}
                <a className="underline" href={SUPPORT_WHATSAPP} target="_blank" rel="noopener noreferrer">
                    {SUPPORT_PHONE}
                </a>
                . Como canal alternativo, utilize o e-mail{" "}
                <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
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
                Os dados são mantidos pelo tempo necessário às finalidades descritas
                nesta política, conforme os prazos aplicáveis a cada tipo de dado,
                inclusive os prazos específicos das conversas, e pelo período exigido
                para o cumprimento de obrigações legais.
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
                iMenu recebe dados da Meta, como identificadores da empresa e da conta
                profissional, nome de usuário, identificadores e nomes de participantes,
                mensagens diretas, anexos e horários das mensagens. O iMenu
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
                O histórico de mensagens fica disponível por até 60 dias e os arquivos
                de mídia recebidos por até 3 dias. Os dados fora desses prazos são removidos por
                rotinas periódicas de limpeza. Ao desconectar a conta em Conversas,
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
                dos seus dados do Instagram armazenados no iMenu pelo WhatsApp do suporte{" "}
                <a className="underline" href={`${SUPPORT_WHATSAPP}?text=${encodeURIComponent("Exclusão de dados do Instagram")}`} target="_blank" rel="noopener noreferrer">
                    {SUPPORT_PHONE}
                </a>
                . Como alternativa, envie um e-mail para{" "}
                <a className="underline" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Exclusão de dados do Instagram")}`}>
                    {SUPPORT_EMAIL}
                </a>
                . Informe que deseja solicitar a exclusão de dados do Instagram, o seu
                nome de usuário do Instagram e, se for responsável pelo
                restaurante, o e-mail de cadastro no iMenu. Poderemos solicitar
                informações adicionais para confirmar a identidade e localizar os dados.
                Nunca envie senhas ou códigos de acesso.
            </p>
            <p className="mt-2">
                Após a verificação, atenderemos à solicitação de exclusão dos dados
                identificados, observadas as obrigações legais aplicáveis, e
                comunicaremos o resultado ao solicitante pelo canal de atendimento utilizado.
                A exclusão no iMenu não exclui automaticamente as mensagens armazenadas no Instagram.
            </p>
        </div>
    );
}
