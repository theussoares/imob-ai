<script setup lang="ts">
import { canalDoTitular } from '~~/shared/utils/canal-titular'
import { LEAD_RETENCAO_MESES } from '~~/shared/models/lead'
import { DIAS_FORA_DO_AR, DIAS_NO_AR, RETENCAO_EVENTOS_DIAS } from '~~/shared/models/classificados'
import { CONSULTA_RETENCAO_MESES } from '~~/shared/models/consulta'
import {
  PORTAL_ACESSO_DIAS_APOS_FIM,
  PORTAL_AVISO_FIM_ACESSO_DIAS,
  PORTAL_RETENCAO_ANOS,
} from '~~/shared/models/portal'
/**
 * Política de privacidade do site da imobiliária: o site público e a Área do
 * Cliente.
 *
 * Publicada em 25/09: está em `STATIC_FOOTER_PAGES` como `obrigatoria`, então
 * aparece no rodapé de TODA imobiliária e o painel não deixa esconder. O texto
 * foi revisado no parecer (`docs/runbooks/lgpd-site-publico.md`).
 *
 * O texto descreve com precisão o que o sistema faz — isso é o que engenharia
 * pode afirmar. A forma jurídica (bases legais nomeadas, prazos, redação dos
 * direitos) foi revisada em `docs/runbooks/lgpd-site-publico.md`, que traz o
 * parecer (bases legais, retenção, transferência internacional, Marco Civil)
 * com fundamento e fontes. A Área do Cliente tem o mapa em
 * `docs/runbooks/0037-lgpd-area-do-cliente.md`.
 *
 * ⚠️ Cada afirmação daqui tem que continuar verdadeira. Quem mudar o que o
 * site coleta (campo novo no formulário, ferramenta de estatística, pixel,
 * cookie) muda esta página no mesmo PR. Em especial: a seção "Cookies e
 * estatísticas" afirma que não há cookie de rastreamento, e é essa afirmação
 * que dispensa o banner — ver o runbook.
 *
 * Site de classificados (tenant com `classificados` ligado): os blocos `<template v-if="tenant?.classificados">`
 * só aparecem ali, e o que só vale para as outras imobiliárias (clique no WhatsApp registrado pelo plugin, medição da
 * Vercel) é escondido lá com `v-if="!tenant?.classificados"`. Para as outras imobiliárias a página é a de antes.
 * O guardrail amarra cada endpoint dos classificados a um trecho destes blocos (seção "site de classificados").
 *
 * ⚠️ E a responsabilidade é da imobiliária: ela é CONTROLADORA e o imob-ai é
 * OPERADOR. Esta página é um modelo para ela, não uma política nossa.
 */
const tenant = useTenant()
const url = useRequestURL({ xForwardedHost: true, xForwardedProto: true })

const nome = computed(() => tenant.value?.name || 'a imobiliária')

// Canal do titular (LGPD art. 9º, IV). Sem ele a frase de direitos terminava
// sem dizer por onde — ver shared/utils/canal-titular.ts.
const canal = computed(() =>
  tenant.value
    ? canalDoTitular({ email: tenant.value.email, whatsapp: tenant.value.whatsapp, phone: tenant.value.phone })
    : null,
)
const ROTULO_DO_CANAL = { email: 'pelo e-mail', whatsapp: 'pelo WhatsApp', telefone: 'pelo telefone' } as const

useHead(() => ({
  // Sem o nome da imobiliária: o `titleTemplate` do `app.vue` já o acrescenta
  // a todo título, e somar os dois rendia "Privacidade · OLMI · OLMI". (O
  // fallback anterior era pior que a duplicação: numa página sem tenant
  // resolvido, o título da política virava "Área do Cliente".)
  title: 'Privacidade',
  link: [{ rel: 'canonical', href: `${url.origin}/privacidade` }],
}))
</script>

<template>
  <article class="doc">
    <h1>Privacidade e proteção de dados</h1>
    <p class="intro">
      Como {{ nome }} trata os seus dados neste site e na Área do Cliente.
    </p>

    <h2>Quem trata os seus dados</h2>
    <p>
      {{ nome }} é a responsável pelos seus dados. A plataforma que opera este
      site trata esses dados apenas seguindo as instruções dela.
    </p>
    <p>
      Qualquer pedido sobre os seus dados (acesso, correção, exclusão) deve ser
      feito diretamente a {{ nome }}.
    </p>

    <h2>Neste site</h2>

    <h3>Quando você pede contato</h3>
    <p>
      Nos formulários de contato e de "Quero vender", guardamos o que você
      preenche: nome, telefone, a mensagem e o imóvel sobre o qual você
      perguntou. No "Quero vender", também o tipo e o bairro do seu imóvel.
    </p>
    <p>
      Usamos esses dados só para responder ao seu pedido. {{ nome }} recebe um
      aviso por e-mail com o seu nome e telefone para poder retornar. Não
      cadastramos você em lista de e-mail nem enviamos propaganda.
    </p>

    <!-- Nos classificados o plugin de observabilidade não roda: o clique vai pelo redirect do servidor (abaixo). -->
    <template v-if="!tenant?.classificados">
    <h3>Quando você clica para conversar pelo WhatsApp</h3>
    <p>
      Nos botões de WhatsApp das páginas do site, registramos de qual imóvel partiu o clique e para qual número a conversa
      foi, para que {{ nome }} saiba sobre o que você quer falar. O registro não
      diz quem você é: não guardamos seu nome nem seu número. Os links de
      WhatsApp dentro da Área do Cliente não passam por esse registro; veja
      “Segunda via do boleto pelo WhatsApp”, mais abaixo.
    </p>
    </template>

    <h3>Proteção contra abuso</h3>
    <p>
      Para impedir envios automáticos em massa, guardamos uma versão
      embaralhada do seu endereço de internet (IP). Ela serve para perceber
      repetição, mas não permite recuperar o endereço original.
    </p>

    <template v-if="tenant?.classificados">
      <p>
        No cadastro de anunciante, na denúncia de anúncio e no pedido de nova senha, o limite de tentativas por pessoa
        usa o mesmo tipo de código: guardamos só a versão embaralhada do IP, com a ação e a hora, e nenhum nome, e-mail,
        telefone ou texto. As tentativas de cadastro, de denúncia e de recuperação de senha são apagadas em até 48 horas:
        a rotina roda uma vez por dia e apaga as que já passaram de 24 horas.
      </p>

      <h3>Quando você anuncia um imóvel</h3>
      <p>
        Para anunciar, guardamos o seu nome, e-mail e WhatsApp e a data em que você aceitou os termos. A senha fica com o
        serviço de login (Supabase), que a guarda criptografada: nós não a vemos. De cada anúncio guardamos o que você
        preenche (finalidade, tipo, bairro, preço, quartos, banheiros, vagas, área, descrição e WhatsApp do anúncio) e as
        fotos. Enquanto o anúncio espera a conferência, e quando você edita um anúncio que já está no ar, as fotos novas
        ficam em armazenamento privado, sem endereço público, até a aprovação.
      </p>
      <p>
        O WhatsApp do anúncio é público por escolha sua, mas não está na página: o botão “Falar no WhatsApp” leva a um
        endereço do nosso servidor que, só quando alguém clica, redireciona para a conversa. O número não vai no código
        da página, no sitemap nem nas listagens. Usamos os seus dados para publicar e conferir o anúncio, avisar você por
        e-mail e mostrar a você quantas pessoas viram o anúncio e clicaram. Você pode excluir a sua conta a qualquer
        momento, na área do anunciante: apagamos os seus anúncios, as fotos e o cadastro (e o login, se ele não servir a
        outro acesso).
      </p>

      <h3>Conta criada em seu nome</h3>
      <p>
        A equipe pode criar a conta e o anúncio em nome do proprietário, a pedido dele e com o consentimento dele dado
        verbalmente. Nesse caso guardamos a data desse consentimento e quem da equipe criou a conta, além do nome,
        e-mail e WhatsApp dele e do que ele pediu para anunciar. Ele recebe um e-mail com um link para assumir a conta,
        definir a senha e aceitar os termos; até lá, a data de aceite fica em branco.
      </p>

      <h3>Quem confere os anúncios</h3>
      <p>
        Todo anúncio novo, e toda edição de um anúncio no ar (menos o preço, que vale na hora), é conferido à mão pela equipe antes de aparecer, e a
        equipe confere também o número de WhatsApp informado. Para isso ela vê, atrás de login, os dados do anunciante e
        as fotos ainda não publicadas. Se o anúncio é recusado, o motivo escrito pela equipe vai ao anunciante por e-mail.
        Quando o anúncio é retirado por causa de uma denúncia, o motivo é um texto padrão, que não diz quem denunciou nem
        o que foi escrito na denúncia.
      </p>

      <h3>Quando você pede o WhatsApp de um anúncio</h3>
      <p>
        Ao clicar em “Falar no WhatsApp”, registramos que houve um clique naquele anúncio e em qual botão, com o código
        do visitante do dia (explicado abaixo). Não guardamos o seu nome nem o seu número, e o IP não é gravado em claro:
        só a versão embaralhada usada contra abuso, explicada abaixo. O número do anunciante nunca vai para o registro.
        Há um limite de anúncios por pessoa a cada 10 minutos, para impedir a coleta em massa de telefones, e robôs e
        prévias de link não recebem o número. Quando um mesmo anúncio recebe cliques de muitas conexões diferentes no
        mesmo intervalo, fica um registro de alerta, só com o código do anúncio e a quantidade, para a equipe verificar
        se há coleta; ninguém deixa de receber o contato por isso.
      </p>

      <h3>Quando você denuncia um anúncio</h3>
      <p>
        Ao denunciar, guardamos o motivo, escolhido numa lista, o texto opcional (até 500 caracteres) e qual é o anúncio.
        Não guardamos dado de quem denuncia junto da denúncia: nem nome, e-mail ou código de visitante, nem o IP em claro.
        Para limitar denúncias em massa, guardamos à parte só a versão embaralhada do IP, com a ação e a hora, apagada em
        até 48 horas. Peça para não escrever dado pessoal no texto. A equipe recebe um aviso por e-mail, sem o conteúdo, e a denúncia é apagada junto com o
        anúncio.
      </p>

      <h3>Como contamos as visitas, sem cookie</h3>
      <p>
        Neste site não usamos o serviço de estatísticas da Vercel, nem qualquer ferramenta de terceiros para medir
        visitas. Contamos nós mesmos, no nosso servidor, sem cookie e sem guardar nada no seu aparelho. Para saber quantas
        pessoas viram um anúncio em um dia, calculamos um código a partir do seu endereço de internet (IP) e do seu
        navegador, misturados com um sal (um valor secreto) que muda todo dia, no horário de Brasília. Só o código é
        gravado, nunca o IP nem o navegador. A rotina diária apaga o sal do dia anterior: sem ele ninguém refaz o código,
        e o código de hoje não se liga ao de ontem. Enquanto o sal existe, quem tivesse o banco e o sal poderia conferir
        se um IP que já conhece gerou um código, e por isso ele é apagado. Contamos, portanto, “pessoas por dia”, não
        pessoas.
      </p>
      <p>
        Junto de cada evento guardamos uma segunda versão embaralhada, só do IP e com o mesmo sal do dia, usada para
        limitar abuso, como quem tenta abrir centenas de anúncios para coletar telefones. Apagado o sal, ela também não
        se refaz. De cada evento guardamos ainda: o tipo (visita, busca, anúncios que apareceram numa lista, anúncio
        aberto, clique no WhatsApp, etapas do cadastro), o dia, o anúncio, a marca curta de campanha do link (a parte “origem” do endereço, quando existe), só o
        endereço do site que indicou você, os filtros da busca (de uma lista fechada), o número de resultados e o caminho
        da página, sem o que vem depois do “?”. No evento de lista não vai quais anúncios apareceram: cada um só soma um
        num contador do dia, sem código de visitante. As páginas de anunciar e do painel não entram na contagem de
        visitas.
      </p>
    </template>

    <h2>Cookies e estatísticas de visita</h2>
    <p>
      Este site <b>não usa cookies de rastreamento nem de publicidade</b>, e não
      tem ferramentas de anúncio de terceiros.
    </p>
    <p>
      O painel interno de gestão, usado só pela equipe da imobiliária, grava um
      cookie de sessão <b>estritamente necessário</b> depois do login, para você
      continuar conectado ao recarregar a página. Ele não é lido por scripts, não
      serve a rastreamento ou publicidade e expira após 24 horas sem uso. Quem
      apenas visita o site não recebe esse cookie. O painel também lembra, só no
      seu navegador, se você prefere o tema claro ou escuro e o menu lateral
      recolhido; essas escolhas não são enviadas a nenhum servidor.
    </p>
    <!--
      A fila é o IndexedDB de layers/gestao/app/composables/useFilaVistoria.ts; a marca é `gestao-campo`
      (CHAVE_MARCA_CAMPO e VALIDADE_MARCA_MS em layers/gestao/domain/campo-offline.ts). Nenhuma das duas é
      cookie: não vão ao servidor sozinhas. Mudou o que fica no aparelho, muda aqui.
    -->
    <p>
      Quem faz vistoria pelo painel, no celular, pode trabalhar sem sinal. Para
      isso o aparelho guarda, na memória do navegador, o laudo em andamento e as
      fotos e vídeos ainda não enviados, até subirem; o que o servidor recusar
      continua no aparelho até o vistoriador decidir o que fazer. Guarda também,
      por até 24 horas, quem é o vistoriador e quais vistorias ele abriu, para o
      app abrir sem sinal. Nada disso sai do aparelho sem o login do vistoriador,
      e sair da conta ou entrar com outra pessoa apaga essa marca.
    </p>
    <p>
      A Área do Cliente <b>não grava cookie</b>. O que ela guarda fica na
      memória do seu próprio navegador: a sua sessão (para você continuar
      conectado), o tema claro ou escuro e quais atividades do sino você já
      viu. A sessão é enviada ao servidor a cada pedido, para provar quem você
      é; o tema e as atividades vistas ficam só no seu aparelho. Limpar os dados
      do navegador apaga tudo isso.
    </p>
    <template v-if="tenant?.classificados">
      <p>
        A área do anunciante também <b>não grava cookie</b>. A sua sessão fica no localStorage, a memória do próprio
        navegador, para você continuar conectado; ela é enviada ao servidor a cada pedido, para provar quem você é, e sai
        quando você sai da conta ou limpa os dados do navegador. As visitas ao site são contadas pelo nosso servidor,
        sem cookie, como explicado em “Neste site”.
      </p>
    </template>
    <p v-if="!tenant?.classificados">
      Medimos quantas pessoas visitam cada página sem cookies e sem um
      identificador que acompanhe você: a contagem usa um código que muda todo
      dia e não permite reconhecer você de um dia para o outro, nem em outros
      sites. As páginas da Área do Cliente ficam fora dessa medição.
    </p>
    <p>
      Fazemos isso porque é necessário para manter o site funcionando bem e
      entender o que as pessoas procuram, sem expor quem você é.
    </p>

    <h2>Na Área do Cliente</h2>

    <h3>Que dados usamos</h3>
    <ul>
      <li><b>Seu cadastro:</b> nome, e-mail, CPF ou CNPJ e telefone.</li>
      <li>
        <b>Os documentos do seu contrato:</b> contrato de locação, laudo de
        vistoria e demais arquivos que {{ nome }} marcar como visíveis para
        você.
      </li>
      <li>
        <b>Seus boletos:</b> se você aluga, os boletos do aluguel, com
        vencimento, valor e se já foram pagos. {{ nome }} anexa o arquivo do
        boleto ou, quando cobra por um sistema de cobrança, emite o boleto e o
        Pix por ele.
      </li>
      <li>
        <b>Comprovantes de pagamento que você envia:</b> se você aluga, pode
        enviar pela Área do Cliente o comprovante do aluguel que pagou. Guardamos
        o arquivo (PDF ou imagem, que pode mostrar dados da sua conta bancária),
        o valor e a data que você informou, e depois a decisão de {{ nome }}:
        aceito, ou recusado com o motivo.
      </li>
      <li>
        <b>Pedido de segunda via:</b> quando você pede a segunda via de um
        boleto, guardamos no histórico da locação que o pedido foi feito, o seu
        nome e a data.
      </li>
      <!--
        Vistoria (spec 2026-12-02-vistorias, "Privacidade"). O envio do inquilino é `midias.post.ts` e
        `contestar.post.ts`, vigiados por test/server/privacidade-guardrail.test.ts; a abertura e o aceite são os
        eventos `aberta_pelo_inquilino` e `aceita` (server/utils/portal-vistorias.ts), e o decurso o
        `aprovada_por_decurso` do cron (server/utils/vistoria-decurso.ts). A foto é refeita no canvas por
        `resizeForUpload`, que não carrega os metadados da câmera. O problema relatado é
        `ocorrencias.post.ts` (o texto) e `ocorrencias/[ocorrenciaId]/midias.post.ts` (a reserva de cada foto),
        vigiados pelo mesmo teste; o aviso à imobiliária é `avisarImobiliaria` (server/utils/vistoria-avisos.ts),
        que só recebe o endereço.
      -->
      <li>
        <b>Vistoria do imóvel:</b> quando {{ nome }} faz a vistoria de entrada
        ou de saída pelo sistema, o laudo publicado, com as fotos do
        vistoriador, aparece aqui. Se você aluga, guardamos a data em que abriu
        o laudo pela primeira vez e, se aceitar, a data do aceite; se o prazo
        para responder terminar sem resposta, o registro de que o laudo foi
        aprovado por decurso de prazo. Se você contestar, guardamos o texto que
        escreveu em cada item e as fotos que anexar, que mostram o interior do
        imóvel e o que estiver nele, com a data do arquivo e quem enviou. A Área
        do Cliente reduz a foto no seu aparelho antes de enviar, e com isso a
        localização que a câmera grava na foto não chega até nós. Se você
        contestar por outro meio, como carta ou e-mail à imobiliária, {{ nome }}
        registra a contestação aqui, com o texto de cada item, a data em que a
        recebeu, por onde chegou e, se houver, a cópia do documento, e o nome de
        quem registrou. Guardamos também se o servidor do seu e-mail aceitou o
        aviso da vistoria ou o devolveu; se todos os avisos daquele envio
        voltarem, o prazo para responder fica suspenso até {{ nome }} corrigir
        o endereço e reenviar.
      </li>
      <li>
        <b>Problema no imóvel:</b> se você aluga, pode relatar um problema que
        aparecer durante a locação, como uma goteira. Se você relatar um
        problema no imóvel, guardamos o texto que escreveu e as fotos do
        problema que anexar, com a data e quem enviou, e a data em que
        {{ nome }} marcou o relato como visto. As fotos passam pela mesma
        redução no seu aparelho, sem a localização da câmera.
      </li>
      <li>
        <b>Se você é fiador:</b> {{ nome }} cadastra no contrato o seu nome, CPF
        e, quando tem, telefone e e-mail. Se ela liberar o seu acesso, você tem
        também um cadastro na Área do Cliente, como as outras partes.
      </li>
      <li>
        <b>Registro dos seus acessos:</b> cada vez que você baixa um documento,
        envia um comprovante ou pede uma segunda via, guardamos quem fez, o quê
        e quando. Guardamos também a data da sua primeira entrada na Área do
        Cliente, para que {{ nome }} saiba que o seu acesso está funcionando.
        Desde que a Área do Cliente passou a usar o sistema de gestão, não
        guardamos o endereço de internet (IP) de quem baixa ou envia arquivos.
        Os downloads feitos antes dessa mudança guardaram o endereço no registro
        de acessos, e esses registros antigos continuam guardados.
      </li>
    </ul>

    <h3>Para que usamos</h3>
    <p>
      Para dar a você acesso à sua locação, cobrar e registrar o pagamento do
      aluguel, conferir o comprovante que você enviou, registrar como o imóvel
      estava na entrada e na saída e a sua resposta ao laudo de vistoria,
      receber os problemas que você relata no imóvel, avisar
      você por e-mail do que mudou e manter registro de quem fez o quê.
    </p>

    <h3>Quem mais vê os seus documentos</h3>
    <!--
      Esta seção é a que mais importa dizer, porque é contraintuitiva: a pessoa
      supõe que "todo mundo do contrato vê tudo". Não vê, e essa é uma garantia
      concreta do sistema, não uma promessa. A regra está em
      server/utils/portal-arquivos.ts (documento visível = qualquer papel
      vinculado à locação, menos o laudo de vistoria ao fiador, regra em
      documentoServeAoPapel; boleto e comprovante = só o inquilino) e em
      server/mappers/portal-locacao.mapper.ts (repasse = só o proprietário).
    -->
    <p>
      <b>Cada pessoa vê só o que é do papel dela na locação.</b> O documento que
      {{ nome }} marca como visível é entregue a todas as pessoas ligadas àquela
      locação, seja quem aluga, o proprietário ou o fiador. A exceção é o laudo
      de vistoria, que não vai ao fiador. Já o boleto e os
      comprovantes de pagamento são só de quem aluga, e o extrato de repasse é
      só do proprietário: o proprietário não vê os comprovantes do inquilino,
      e o inquilino não vê o repasse do proprietário.
    </p>
    <p>
      Há um dado do pagamento que sai de quem aluga: o proprietário vê, mês a
      mês, se o aluguel está pago, em aberto ou em atraso, sem multa nem juros; e
      o fiador vê se o contrato está em dia e, se não estiver, quantos meses e
      qual valor total estão em atraso.
    </p>
    <p>
      Na vistoria, o laudo publicado é visto por quem aluga e pelo proprietário,
      e o fiador não vê a vistoria. A contestação, com o texto e as fotos, é
      vista por {{ nome }} e pelas pessoas que alugam o imóvel com você, nunca
      pelo proprietário: {{ nome }} repassa a ele o que for preciso. A vistoria
      pode ser feita por um vistoriador contratado por {{ nome }}, de fora da
      equipe dela; ele vê só a vistoria que lhe foi entregue, enquanto ela está
      com ele para preencher, e não vê a sua resposta. O problema que você
      relata no imóvel, com o texto e as fotos, é visto só por {{ nome }} e
      por você: não o veem o proprietário, as outras pessoas que alugam com
      você nem o vistoriador.
    </p>
    <p>
      O sistema confere, a cada pedido, se você tem vínculo com a locação e com
      aquele papel antes de entregar o arquivo. Ninguém vê CPF, telefone ou
      e-mail das outras partes.
    </p>

    <h3>Como os documentos são guardados</h3>
    <p>
      Os arquivos ficam em armazenamento privado. Eles não têm endereço público:
      cada download gera um link temporário, válido por um minuto, e criado só
      depois de conferirmos que você tem direito àquele documento. As fotos da
      vistoria seguem a mesma regra.
    </p>

    <h3>Segunda via do boleto pelo WhatsApp</h3>
    <p>
      Ao pedir a segunda via, a Área do Cliente monta, no seu aparelho, um link
      que abre o WhatsApp com a mensagem já escrita e o número de {{ nome }}.
      <b>Nenhuma mensagem sai do nosso servidor</b>: você é quem envia, e a
      conversa fica entre você e {{ nome }}, nas regras do próprio WhatsApp. A
      mensagem leva o seu nome, o imóvel, o código da locação, o mês do boleto, o
      vencimento e o valor atualizado. Não leva CPF, telefone nem e-mail.
    </p>

    <h3>Avisos por e-mail</h3>
    <p>
      Mandamos e-mail, pelo remetente de {{ nome }}, quando o acesso é liberado
      para você e quando você pede para redefinir a senha. Quem aluga recebe
      também um aviso quando um boleto é anexado e quando um comprovante enviado
      é aceito ou recusado (neste caso, com o motivo), e quando uma vistoria é
      publicada, com o endereço do imóvel, o prazo para responder e o link para
      o laudo. Quando você contesta uma vistoria, {{ nome }} recebe um aviso com
      o endereço do imóvel, sem o texto nem as fotos, e o mesmo vale quando
      você relata um problema no imóvel. Quando a locação é encerrada, quem tem
      acesso a ela (quem aluga, o proprietário e o fiador) recebe um aviso
      a partir de {{ PORTAL_AVISO_FIM_ACESSO_DIAS }} dias antes de o acesso acabar, com o
      endereço do imóvel e a data. Os avisos não trazem
      valores, CPF nem dados de outras partes: o detalhe fica na Área do
      Cliente.
    </p>

    <h2>Com base em quê</h2>
    <!-- Posições de Q1 em docs/runbooks/lgpd-site-publico.md. -->
    <ul>
      <li>
        <b>Pedido de contato e aviso à imobiliária:</b> para atender a um pedido
        seu, antes de um possível negócio (Lei 13.709/2018, art. 7º, V).
      </li>
      <li>
        <b>Clique no WhatsApp, proteção contra abuso e estatísticas de
        visita:</b> interesse legítimo de {{ nome }} em saber de onde vêm os
        contatos, proteger o site e entender como ele é usado, sem identificar
        você (art. 7º, IX).
      </li>
      <li>
        <b>Área do Cliente:</b> para cumprir o contrato que você tem com
        {{ nome }} (art. 7º, V). Isso vale para o boleto, para o comprovante
        que você envia, para a vistoria (o laudo, a sua resposta e as fotos que
        você anexa), para o problema que você relata no imóvel e para os dados
        do fiador. O registro de quem fez o quê
        tem base no interesse legítimo de {{ nome }} em saber quem acessou os
        documentos (art. 7º, IX).
      </li>
      <template v-if="tenant?.classificados">
        <li>
          <b>Conta, anúncio e e-mails do anunciante:</b> para prestar o serviço que você pediu e cumprir os termos de uso
          (art. 7º, V). Mostrar o WhatsApp do anúncio a quem clica faz parte do anúncio que você publica.
        </li>
        <li>
          <b>Conta criada em seu nome:</b> o seu consentimento (art. 7º, I), dado verbalmente à equipe e registrado, e o
          aceite dos termos quando você assume a conta.
        </li>
        <li>
          <b>Contagem de visitas sem cookie, clique no WhatsApp, limite contra abuso e denúncia:</b> interesse legítimo
          em saber como o site é usado, proteger os telefones dos anunciantes e manter os anúncios corretos, sem
          identificar você (art. 7º, IX).
        </li>
      </template>
    </ul>

    <h2>Com quem compartilhamos</h2>
    <p>
      {{ nome }} não vende nem cede seus dados para publicidade. Para o site
      funcionar, eles passam por empresas que prestam serviço à plataforma e
      só podem usá-los para esse serviço:
    </p>
    <ul>
      <li><b>Supabase:</b> banco de dados e armazenamento de arquivos, no Brasil.</li>
      <li v-if="!tenant?.classificados">
        <b>Vercel:</b> hospedagem do site, com o processamento no Brasil, e
        estatísticas de visita, nos Estados Unidos.
      </li>
      <li v-if="tenant?.classificados">
        <b>Vercel:</b> hospedagem do site, no Brasil. Neste site ela não mede visitas.
      </li>
      <li>
        <b>Resend:</b> envio de e-mails, nos Estados Unidos: o aviso de contato
        que {{ nome }} recebe e, na Área do Cliente, o acesso liberado, a
        redefinição de senha, os avisos de boleto e comprovante, os de
        vistoria e o de fim de acesso. Recebe o
        endereço de e-mail de quem vai receber e o conteúdo da mensagem: no aviso
        de contato, o nome, o telefone e a mensagem de quem pediu contato; na
        Área do Cliente, o primeiro nome do cliente, o mês e o vencimento da
        cobrança, o endereço do imóvel, o prazo da vistoria, a data em que o acesso acaba e, quando um
        comprovante é recusado, o motivo escrito por {{ nome }}. No aviso de
        vistoria, o Resend nos informa se o servidor do seu e-mail aceitou a
        mensagem ou a devolveu, e guardamos essa resposta com a identificação
        da mensagem.
        <template v-if="tenant?.classificados">
          No site de classificados, o Resend envia também a confirmação de cadastro, o aviso de que já existe conta e o
          aviso de senha fraca (estes dois, quando o e-mail digitado no cadastro já tem conta ou a senha é considerada
          fraca), o pedido para concluir o cadastro (quando o e-mail digitado já começou um cadastro que não foi
          confirmado), a recuperação de senha, o convite para assumir a conta, o aviso de anúncio aprovado, o de anúncio
          recusado (com o motivo escrito pela equipe, ou um texto padrão quando a retirada vem de uma denúncia), o de anúncio que saiu do ar depois de {{ DIAS_NO_AR }} dias e o
          de anúncio apagado, e, à equipe, os avisos de anúncio, edição ou denúncia na fila, só com o tipo e um link.
          Como o cadastro e o pedido de nova senha são formulários abertos, o endereço de e-mail digitado pode não ser de
          quem o digitou: o e-mail chega ao dono do endereço, que fica sabendo do pedido. A confirmação de cadastro traz um
          link que confirma o e-mail, o pedido para concluir o cadastro, um link que confirma o e-mail e pede a senha, e a
          recuperação de senha, um link para criar uma senha nova; quem recebeu sem ter
          pedido deve ignorá-los: sem o clique o e-mail não é confirmado, nada é publicado e a senha não muda. Recebe o
          endereço de e-mail de quem vai receber e o código do anúncio.
        </template>
      </li>
      <li>
        <b>Cloudflare (Turnstile):</b> verificação “não sou um robô” na tela de
        login do painel interno de gestão, usada só pela equipe da imobiliária.
        Recebe o seu endereço de internet (IP) e sinais do navegador para
        distinguir pessoas de programas automáticos. Quem apenas visita o site
        não passa por ela. Nos Estados Unidos.
      </li>
      <li>
        <b>Sentry:</b> registro de falhas técnicas do sistema, para corrigirmos
        erros. Recebe o nome do erro, a página técnica em que ocorreu e a
        imobiliária; e-mail, telefone, CPF/CNPJ, endereço de IP, cookies e o
        conteúdo do que você preencheu são removidos antes do envio. Nos Estados
        Unidos.
      </li>
      <!--
        Asaas (0051): só quando a imobiliária conecta a cobrança. A conta é
        DELA no Asaas; recebe nome, CPF/CNPJ, e-mail e telefone do inquilino
        para emitir o boleto registrado, que exige o documento. Ver
        docs/runbooks/0037-lgpd-area-do-cliente.md.
      -->
      <li>
        <b>Asaas:</b> emissão de boletos e Pix do aluguel, no Brasil. Recebe o
        nome, o CPF ou CNPJ, o e-mail e o telefone de quem paga o aluguel,
        quando {{ nome }} cobra pelo sistema.
      </li>
      <!--
        Rede Busca (spec 2026-12-17-consulta-rede-busca): consulta cadastral
        pedida pela equipe no painel, com o login DA imobiliária, que paga cada
        consulta. A fonte dos dados da Rede Busca não foi informada por ela
        ("questão comercial") — não afirmar aqui de onde vêm.
      -->
      <li>
        <b>Rede Busca:</b> consulta cadastral (análise de crédito) de
        inquilino, comprador ou fiador, quando {{ nome }} a faz antes de fechar
        o negócio. Recebe o CPF ou CNPJ consultado. No Brasil.
      </li>
    </ul>
    <!--
      Transferência internacional (LGPD art. 33): as funções rodam em `gru1`
      (São Paulo, nuxt.config.ts), então o formulário e o hash de IP são
      processados no Brasil. O que sai do país é o e-mail de aviso (Resend),
      coberto pelo art. 33, IX, a verificação do Cloudflare Turnstile no login do painel, e as estatísticas anonimizadas da Vercel — ver
      Q3 em docs/runbooks/lgpd-site-publico.md. Não afirmar aqui garantia
      contratual que ninguém verificou.
    -->
    <p>
      Por isso, parte do tratamento dos seus dados acontece fora do Brasil.
    </p>

    <h2>Por quanto tempo guardamos</h2>
    <ul>
      <!--
        O prazo vem de LEAD_RETENCAO_MESES, a mesma constante que o expurgo do
        cron diário usa (server/api/cron/leads-parados.get.ts). As duas
        exceções abaixo são as do `purgeStaleLeads`: mudou lá, muda aqui.
      -->
      <li>
        <b>Pedidos de contato:</b> são apagados automaticamente depois de
        {{ LEAD_RETENCAO_MESES }} meses sem nenhum andamento, a menos que tenham
        virado negócio ou tenham um retorno agendado. Você pode pedir a exclusão
        antes disso, a qualquer momento.
      </li>
      <!--
        CONSULTA_RETENCAO_MESES é a constante que o cron diário aplica
        (server/utils/consulta-retencao.ts). Passado o prazo o resultado é
        apagado; fica só o registro de que a consulta houve (quem, quando,
        para quê), que a imobiliária precisa para conferir a fatura.
      -->
      <li>
        <b>Consulta cadastral:</b> o resultado é apagado
        {{ CONSULTA_RETENCAO_MESES }} meses depois da consulta. Fica só o
        registro de que ela foi feita, por quem, quando e para quê.
      </li>
      <li v-if="!tenant?.classificados">
        <b>Registros de clique no WhatsApp:</b> 90 dias. Depois disso são
        apagados automaticamente.
      </li>
      <template v-if="tenant?.classificados">
        <li>
          <b>Anúncios:</b> ficam no ar por {{ DIAS_NO_AR }} dias, contados da última aprovação ou renovação. Depois saem do
          ar e ficam mais {{ DIAS_FORA_DO_AR }} dias fora, sem aparecer, para você renovar se quiser. No dia
          {{ DIAS_NO_AR + DIAS_FORA_DO_AR }} são apagados, com as fotos. Se você marca o anúncio como alugado, vendido ou
          o encerra, ele é apagado {{ DIAS_FORA_DO_AR }} dias depois, e o recusado, {{ DIAS_FORA_DO_AR }} dias depois da
          recusa. Se você tira o anúncio do ar, ele é apagado {{ DIAS_FORA_DO_AR }} dias depois, se não o renovar antes.
          A denúncia segue o anúncio. Anúncio que espera a conferência não vence.
        </li>
        <li>
          <b>Resumo anônimo do anúncio apagado:</b> guardamos, sem prazo, uma linha sem dado pessoal e sem ligação com o
          anunciante: tipo, finalidade, bairro, faixa de preço, dias no ar, como acabou, se foi cadastrado pelo site, a
          contagem de vezes que apareceu, foi aberto e teve clique no WhatsApp, e o dia em que acabou, sem a hora.
        </li>
        <li>
          <b>Registros de visita e de clique:</b> cerca de {{ RETENCAO_EVENTOS_DIAS }} dias; a rotina diária apaga os que
          passaram disso. O sal do dia é apagado no dia seguinte e as tentativas de cadastro, denúncia e recuperação de
          senha, em até 48 horas.
        </li>
        <li>
          <b>Cadastro do anunciante</b> (nome, e-mail, WhatsApp e data do aceite): fica enquanto a sua conta existir.
          Quando a rotina diária apaga o seu último anúncio, apaga também a conta (e o login, se ele não servir a outro
          acesso), e o e-mail que avisa do apagamento diz isso. Conta que ainda não teve anúncio apagado não é apagada
          por esse motivo. Você pode excluí-la a qualquer momento, na área do anunciante, ou pedir a exclusão a
          {{ nome }}.
        </li>
      </template>
      <!--
        Os dois prazos vêm de `shared/models/portal.ts`, as mesmas constantes que
        o cron diário aplica (server/utils/portal-retencao.ts, chamado por
        server/api/cron/leads-parados.get.ts). O que o expurgo apaga e o que
        sobra é o de `documentosDoCliente` / `tirarDadosDoCliente`
        (layers/gestao/domain/retencao-portal.ts): mudou lá, muda aqui. Os 5
        anos pedem conferência com o jurídico da imobiliária antes de publicar
        (docs/runbooks/0037-lgpd-area-do-cliente.md).
      -->
      <li>
        <b>Acesso à Área do Cliente:</b> termina {{ PORTAL_ACESSO_DIAS_APOS_FIM }}
        dias depois do encerramento da locação. Passado esse prazo, a locação
        deixa de aparecer para você e o seu vínculo com ela é desfeito
        automaticamente.
      </li>
      <li>
        <b>O que você enviou e o que foi cobrado:</b> o boleto anexado (inclusive
        os substituídos por segunda via), os comprovantes que você enviou (o
        arquivo e o detalhe de cada um: valor, data e motivo da recusa) e os
        envios que nunca foram confirmados são apagados
        {{ PORTAL_RETENCAO_ANOS }} anos depois do encerramento da locação. O
        pedido de segunda via deixa de constar na cobrança. No contrato, os
        dados do fiador ficam reduzidos ao nome. A rotina roda uma vez por dia.
      </li>
      <!--
        Decisão da spec 2026-12-02-vistorias: o mesmo PORTAL_RETENCAO_ANOS, pelo mesmo expurgo
        (`expurgarVistorias` em server/utils/portal-retencao.ts: arquivos do bucket `gestao-vistorias` e as
        quatro tabelas). O histórico só sai porque a migration 0068 abre o trigger append-only para locação
        vencida: sem ela aplicada, o cron falha nessa locação e esta frase deixa de ser verdade.
      -->
      <li>
        <b>Vistorias:</b> o laudo, as fotos e vídeos do vistoriador, as fotos e
        o texto da sua contestação, o texto e as fotos dos problemas que você
        relatar e o histórico da vistoria são apagados
        {{ PORTAL_RETENCAO_ANOS }} anos depois do encerramento da locação, pela
        mesma rotina.
      </li>
      <!--
        Lacuna L11 (docs/juridico/2026-12-09-vistorias-clausulas.md). A presunção é `paradasAntesDoContrato` +
        `presumirEncerramento`; a suspensão é `suspenderGuarda` (permissão jurídica) e o filtro
        `guarda_suspensa_em` no cron e no trigger dos eventos (migration 0070). Se uma das duas sair, a frase
        correspondente deixa de ser verdade.
      -->
      <li>
        <b>Locação que não chegou ao contrato:</b> se a proposta parar antes
        do contrato e ficar {{ PORTAL_RETENCAO_ANOS }} anos sem nenhuma
        movimentação, consideramos a locação encerrada no dia da última
        movimentação, e os prazos acima contam dali.
      </li>
      <li>
        <b>Quando há disputa:</b> se houver processo ou notificação em que a
        vistoria ou os documentos de uma locação sejam prova, {{ nome }} pode
        suspender o apagamento daquela locação até o fim da disputa, para
        exercer ou defender um direito. A suspensão registra o motivo, a data e
        quem a fez. Quando ela é retirada, o prazo volta a contar do
        encerramento, sem descontar o tempo suspenso.
      </li>
      <li>
        <b>O que continua depois disso:</b> {{ nome }} guarda o que é o registro
        do próprio negócio: o contrato e os dados das partes, os documentos que
        ela mesma subiu (como o comprovante de pagamento ou de repasse), o
        histórico da locação e o registro de cada pagamento, que inclui o nome do
        arquivo do comprovante que você enviou, mas não o arquivo. O histórico
        guarda linhas como “pediu a segunda via do boleto” e “enviou o
        comprovante”, com o seu nome e a data. O registro de quem acessou cada
        documento também fica por mais tempo, porque é ele que permite responder
        quem acessou o quê.
      </li>
      <li>
        <b>Seu cadastro</b> (nome, e-mail, CPF ou CNPJ e telefone) não é apagado
        automaticamente quando o acesso termina: fica enquanto durar a relação
        com {{ nome }}. Você pode pedir a exclusão a qualquer momento, nos termos
        abaixo.
      </li>
    </ul>

    <h2>Seus direitos</h2>
    <p>
      A Lei Geral de Proteção de Dados (Lei 13.709/2018, art. 18) garante a você
      o direito de:
    </p>
    <ul>
      <li>confirmar se tratamos seus dados e ter acesso a eles;</li>
      <li>corrigir dados incompletos, errados ou desatualizados;</li>
      <li>
        pedir que dados desnecessários, excessivos ou tratados em desacordo com
        a lei sejam anonimizados, bloqueados ou eliminados;
      </li>
      <li>pedir a portabilidade dos seus dados a outro fornecedor;</li>
      <li>saber com quem seus dados foram compartilhados;</li>
      <li>
        quando o tratamento depender do seu consentimento, ser informado sobre
        a possibilidade de não dar o consentimento, revogá-lo e pedir a
        eliminação dos dados tratados com base nele.
      </li>
    </ul>
    <p>
      Para exercer qualquer um deles, fale com {{ nome }}
      <template v-if="canal">{{ ROTULO_DO_CANAL[canal.tipo] }}
        <a :href="canal.href">{{ canal.rotulo }}</a></template><template
        v-else>pelos canais de atendimento informados neste site</template>.
      Você também pode apresentar reclamação à Autoridade Nacional de Proteção
      de Dados (ANPD).
    </p>
  </article>
</template>

<style scoped>
.doc {
  max-width: 720px;
  width: 100%;
  margin: 0 auto;
  padding: 28px 16px 56px;
  line-height: 1.65;
}
h1 {
  font-size: var(--fs-title-lg);
  margin: 0 0 6px;
}
h2 {
  font-size: var(--fs-title-sm);
  margin: 28px 0 8px;
}
h3 {
  font-size: 1rem;
  margin: 18px 0 6px;
}
.intro {
  color: #6b7280;
  margin: 0 0 8px;
}
p {
  margin: 0 0 12px;
}
ul {
  margin: 0 0 12px;
  padding-left: 20px;
}
li {
  margin-bottom: 6px;
}
</style>
