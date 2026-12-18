// Curated common Brazilian name spellings, normalized for local lookups.
// An unfamiliar name can safely receive the standard greeting.
export const SUPPORT_GIVEN_NAMES = new Set(`
    abel abelardo abilio abraao adailton adalberto adalton adam adao adelia adelino adelaide
    ademar ademilson adenir adilson adriana adriane adriano afonso agata agnaldo agnes agostinho
    ailton alan alana alane alberto alcides aldair aldenir alessandra alessandro alex alexandre alexia
    alice alicia aline alisson allan almir alvaro amanda amelia ana anabela anais ananda andersen
    anderson andre andrea andreia andressa andreza angela angelica angelo anita anna antonia antonio
    aparecida arlete arlindo arnaldo arthur artur assis atila augusto augusta aurea aurora ayla
    barbara beatriz benedita benedito benicio benjamin bento berenice bernardo bianca brenda breno
    brian bruna bruno
    caetano caio camila camile carina carla carlos carmelita carmen carolina caroline cassia cassiano
    cassio catarina cecilia celia celina celso cesar charles charlotte christian christiane cibele
    ciro clara clarice clarissa claudia claudiane claudinei claudio cleber cleiton cleonice cleusa
    conceicao constancia cristian cristiana cristiane cristiano cristina
    daiane dagmar daiana dalila damiao daniel daniela daniele danielle danilo davi david dayane
    debora denilson denise deolinda diego diogo dionisio dirce divanir dolores domingos douglas
    duarte dylan
    ederson edgar edimar edilene edilson edina edinaldo edineia edinei edite edivaldo
    edmar edmundo edna ednei edson eduarda eduardo edvaldo edvan edvane elaine elba eleonora eliane
    elias eliete elinaldo elis elisa elisabete elizabeth elizabete eloa eloisa elsa
    elton elza emanuel emanuela emanuelle emerson emilia emilio emilly emily enilda enrico enzo erica
    erick erika erik erique erivelton ernesto esmeralda ester esther eugenia eugenio eulalia eva
    evelin eveline evelyn everaldo everton evandro ezequiel
    fabiana fabiane fabiano fabio fabricia fabricio fatima felipe fernanda fernando filipe flavia
    flavio florinda franciele francielly francine francisca francisco frederico
    gabriel gabriela gabriella gabrielly geane gean genilson genival geralda geraldo gerusa giovana
    giovanna giovani giovanni giselle gisele gloria graziela guilherme gustavo
    heber heitor helena helio heloisa henrique heraldo herbert hercules hernani hilda hugo humberto
    iago iara iasmin igor ines ingrid iracema iran irene irineu iris isabel isabela isabella
    isabele isadora isaac isaque isis ismael israel italo ivan ivana ivone
    jacira jacqueline jaime janaina jandira jane janete janice jardel jasmine jaqueline
    jean jeane jefferson jeison jelson jenifer jennifer jeremias jessica jesus jhon jhonatan joana
    joaquim joao jociara jociane joel joelma john jonas jonatan jonatas jonathan jorge jose joseane
    josefa josefina joselia joselito josiane josias josue joyce juan julia juliana juliane juliano
    julieta julio junior jussara
    karen karina karine karla karoline katia kaua kauan kaue kaylane kayla keila kelly kennedy
    kevin kim kleber kleiton kristian
    lais lana lara larissa laryssa laura laurinda lavinia lea leandro lena leonardo leonidas
    leonora leticia levi lia lidia ligia lilian liliane lina livia livian luana luanna luan
    loren lorenzo lorena lourdes lourival lucca lucas luciana luciane luciano lucia luciene
    lucilia lucimar lucineia lucio ludmila luigi luis luisa luiz luiza luna luzia
    magali magda maicon maikon maira maite malvina manuela manoel manuel mara marcela marcella
    marcelo marcia marciane marcio marcos margarete margarida maria mariana mariane marianne
    marilda marilene marilsa marilza marina marineide marinete mario marisa maristela marlene
    marli marta martina mary mateus matheus matias matilde mauricio mauro max mayara maycon mayra
    melissa mia micael michael michela michele michelle miguel milena mirian miriam moacir moises monica
    murilo
    nadia naiara naiane nancy natalia natalie natanael natan nathalia nathalie nathaly nathanael
    nathany nayara neide nelma nelson neuza newton nicole nicolas nilce nilson nilton noelia noemi
    norberto norma
    odair odete olavo olga olivia olimpio onofre orlando oscar osmar osvaldo otavio otoniel
    pablo paloma pamela patricia patrick paula paulina paulo pedro pietra pietro poliana priscila
    priscilla
    raissa rafael rafaela rafaella raiane raimunda raimundo ramon raphael raquel ravi rayane
    rebeca rebecca regiane regina reginaldo reinaldo renan renata renato renee ricardo rita robson
    roberta roberto rodrigo roger rogerio roland romario romeu ronaldo roni rosa rosana rosangela
    rose roseli rosemari rosemary rosemeire rosi rosilene rosimar rubens rute ruth ryan
    sabrina samanta samantha samara samira samuel sandra sarah sara saulo sebastiana sebastiao
    sergio sheila shirley sidnei sidney silas silvana silvane silvia silvio simao simone socorro
    sofia sophia stela stella sueli suellen suzane suzana
    tabata taina tainara tais talita tamara tania tatiana tatiane tayana tayla telma teresa
    tereza thais thales thalita thamires thiago thomas tiago timoteo tomas tulio
    valdemar valdir valdirene valeria valmir valter vanderlei vanessa vania vera veronica vicente
    victor victoria vinicius violeta virginia vitor vitoria vivian viviane vladimir
    wagner waldemar wallace walter wanderley washington wellington wesley william wilma wilson
    yasmin yasmim yohana yuri zelia zilda
`.trim().split(/\s+/));

// Require recognizable name components on multi-word profiles as well, so a
// business that starts with a person's first name can still be left unnamed.
export const SUPPORT_FAMILY_NAMES = new Set(`
    abreu aguiar albuquerque alencar almeida alves amaral amorim andrade antunes araujo assuncao
    avelar avila azambuja azevedo barbosa barcellos barros barreto batista becker beltrao benites
    bernardes bittencourt bomfim bonfim borges braga brandao brito bueno cabral caetano caldeira
    camargo campos candido cardoso carneiro carvalho castilho castro cavalcanti chaves coelho
    conceicao cordeiro correa correia costa coutinho couto cruz cunha dantas dias diniz domingues
    domingos duarte dutra evangelista faria farias fernandes ferreira figueiredo flores fonseca
    fontes fragoso franco freire freitas furtado gadelha galvao garcia gomes goncalves goulart
    guedes guerra guimaraes henriques holanda iorio jesus jordao leite lemos lima lins lopes
    lorenzi loureiro lousada loyola macedo machado madeira magalhaes maia malheiros malta martins
    mascarenhas matos medeiros meireles mello melo mendes mendonca menezes mesquita miranda modesto
    monteiro montenegro moraes morais moreira moreno mota muller nascimento navarro nazario
    neves nogueira noronha novaes nunes oliveira otoni pacheco paes paiva palhares pereira perez
    pessanha pessoa pimentel pinheiro pinto pontes porto prado queiroga queiroz quintana ramos
    rebelo rego reis resende rezende ribeiro rios rocha rodrigues rosa rossato rossetti salles
    salgado salgueiro sales samara sampaio santana santiago santos saraiva schmidt seabra sena
    siqueira silva silveira simoes soares sodre sousa souza spinola tavares teixeira telles
    terra toledo torres trindade valadares valente varela vargas vasconcelos vaz veiga veloso
    viana vicente vieira vilela villar xavier zanetti
`.trim().split(/\s+/));
