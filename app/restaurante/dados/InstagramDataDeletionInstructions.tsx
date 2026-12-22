export const SUPPORT_WHATSAPP = "https://wa.me/5519997235394";
export const SUPPORT_PHONE = "+55 19 99723-5394";
export const SUPPORT_EMAIL = "suporte@imenuapp.com.br";

export default function InstagramDataDeletionInstructions() {
    return (
        <>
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
        </>
    );
}
