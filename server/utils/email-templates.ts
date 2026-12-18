/**
 * Templates dos e-mails transacionais (portal do cliente e avisos do painel).
 *
 * Duas regras que valem para todos:
 *
 * 1. **HTML de e-mail não é HTML de página.** Gmail e Outlook descartam
 *    `<style>` externo, grid e flex. Por isso o layout é tabela e o estilo é
 *    inline — feio de escrever, é o que chega inteiro na caixa de entrada.
 *
 * 2. **Toda interpolação passa por `esc`.** O nome da imobiliária é digitado no
 *    painel por ela, e o do cliente pelo cadastro: são dados de terceiro dentro
 *    de um HTML que vai para a caixa de entrada de outra pessoa.
 *
 * Todo template devolve HTML **e** texto. Cliente que bloqueia HTML, leitor de
 * tela e prévia de notificação usam a versão texto — e um e-mail só-HTML chega
 * vazio para quem mais precisa dele.
 */

import { formatBrPhone } from '~~/shared/utils/phone'

export function esc(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** Quebras viram espaço, os demais caracteres de controle somem, e espaços repetidos viram um. */
export function umaLinha(v: string): string {
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f]/g, '').replace(/ {2,}/g, ' ').trim()
}

export interface CorpoEmail {
  assunto: string
  html: string
  texto: string
}

interface DadosConvite {
  /** Nome do cliente, como cadastrado. */
  nomeCliente: string
  /** Nome da imobiliária. */
  nomeImobiliaria: string
  /** Link de definir senha, já com o token. */
  link: string
}

/** Envelope comum: um cartão centralizado, tabela, estilo inline. */
function moldura(corpo: string, rodape: string): string {
  return [
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"',
    ' style="background:#f3f5f2;padding:24px 12px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">',
    '<tr><td align="center">',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"',
    ' style="max-width:520px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:28px 26px">',
    `<tr><td style="color:#111827;font-size:15px;line-height:1.55">${corpo}</td></tr>`,
    '</table>',
    `<div style="max-width:520px;margin:14px auto 0;color:#6b7280;font-size:12px;line-height:1.5">${rodape}</div>`,
    '</td></tr></table>',
  ].join('')
}

/** Botão que sobrevive ao Outlook (tabela, não `<a>` estilizado como bloco). */
function botao(link: string, rotulo: string): string {
  return [
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0">',
    '<tr><td style="background:#111827;border-radius:9px">',
    `<a href="${esc(link)}" style="display:inline-block;padding:12px 22px;color:#ffffff;`,
    `text-decoration:none;font-weight:600;font-size:15px">${esc(rotulo)}</a>`,
    '</td></tr></table>',
  ].join('')
}

/**
 * Convite para o cliente criar a senha e entrar no portal.
 *
 * O assunto leva o nome da imobiliária porque é o que o cliente reconhece: ele
 * não sabe o que é imob-ai nem Moradi. Se o assunto disser só "Seu acesso", o
 * e-mail parece golpe — e e-mail com link que parece golpe não é clicado.
 */
export function emailConvitePortal(d: DadosConvite): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const nome = esc(d.nomeCliente.split(' ')[0] || d.nomeCliente)

  const html = moldura(
    [
      `<p style="margin:0 0 14px">Olá, ${nome}.</p>`,
      `<p style="margin:0 0 14px">A <b>${imob}</b> criou seu acesso à Área do Cliente.`,
      ' Lá você encontra seus contratos, laudos de vistoria e comprovantes, a qualquer hora.</p>',
      '<p style="margin:0">Para começar, crie sua senha:</p>',
      botao(d.link, 'Criar minha senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    // Quem não pediu precisa saber o que fazer — e a instrução é falar com a
    // imobiliária, não conosco: o vínculo do cliente é com ela.
    `Você recebeu este e-mail porque a ${imob} cadastrou seu acesso.` +
      ' Se não reconhece este contato, responda a este e-mail.',
  )

  const texto = [
    `Olá, ${d.nomeCliente.split(' ')[0] || d.nomeCliente}.`,
    '',
    `A ${d.nomeImobiliaria} criou seu acesso à Área do Cliente, onde ficam seus`,
    'contratos, laudos de vistoria e comprovantes.',
    '',
    'Crie sua senha neste endereço:',
    d.link,
    '',
    `Você recebeu este e-mail porque a ${d.nomeImobiliaria} cadastrou seu acesso.`,
    'Se não reconhece este contato, responda a este e-mail.',
  ].join('\n')

  return { assunto: `${d.nomeImobiliaria} · seu acesso à Área do Cliente`, html, texto }
}

interface DadosRecuperacao {
  nomeImobiliaria: string
  link: string
}

/**
 * Recuperação de senha.
 *
 * Diz explicitamente o que acontece se a pessoa NÃO pediu. Sem essa linha, quem
 * recebe um e-mail de redefinição que não solicitou conclui que a conta foi
 * invadida e liga para a imobiliária.
 */
export function emailRecuperacaoSenha(d: DadosRecuperacao): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)

  const html = moldura(
    [
      '<p style="margin:0 0 14px">Recebemos um pedido para redefinir a senha do seu',
      ` acesso à Área do Cliente da <b>${imob}</b>.</p>`,
      '<p style="margin:0">Para criar uma nova senha:</p>',
      botao(d.link, 'Criar nova senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    'Se você não pediu isso, ignore este e-mail — sua senha atual continua valendo.',
  )

  const texto = [
    'Recebemos um pedido para redefinir a senha do seu acesso à Área do Cliente',
    `da ${d.nomeImobiliaria}.`,
    '',
    'Crie uma nova senha neste endereço:',
    d.link,
    '',
    'Se você não pediu isso, ignore este e-mail — sua senha atual continua valendo.',
  ].join('\n')

  return { assunto: `${d.nomeImobiliaria} · redefinir sua senha`, html, texto }
}


interface DadosAcessoLiberado {
  nomeCliente: string
  nomeImobiliaria: string
  /** Endereço do portal, para a pessoa saber onde entrar. */
  urlPortal: string
}

/**
 * "Seu acesso está pronto" — SEM token.
 *
 * Existe para o caso em que o e-mail já tem conta na plataforma e essa conta
 * ainda não era cliente desta imobiliária. Mandar um link de redefinição aí
 * seria forçar a troca de senha de uma conta que pode ser de outra pessoa,
 * usando o domínio verificado da plataforma como remetente — um convite vira
 * ferramenta de phishing contra qualquer endereço que alguém digite no painel.
 *
 * A pessoa entra com a senha que já tem. Se não lembrar, usa "esqueci minha
 * senha" no portal, que é um fluxo que ELA inicia.
 */
export function emailAcessoLiberado(d: DadosAcessoLiberado): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const nome = esc(d.nomeCliente.split(' ')[0] || d.nomeCliente)

  const html = moldura(
    [
      `<p style="margin:0 0 14px">Olá, ${nome}.</p>`,
      `<p style="margin:0 0 14px">A <b>${imob}</b> liberou seu acesso à Área do Cliente,`,
      ' onde ficam seus contratos, laudos de vistoria e comprovantes.</p>',
      '<p style="margin:0 0 14px">Como você já tem uma conta, entre com o seu e-mail e a',
      ' <b>senha que você já usa</b>.</p>',
      botao(d.urlPortal, 'Entrar na Área do Cliente'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Não lembra a senha? Use a opção “Esqueci minha senha” na tela de entrada.</p>',
    ].join(''),
    `Você recebeu este e-mail porque a ${imob} liberou seu acesso.` +
      ' Se não reconhece este contato, responda a este e-mail.',
  )

  const texto = [
    `Olá, ${d.nomeCliente.split(' ')[0] || d.nomeCliente}.`,
    '',
    `A ${d.nomeImobiliaria} liberou seu acesso à Área do Cliente, onde ficam seus`,
    'contratos, laudos de vistoria e comprovantes.',
    '',
    'Como você já tem uma conta, entre com o seu e-mail e a senha que você já usa:',
    d.urlPortal,
    '',
    'Não lembra a senha? Use a opção "Esqueci minha senha" na tela de entrada.',
    '',
    `Você recebeu este e-mail porque a ${d.nomeImobiliaria} liberou seu acesso.`,
    'Se não reconhece este contato, responda a este e-mail.',
  ].join('\n')

  return { assunto: `${d.nomeImobiliaria} · seu acesso à Área do Cliente`, html, texto }
}


// ---- Avisos financeiros da Área do Cliente -----------------------------------

interface DadosAvisoFinanceiro {
  nomeImobiliaria: string
  nomeCliente: string
  /** MM/AAAA, já formatada: o e-mail não conhece o formato interno AAAA-MM. */
  competencia: string
  /** Link da tela Financeiro do portal. */
  link: string
}

/**
 * Os três avisos abaixo NÃO levam valor em dinheiro, CPF nem dado de outra parte
 * da locação: e-mail fica em caixa de entrada, em backup e em notificação de
 * celular, e a quantia só deve aparecer depois do login. O e-mail diz que há
 * novidade e para onde ir; o detalhe mora no portal.
 */
function avisoFinanceiro(d: DadosAvisoFinanceiro, corpoHtml: string[], corpoTexto: string[], assunto: string, rotulo: string): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const nome = esc(d.nomeCliente.split(' ')[0] || d.nomeCliente)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Olá, ${nome}.</p>`,
      ...corpoHtml,
      botao(d.link, rotulo),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    `Você recebeu este e-mail porque tem acesso à Área do Cliente da ${imob}.` +
      ' Se não reconhece este contato, responda a este e-mail.',
  )
  const texto = [
    `Olá, ${d.nomeCliente.split(' ')[0] || d.nomeCliente}.`,
    '',
    ...corpoTexto,
    '',
    d.link,
    '',
    `Você recebeu este e-mail porque tem acesso à Área do Cliente da ${d.nomeImobiliaria}.`,
    'Se não reconhece este contato, responda a este e-mail.',
  ].join('\n')
  return { assunto, html, texto }
}

/** A imobiliária anexou o boleto de uma cobrança. */
export function emailBoletoDisponivel(d: DadosAvisoFinanceiro & { vencimento: string }): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  return avisoFinanceiro(
    d,
    [
      `<p style="margin:0 0 14px">A <b>${imob}</b> disponibilizou o boleto de <b>${esc(d.competencia)}</b>,`,
      ` com vencimento em <b>${esc(d.vencimento)}</b>.</p>`,
      '<p style="margin:0">Você pode baixá-lo na Área do Cliente:</p>',
    ],
    [`A ${d.nomeImobiliaria} disponibilizou o boleto de ${d.competencia}, com vencimento em ${d.vencimento}.`, '', 'Baixe na Área do Cliente:'],
    `Boleto de ${d.competencia} disponível`,
    'Ver o boleto',
  )
}

/** O comprovante enviado pelo cliente foi conferido e aceito: a baixa foi dada. */
export function emailComprovanteAceito(d: DadosAvisoFinanceiro): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  return avisoFinanceiro(
    d,
    [
      `<p style="margin:0 0 14px">A <b>${imob}</b> conferiu o comprovante que você enviou e`,
      ` confirmou o pagamento de <b>${esc(d.competencia)}</b>. Obrigado!</p>`,
      '<p style="margin:0">Acompanhe na Área do Cliente:</p>',
    ],
    [`A ${d.nomeImobiliaria} conferiu o comprovante que você enviou e confirmou o pagamento de ${d.competencia}.`, '', 'Acompanhe na Área do Cliente:'],
    `Pagamento de ${d.competencia} confirmado`,
    'Ver meu financeiro',
  )
}

/** O comprovante foi aceito, mas a cobrança segue com saldo (multa e juros, pagamento parcial). Sem valor: ele fica no portal. */
export function emailPagamentoRegistrado(d: DadosAvisoFinanceiro): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  return avisoFinanceiro(
    d,
    [
      `<p style="margin:0 0 14px">A <b>${imob}</b> conferiu o comprovante que você enviou e`,
      ` registrou o pagamento de <b>${esc(d.competencia)}</b>.</p>`,
      '<p style="margin:0 0 14px">Ainda há saldo em aberto nesta cobrança.</p>',
      '<p style="margin:0">Veja os detalhes na Área do Cliente:</p>',
    ],
    [`A ${d.nomeImobiliaria} conferiu o comprovante que você enviou e registrou o pagamento de ${d.competencia}.`, '', 'Ainda há saldo em aberto nesta cobrança.', '', 'Veja os detalhes na Área do Cliente:'],
    `Pagamento de ${d.competencia} registrado`,
    'Ver meu financeiro',
  )
}

/**
 * O comprovante foi recusado. O motivo é texto digitado por um operador do painel
 * e entra no corpo: passa por `esc` como todo dado de terceiro.
 */
export function emailComprovanteRecusado(d: DadosAvisoFinanceiro & { motivo: string }): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  return avisoFinanceiro(
    d,
    [
      `<p style="margin:0 0 14px">A <b>${imob}</b> não aceitou o comprovante que você enviou`,
      ` para <b>${esc(d.competencia)}</b>.</p>`,
      `<p style="margin:0 0 14px"><b>Motivo:</b> ${esc(d.motivo)}</p>`,
      '<p style="margin:0">Você pode enviar um novo comprovante na Área do Cliente:</p>',
    ],
    [`A ${d.nomeImobiliaria} não aceitou o comprovante que você enviou para ${d.competencia}.`, '', `Motivo: ${d.motivo}`, '', 'Envie um novo comprovante na Área do Cliente:'],
    `Comprovante de ${d.competencia} não aceito`,
    'Enviar novo comprovante',
  )
}


// ---- Avisos de lead para a imobiliária --------------------------------------

/** Lead como o aviso precisa dele: só o que ajuda a responder rápido. */
export interface LeadDoAviso {
  nome: string
  /** Telefone sem DDI, só dígitos — o formato que o formulário público grava. */
  telefone: string
  mensagem: string | null
  /** Rótulo já traduzido ("Quer comprar"), vindo de `shared/models/lead`. */
  tipo: string
  imovel: { codigo: string; titulo: string } | null
}

/**
 * Link de WhatsApp para a imobiliária responder o lead com um toque.
 *
 * É o motivo de o aviso existir: o lead de 09/09 na OLMI ficou sem resposta
 * porque ninguém abriu o painel. Um e-mail que obriga a abrir o painel para
 * achar o telefone repete metade do problema; o link leva direto à conversa, já
 * com a primeira frase escrita.
 *
 * O telefone do formulário vem sem DDI (ver `isValidBrPhone`); o `wa.me` exige
 * o DDI, e sem ele abre a conversa com um número de outro país.
 */
export function linkWhatsappDoLead(lead: LeadDoAviso, nomeImobiliaria: string): string {
  const primeiroNome = lead.nome.split(' ')[0] || lead.nome
  const sobre = lead.imovel ? ` sobre o imóvel ${lead.imovel.codigo}` : ''
  const texto = `Olá, ${primeiroNome}! Aqui é da ${nomeImobiliaria}. Recebemos seu contato pelo site${sobre}.`
  return `https://wa.me/55${lead.telefone}?text=${encodeURIComponent(texto)}`
}

interface DadosNovoLead {
  nomeImobiliaria: string
  lead: LeadDoAviso
  /** Quadro de leads no painel. `null` quando não há endereço a afirmar. */
  urlPainel: string | null
}

/**
 * "Chegou um lead" — para quem atende na imobiliária.
 *
 * O assunto carrega o nome do cliente e o imóvel porque é o que aparece na
 * notificação do celular: quem lê só a prévia precisa saber que é um contato
 * novo e sobre o quê, sem abrir.
 */
export function emailNovoLead(d: DadosNovoLead): CorpoEmail {
  const { lead } = d
  const tel = formatBrPhone(lead.telefone)
  const wa = linkWhatsappDoLead(lead, d.nomeImobiliaria)
  const sobre = lead.imovel ? `${lead.imovel.codigo} · ${lead.imovel.titulo}` : null

  const linhas: [string, string][] = [
    ['Nome', lead.nome],
    ['Telefone', tel],
    ['Interesse', lead.tipo],
    ...(sobre ? ([['Imóvel', sobre]] as [string, string][]) : []),
  ]

  const tabela = [
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 6px;font-size:15px">',
    ...linhas.map(
      ([k, v]) =>
        `<tr><td style="color:#6b7280;padding:3px 14px 3px 0;vertical-align:top">${esc(k)}</td>` +
        `<td style="padding:3px 0"><b>${esc(v)}</b></td></tr>`,
    ),
    '</table>',
  ].join('')

  const html = moldura(
    [
      `<p style="margin:0 0 16px">Chegou um contato novo pelo site da <b>${esc(d.nomeImobiliaria)}</b>.</p>`,
      tabela,
      lead.mensagem
        ? `<p style="margin:14px 0 0;padding:12px 14px;background:#f3f5f2;border-radius:8px;white-space:pre-wrap">${esc(lead.mensagem)}</p>`
        : '',
      botao(wa, 'Responder no WhatsApp'),
      d.urlPainel
        ? `<p style="margin:0;font-size:14px"><a href="${esc(d.urlPainel)}" style="color:#111827">Abrir no quadro de leads</a></p>`
        : '',
    ].join(''),
    'Quanto antes o primeiro retorno, maior a chance de o contato virar visita.' +
      ' Depois de responder, mova o lead para “Em contato” no painel — assim ele sai do lembrete diário.',
  )

  const texto = [
    `Chegou um contato novo pelo site da ${d.nomeImobiliaria}.`,
    '',
    ...linhas.map(([k, v]) => `${k}: ${v}`),
    ...(lead.mensagem ? ['', 'Mensagem:', lead.mensagem] : []),
    '',
    'Responder no WhatsApp:',
    wa,
    ...(d.urlPainel ? ['', 'Quadro de leads:', d.urlPainel] : []),
    '',
    'Depois de responder, mova o lead para "Em contato" no painel — assim ele sai do lembrete diário.',
  ].join('\n')

  const assuntoSobre = lead.imovel ? ` · ${lead.imovel.codigo}` : ''
  return { assunto: `Novo lead: ${lead.nome}${assuntoSobre}`, html, texto }
}

interface DadosLeadsParados {
  nomeImobiliaria: string
  leads: (LeadDoAviso & { recebidoEm: string })[]
  urlPainel: string | null
}

/**
 * Lembrete diário: leads que ninguém tocou desde que chegaram.
 *
 * É a segunda rede. O aviso imediato pode cair no spam, chegar num fim de
 * semana ou ser lido e esquecido; este volta a aparecer até alguém mexer no
 * lead — o que é exatamente o sinal de que ele foi atendido.
 */
export function emailLeadsParados(d: DadosLeadsParados): CorpoEmail {
  const n = d.leads.length
  const titulo = n === 1 ? '1 lead ainda sem resposta' : `${n} leads ainda sem resposta`

  const itens = d.leads.map((l) => {
    const wa = linkWhatsappDoLead(l, d.nomeImobiliaria)
    const sobre = l.imovel ? ` · ${l.imovel.codigo}` : ''
    return {
      html:
        '<tr><td style="padding:10px 0;border-top:1px solid #e5e7eb">' +
        `<b>${esc(l.nome)}</b>${esc(sobre)}<br>` +
        `<span style="color:#6b7280;font-size:13px">${esc(formatBrPhone(l.telefone))} · chegou em ${esc(l.recebidoEm)}</span><br>` +
        `<a href="${esc(wa)}" style="color:#111827;font-size:14px">Responder no WhatsApp</a>` +
        '</td></tr>',
      texto: `- ${l.nome}${sobre} · ${formatBrPhone(l.telefone)} · chegou em ${l.recebidoEm}\n  ${wa}`,
    }
  })

  const html = moldura(
    [
      `<p style="margin:0 0 6px">Estes contatos chegaram pelo site da <b>${esc(d.nomeImobiliaria)}</b>`,
      ' e continuam como “Novo” no painel, sem nenhuma alteração há mais de um dia.</p>',
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:10px 0 0;font-size:15px">',
      ...itens.map((i) => i.html),
      '</table>',
      d.urlPainel ? botao(d.urlPainel, 'Abrir o quadro de leads') : '',
    ].join(''),
    'Este lembrete sai uma vez por dia. Um lead deixa de aparecer quando muda de etapa' +
      ' ou recebe qualquer anotação no painel.',
  )

  const texto = [
    `${titulo} — ${d.nomeImobiliaria}`,
    '',
    'Estes contatos continuam como "Novo" no painel, sem alteração há mais de um dia:',
    '',
    ...itens.map((i) => i.texto),
    ...(d.urlPainel ? ['', 'Quadro de leads:', d.urlPainel] : []),
    '',
    'Um lead deixa de aparecer quando muda de etapa ou recebe qualquer anotação no painel.',
  ].join('\n')

  return { assunto: `${d.nomeImobiliaria} · ${titulo}`, html, texto }
}

interface DadosAcessoPainel {
  nomeImobiliaria: string
  link: string
}

/**
 * Convite de usuário do painel (MELHORIA 01).
 *
 * Antes o painel só mostrava o link na tela, "uma vez", para quem convidou
 * mandar por WhatsApp. Duas coisas davam errado: o link morria na prévia do
 * WhatsApp (BUG-FUN-03) e, perdido o link, não havia como reenviar. Pelo
 * e-mail o convite chega direto a quem foi convidado, com o nome da
 * imobiliária no assunto — é o que a pessoa reconhece.
 */
export function emailConvitePainel(d: DadosAcessoPainel): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Você foi convidado para o painel da <b>${imob}</b>,`,
      ' onde a equipe cuida dos imóveis, dos contatos e dos contratos.</p>',
      '<p style="margin:0">Para entrar, crie sua senha:</p>',
      botao(d.link, 'Criar minha senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'O link vale uma vez só e por pouco tempo. Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    `Você recebeu este e-mail porque alguém da ${imob} te convidou. Se não esperava por isso, ignore — sem a senha, ninguém entra.`,
  )
  const texto = [
    `Você foi convidado para o painel da ${d.nomeImobiliaria}.`,
    '',
    'Crie sua senha neste endereço (vale uma vez só e por pouco tempo):',
    d.link,
    '',
    `Se não esperava por este convite, ignore — sem a senha, ninguém entra.`,
  ].join('\n')
  return { assunto: `${d.nomeImobiliaria} · convite para o painel`, html, texto }
}

/**
 * "Esqueci minha senha" do painel (MELHORIA 03). Mesma regra do e-mail do
 * portal: diz o que fazer se a pessoa NÃO pediu, para ninguém concluir que foi
 * invadido e ligar desesperado.
 */
export function emailRecuperacaoSenhaPainel(d: DadosAcessoPainel): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Recebemos um pedido para redefinir a sua senha do painel da <b>${imob}</b>.</p>`,
      '<p style="margin:0">Para criar uma nova senha:</p>',
      botao(d.link, 'Criar nova senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'O link vale uma vez só e por pouco tempo. Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    'Se você não pediu isso, ignore este e-mail — sua senha atual continua valendo.',
  )
  const texto = [
    `Recebemos um pedido para redefinir a sua senha do painel da ${d.nomeImobiliaria}.`,
    '',
    'Crie uma nova senha neste endereço (vale uma vez só e por pouco tempo):',
    d.link,
    '',
    'Se você não pediu isso, ignore este e-mail — sua senha atual continua valendo.',
  ].join('\n')
  return { assunto: `${d.nomeImobiliaria} · redefinir sua senha do painel`, html, texto }
}

export interface DadosCodigoGestao {
  nomeImobiliaria: string
  /** 6 dígitos. Só no corpo: o assunto aparece na notificação e no log de falha do envio. */
  codigo: string
}

/**
 * Código do 2º fator do painel de gestão. O código fica fora do assunto: o
 * assunto vai para o log quando o envio falha (`mailer.ts`) e aparece na tela
 * bloqueada do celular de quem estiver por perto.
 */
export function emailCodigoGestao(d: DadosCodigoGestao): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Seu código para entrar no painel de gestão da <b>${imob}</b>:</p>`,
      `<p style="margin:0 0 14px;font-size:28px;font-weight:700;letter-spacing:6px">${esc(d.codigo)}</p>`,
      '<p style="margin:0;color:#6b7280;font-size:13px">Vale por 10 minutos e uma vez só.</p>',
    ].join(''),
    'Se você não tentou entrar agora, alguém sabe a sua senha: troque-a e avise a imobiliária. Sem este código, ninguém entra.',
  )
  const texto = [
    `Seu código para entrar no painel de gestão da ${d.nomeImobiliaria}: ${d.codigo}`,
    '',
    'Vale por 10 minutos e uma vez só.',
    'Se você não tentou entrar agora, alguém sabe a sua senha: troque-a e avise a imobiliária.',
  ].join('\n')
  return { assunto: `${d.nomeImobiliaria} · código de acesso`, html, texto }
}

export interface DadosConviteGestao {
  nomeImobiliaria: string
  link: string
  perfil: string
}

/** Recuperação de senha do painel de gestão: link de uso único e curta duração, a senha antiga segue valendo até o uso. */
export function emailRecuperacaoSenhaGestao(d: { nomeImobiliaria: string; link: string }): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Recebemos um pedido para criar uma nova senha no painel de gestão da <b>${imob}</b>.</p>`,
      '<p style="margin:0">Para continuar, use o botão abaixo:</p>',
      botao(d.link, 'Criar nova senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'O link vale uma vez só e por pouco tempo. Depois de trocar a senha, todos os acessos abertos saem, e o próximo login pede o código enviado por e-mail. Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    `Você recebeu este e-mail porque alguém pediu a recuperação de senha com o seu endereço. Se não foi você, ignore — a senha atual continua valendo e ninguém entra sem ela.`,
  )
  const texto = [
    `Recebemos um pedido para criar uma nova senha no painel de gestão da ${d.nomeImobiliaria}.`,
    '',
    'Crie a nova senha neste endereço (vale uma vez só, por pouco tempo):',
    d.link,
    '',
    'Depois de trocar, todos os acessos abertos saem e o próximo login pede o código por e-mail.',
    'Se não foi você, ignore — a senha atual continua valendo.',
  ].join('\n')
  return { assunto: `${d.nomeImobiliaria} · nova senha do painel de gestão`, html, texto }
}

/** Convite para o painel de gestão: link de uso único, 72 h, perfil já definido por quem convidou. */
export function emailConviteGestao(d: DadosConviteGestao): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Você foi convidado para o painel de gestão da <b>${imob}</b>,`,
      ` com o perfil <b>${esc(d.perfil)}</b>.</p>`,
      '<p style="margin:0">Para entrar, crie sua senha:</p>',
      botao(d.link, 'Criar minha senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'O link vale uma vez só, por 72 horas. Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    `Você recebeu este e-mail porque alguém da ${imob} te convidou. Se não esperava por isso, ignore — sem a senha, ninguém entra.`,
  )
  const texto = [
    `Você foi convidado para o painel de gestão da ${d.nomeImobiliaria}, com o perfil ${d.perfil}.`,
    '',
    'Crie sua senha neste endereço (vale uma vez só, por 72 horas):',
    d.link,
    '',
    'Se não esperava por este convite, ignore — sem a senha, ninguém entra.',
  ].join('\n')
  return { assunto: `${d.nomeImobiliaria} · convite para o painel de gestão`, html, texto }
}

export interface DadosVistoriaPublicada {
  imobiliaria: string
  imovel: string
  tipo: 'entrada' | 'saida'
  /** Já formatado no fuso da imobiliária («dd/mm/aaaa hh:mm»): o template não sabe de fuso. */
  prazoAte: string
  link: string
  /** Número do adendo, quando o e-mail é o da correção que reabre a ciência; ausente na publicação do laudo. */
  adendo?: number
}

/**
 * Vistoria publicada para o inquilino conferir. É este e-mail que abre o prazo de ciência, então ele diz
 * o prazo com data e hora: «5 dias» sem data deixaria o inquilino contando a partir de quando abriu.
 *
 * Sem nome de ninguém: o endereço do e-mail é o do vínculo, mas a caixa pode ser compartilhada, e o laudo
 * (com as partes) mora atrás do login. Imóvel e prazo são o mínimo para reconhecer e agir.
 */
export function emailVistoriaPublicada(d: DadosVistoriaPublicada): CorpoEmail {
  const qual = d.tipo === 'entrada' ? 'de entrada' : 'de saída'
  // O adendo reabre o prazo sobre o laudo corrigido. «Publicou a vistoria» de novo pareceria engano a quem já
  // respondeu, e esconderia que a ciência agora é sobre a correção.
  const adendo = d.adendo !== undefined
  const abertura = adendo ? `corrigiu a vistoria ${qual} do imóvel` : `publicou a vistoria ${qual} do imóvel`
  const sufixo = adendo ? ` (adendo ${d.adendo})` : ''
  const conferir = adendo
    ? 'Confira o que mudou e por quê, item a item.'
    : 'Confira as fotos e a descrição de cada cômodo.'
  const html = moldura(
    [
      `<p style="margin:0 0 14px">A <b>${esc(d.imobiliaria)}</b> ${abertura} <b>${esc(d.imovel)}</b>${sufixo}.</p>`,
      `<p style="margin:0 0 14px">${conferir} Você pode aceitar ou contestar até <b>${esc(d.prazoAte)}</b>`,
      ' (horário de Mato Grosso do Sul). Sem resposta até lá, a vistoria é considerada aprovada.</p>',
      botao(d.link, 'Conferir a vistoria'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    `Você recebeu este e-mail porque tem acesso à Área do Cliente da ${esc(d.imobiliaria)}.` +
      ' Se não reconhece este contato, responda a este e-mail.',
  )
  const texto = [
    `A ${d.imobiliaria} ${abertura} ${d.imovel}${sufixo}.`,
    '',
    `${conferir} Você pode aceitar ou contestar até ${d.prazoAte} (horário de Mato Grosso do Sul).`,
    'Sem resposta até lá, a vistoria é considerada aprovada.',
    '',
    d.link,
    '',
    `Você recebeu este e-mail porque tem acesso à Área do Cliente da ${d.imobiliaria}.`,
    'Se não reconhece este contato, responda a este e-mail.',
  ].join('\n')
  const assunto = adendo
    ? `Adendo ${d.adendo} à vistoria ${qual}: confira até ${d.prazoAte.slice(0, 10)}`
    : `Vistoria ${qual} publicada: confira até ${d.prazoAte.slice(0, 10)}`
  return { assunto, html, texto }
}

export interface DadosFimDeAcesso {
  nomeImobiliaria: string
  nomeCliente: string
  imovel: string
  /** Já em «dd/mm/aaaa»: o template não conhece o formato interno nem o fuso. */
  disponivelAte: string
  link: string
}

/**
 * Aviso de que o acesso à locação encerrada vai acabar. Leva a data real e não «em 15 dias»: o e-mail fica
 * na caixa de entrada e é aberto dias depois, e uma contagem relativa estaria errada na hora da leitura.
 *
 * Sem valor, CPF ou dado da outra parte, como os demais avisos do portal: a caixa pode ser compartilhada e o
 * detalhe mora atrás do login. O imóvel é o mínimo para o cliente reconhecer de qual locação se trata.
 */
export function emailFimDeAcesso(d: DadosFimDeAcesso): CorpoEmail {
  const imob = esc(d.nomeImobiliaria)
  const nome = esc(d.nomeCliente.split(' ')[0] || d.nomeCliente)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Olá, ${nome}.</p>`,
      `<p style="margin:0 0 14px">A <b>${imob}</b> encerrou a locação de <b>${esc(d.imovel)}</b>.`,
      ` Você pode consultar os dados e baixar os documentos na Área do Cliente até <b>${esc(d.disponivelAte)}</b>.`,
      ' Depois disso o acesso termina: baixe o que quiser guardar até lá.</p>',
      botao(d.link, 'Abrir a Área do Cliente'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    `Você recebeu este e-mail porque tem acesso à Área do Cliente da ${imob}.` +
      ' Se não reconhece este contato, responda a este e-mail.',
  )
  const texto = [
    `Olá, ${d.nomeCliente.split(' ')[0] || d.nomeCliente}.`,
    '',
    `A ${d.nomeImobiliaria} encerrou a locação de ${d.imovel}.`,
    `Você pode consultar os dados e baixar os documentos na Área do Cliente até ${d.disponivelAte}.`,
    'Depois disso o acesso termina: baixe o que quiser guardar até lá.',
    '',
    d.link,
    '',
    `Você recebeu este e-mail porque tem acesso à Área do Cliente da ${d.nomeImobiliaria}.`,
    'Se não reconhece este contato, responda a este e-mail.',
  ].join('\n')
  return { assunto: `Seu acesso à locação termina em ${d.disponivelAte}`, html, texto }
}

export interface DadosAvisoVistoriaImobiliaria {
  tipo: 'contestacao' | 'ocorrencia'
  imovel: string
  link: string
}

/**
 * Para a imobiliária: o inquilino contestou a vistoria ou relatou um problema no imóvel. Sem o nome dele e sem
 * o texto do relato: o e-mail da imobiliária costuma ser uma caixa de vários; o detalhe fica no /gestao.
 */
export function emailAvisoVistoriaImobiliaria(d: DadosAvisoVistoriaImobiliaria): CorpoEmail {
  // O endereço é texto livre do painel e vai ao ASSUNTO: `esc` cuida do HTML, mas uma quebra de linha no
  // assunto vira cabeçalho novo em provedor que monta o MIME à mão (`Bcc:` injetado). Uma linha só, sem
  // caractere de controle, em todas as saídas — tirar só do assunto deixaria a linha falsa no texto.
  const imovel = umaLinha(d.imovel)
  const frase = d.tipo === 'contestacao' ? 'O inquilino contestou a vistoria do imóvel' : 'O inquilino relatou um problema no imóvel'
  const html = moldura(
    [`<p style="margin:0 0 14px">${frase} <b>${esc(imovel)}</b>.</p>`, botao(d.link, 'Abrir a locação')].join(''),
    'Aviso automático da Área do Cliente.',
  )
  const texto = [`${frase} ${imovel}.`, '', d.link].join('\n')
  const assunto = d.tipo === 'contestacao' ? `Vistoria contestada: ${imovel}` : `Problema relatado: ${imovel}`
  return { assunto, html, texto }
}

interface DadosClassificados {
  /** Nome do site de classificados (o do tenant). */
  nomeSite: string
  link: string
}

/**
 * Confirmação do cadastro de anunciante. Sem o nome da pessoa de propósito: ele vem
 * de um formulário público, e um e-mail com texto digitado por terceiro, saindo do
 * nosso domínio para a caixa de outra pessoa, é ferramenta de phishing.
 */
export function emailConfirmarCadastroAnunciante(d: DadosClassificados): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Recebemos um cadastro de anunciante no <b>${site}</b> com este e-mail.</p>`,
      '<p style="margin:0">Para confirmar que o endereço é seu e começar a anunciar:</p>',
      botao(d.link, 'Confirmar meu e-mail'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    'Se não foi você, ignore este e-mail: sem a confirmação, nada é publicado.',
  )
  const texto = [
    `Recebemos um cadastro de anunciante no ${d.nomeSite} com este e-mail.`,
    '',
    'Para confirmar que o endereço é seu e começar a anunciar, abra:',
    d.link,
    '',
    'Se não foi você, ignore este e-mail: sem a confirmação, nada é publicado.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · confirme seu e-mail`, html, texto }
}

/**
 * Segundo cadastro de quem ainda não confirmou o primeiro. O link é de recuperação, não
 * de signup: abrir confirma o e-mail e pede a senha ali, porque a do formulário não vale
 * para uma conta que já existia (ver `cadastro.post.ts`).
 */
export function emailConcluirCadastroAnunciante(d: DadosClassificados): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Você já tinha começado um cadastro de anunciante no <b>${site}</b> com este e-mail.</p>`,
      '<p style="margin:0">Para confirmar o endereço e criar a senha que vai usar para entrar:</p>',
      botao(d.link, 'Confirmar e criar senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'O link vale uma vez só e por pouco tempo. Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    'Se não foi você, ignore este e-mail: sem a confirmação, nada é publicado.',
  )
  const texto = [
    `Você já tinha começado um cadastro de anunciante no ${d.nomeSite} com este e-mail.`,
    '',
    'Para confirmar o endereço e criar a senha que vai usar para entrar, abra:',
    d.link,
    '',
    'O link vale uma vez só e por pouco tempo.',
    'Se não foi você, ignore este e-mail: sem a confirmação, nada é publicado.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · conclua seu cadastro`, html, texto }
}

/**
 * Conta criada em nome do proprietário pela equipe (cadastro assistido): o link é o
 * convite de uso único do Auth, e abrir a tela é o momento do aceite dos termos.
 */
export function emailAssumirConta(d: DadosClassificados): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">A equipe do <b>${site}</b> criou, a seu pedido, uma conta de anunciante em seu nome.</p>`,
      '<p style="margin:0">Para assumir a conta, definir sua senha e aceitar os termos:</p>',
      botao(d.link, 'Assumir minha conta'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    'O link vale uma vez e por pouco tempo. Se expirar, responda a este e-mail e a equipe manda um novo.',
  )
  const texto = [
    `A equipe do ${d.nomeSite} criou, a seu pedido, uma conta de anunciante em seu nome.`,
    '',
    'Para assumir a conta, definir sua senha e aceitar os termos, abra:',
    d.link,
    '',
    'O link vale uma vez e por pouco tempo. Se expirar, responda a este e-mail e a equipe manda um novo.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · assuma sua conta de anunciante`, html, texto }
}

/**
 * Anúncio saiu do ar por vencer os 30 dias. Sem o nome da pessoa e sem endereço ou título do imóvel: só o código,
 * que é público. Os dois botões levam à tela do anúncio com a intenção na query: o login é de lá, e o e-mail
 * não carrega credencial nenhuma.
 */
export function emailAnuncioSaiuDoAr(d: { nomeSite: string; codigo: string; linkRenovar: string; linkEncerrar: string }): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Seu anúncio <b>${esc(d.codigo)}</b> no <b>${site}</b> completou 30 dias e saiu do ar.</p>`,
      '<p style="margin:0">O que aconteceu com o imóvel?</p>',
      botao(d.linkRenovar, 'Ainda está disponível, renovar'),
      botao(d.linkEncerrar, 'Já aluguei ou vendi'),
      '<p style="margin:0;color:#6b7280;font-size:13px">Se nada for feito, o anúncio é apagado em 30 dias.</p>',
    ].join(''),
    `Você recebeu este e-mail porque anunciou no ${site}.`,
  )
  const texto = [
    `Seu anúncio ${d.codigo} no ${d.nomeSite} completou 30 dias e saiu do ar.`,
    '',
    'Ainda está disponível? Renove:',
    d.linkRenovar,
    '',
    'Já alugou ou vendeu? Avise:',
    d.linkEncerrar,
    '',
    'Se nada for feito, o anúncio é apagado em 30 dias.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · seu anúncio ${d.codigo} saiu do ar`, html, texto }
}

/**
 * Anúncio apagado ao fim do prazo (fotos incluídas). Só o código: o resto já não existe. `contaApagada`: era o último
 * anúncio e a conta saiu junto (ciclo), então o link leva ao cadastro e o texto diz isso; dizer "entre e anuncie de
 * novo" a quem não tem mais login seria um beco.
 */
export function emailAnuncioApagado(d: { nomeSite: string; codigo: string; link: string; contaApagada?: boolean }): CorpoEmail {
  const site = esc(d.nomeSite)
  const conta = d.contaApagada
    ? 'Era o seu último anúncio, então a sua conta de anunciante também foi apagada, com nome, e-mail e WhatsApp. Para anunciar de novo, é preciso fazer um novo cadastro:'
    : 'Se o imóvel continua disponível, é só anunciar de novo:'
  const html = moldura(
    [
      `<p style="margin:0 0 14px">O anúncio <b>${esc(d.codigo)}</b> do <b>${site}</b> foi apagado, com as fotos, ao fim do prazo.</p>`,
      `<p style="margin:0">${conta}</p>`,
      botao(d.link, d.contaApagada ? 'Fazer um novo cadastro' : 'Fazer um novo anúncio'),
    ].join(''),
    `Você recebeu este e-mail porque anunciou no ${site}.`,
  )
  const texto = [`O anúncio ${d.codigo} do ${d.nomeSite} foi apagado, com as fotos, ao fim do prazo.`, '', conta, d.link].join('\n')
  return { assunto: `${d.nomeSite} · anúncio ${d.codigo} apagado`, html, texto }
}

/**
 * "Você já tem conta", SEM token: resposta do cadastro a um e-mail que já existe.
 * Mandar link de acesso aí entregaria uma credencial a quem digitou o e-mail alheio.
 */
export function emailContaJaExiste(d: { nomeSite: string; urlEntrar: string; urlRecuperar: string }): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Alguém tentou cadastrar este e-mail como anunciante no <b>${site}</b>, mas você já tem uma conta.</p>`,
      '<p style="margin:0">Entre com o e-mail e a senha que você já usa:</p>',
      botao(d.urlEntrar, 'Entrar'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      `Não lembra a senha? <a href="${esc(d.urlRecuperar)}" style="color:#6b7280">Crie uma nova aqui</a>.</p>`,
    ].join(''),
    'Se não foi você, ignore este e-mail: sua conta e sua senha continuam como estão.',
  )
  const texto = [
    `Alguém tentou cadastrar este e-mail como anunciante no ${d.nomeSite}, mas você já tem uma conta.`,
    '',
    'Entre com o e-mail e a senha que você já usa:',
    d.urlEntrar,
    '',
    `Não lembra a senha? Crie uma nova em ${d.urlRecuperar}`,
    '',
    'Se não foi você, ignore este e-mail: sua conta e sua senha continuam como estão.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · você já tem conta`, html, texto }
}

/**
 * Cadastro recusado pelo Auth por senha fraca. A resposta HTTP do cadastro é a mesma de
 * qualquer outro caso (anti-enumeração); quem fica sabendo do motivo é o dono do e-mail.
 */
export function emailSenhaFraca(d: { nomeSite: string; urlCadastro: string }): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Não conseguimos criar sua conta de anunciante no <b>${site}</b> porque a senha é fraca demais.</p>`,
      '<p style="margin:0">Tente de novo com uma senha mais forte (mais longa e menos comum):</p>',
      botao(d.urlCadastro, 'Tentar de novo'),
    ].join(''),
    'Se não foi você, ignore este e-mail: nenhuma conta foi criada.',
  )
  const texto = [
    `Não conseguimos criar sua conta de anunciante no ${d.nomeSite} porque a senha é fraca demais.`,
    '',
    'Tente de novo com uma senha mais forte (mais longa e menos comum):',
    d.urlCadastro,
    '',
    'Se não foi você, ignore este e-mail: nenhuma conta foi criada.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · não criamos sua conta`, html, texto }
}

/**
 * Aviso interno de item novo na fila de moderação. Só o tipo, a referência do anúncio e o link da tela: sem
 * nome, e-mail nem WhatsApp do anunciante. O destinatário abre a tela, que exige login, para ver o resto.
 * Quem escreve o corpo é o sistema; `esc` cobre o link por hábito.
 */
export function emailNovoNaFila(d: {
  nomeSite: string
  tipo: 'anuncio' | 'edicao' | 'denuncia'
  propertyId: string
  link: string
}): CorpoEmail {
  const oQue = { anuncio: 'um anúncio novo', edicao: 'uma edição de anúncio no ar', denuncia: 'uma denúncia' }[d.tipo]
  const assuntoTipo = { anuncio: 'anúncio novo', edicao: 'edição', denuncia: 'denúncia' }[d.tipo]
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Há <b>${oQue}</b> esperando moderação no <b>${esc(d.nomeSite)}</b>.</p>`,
      `<p style="margin:0 0 6px;color:#6b7280;font-size:13px">Referência: ${esc(d.propertyId)}</p>`,
      botao(d.link, 'Abrir a moderação'),
    ].join(''),
    'Aviso interno: o conteúdo só aparece na tela de moderação, com login.',
  )
  const texto = [
    `Há ${oQue} esperando moderação no ${d.nomeSite}.`,
    `Referência: ${d.propertyId}`,
    '',
    'Abrir a moderação:',
    d.link,
  ].join('\n')
  return { assunto: `${d.nomeSite} · ${assuntoTipo} para moderar`, html, texto }
}

/**
 * Anúncio aprovado. Só o código (público) e o link do painel do anunciante: sem nome da pessoa nem dado do imóvel,
 * pelo mesmo motivo dos outros e-mails de classificados (nada digitado por terceiro no nosso domínio).
 */
export function emailAnuncioAprovado(d: { nomeSite: string; codigo: string; link: string }): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Seu anúncio <b>${esc(d.codigo)}</b> foi aprovado e já está no ar no <b>${site}</b>.</p>`,
      '<p style="margin:0">Ele fica no ar por 30 dias. Você pode acompanhar e editar por aqui:</p>',
      botao(d.link, 'Ver meu anúncio'),
    ].join(''),
    `Você recebeu este e-mail porque anunciou no ${site}.`,
  )
  const texto = [
    `Seu anúncio ${d.codigo} foi aprovado e já está no ar no ${d.nomeSite}.`,
    '',
    'Ele fica no ar por 30 dias. Você pode acompanhar e editar por aqui:',
    d.link,
  ].join('\n')
  return { assunto: `${d.nomeSite} · anúncio ${d.codigo} aprovado`, html, texto }
}

/**
 * Anúncio (ou edição) recusado, com o motivo escrito por quem modera. O motivo é texto livre de uma pessoa da
 * equipe e vai escapado no HTML; no texto puro não há o que escapar. `edicao` muda a frase: o anúncio segue no ar
 * com a versão que já tinha, e quem lê precisa saber disso.
 */
export function emailAnuncioRecusado(d: { nomeSite: string; codigo: string; motivo: string; link: string; edicao?: boolean }): CorpoEmail {
  const site = esc(d.nomeSite)
  const frase = d.edicao
    ? `A alteração que você pediu no anúncio <b>${esc(d.codigo)}</b> do <b>${site}</b> não foi aprovada. O anúncio continua no ar como estava.`
    : `Seu anúncio <b>${esc(d.codigo)}</b> no <b>${site}</b> não foi aprovado.`
  const fraseTexto = d.edicao
    ? `A alteração que você pediu no anúncio ${d.codigo} do ${d.nomeSite} não foi aprovada. O anúncio continua no ar como estava.`
    : `Seu anúncio ${d.codigo} no ${d.nomeSite} não foi aprovado.`
  const html = moldura(
    [
      `<p style="margin:0 0 14px">${frase}</p>`,
      `<p style="margin:0 0 14px"><b>Motivo:</b> ${esc(d.motivo)}</p>`,
      '<p style="margin:0">Você pode corrigir e enviar de novo:</p>',
      botao(d.link, 'Abrir meu anúncio'),
    ].join(''),
    `Você recebeu este e-mail porque anunciou no ${site}.`,
  )
  const texto = [fraseTexto, '', `Motivo: ${d.motivo}`, '', 'Você pode corrigir e enviar de novo:', d.link].join('\n')
  return { assunto: `${d.nomeSite} · anúncio ${d.codigo} não aprovado`, html, texto }
}

/**
 * Recuperação de senha de anunciante. Texto próprio, e não o `emailRecuperacaoSenha`: aquele fala em "Área do
 * Cliente", e quem anuncia nunca ouviu esse nome. Diz o que acontece se a pessoa não pediu, para ninguém concluir
 * que a conta foi invadida.
 */
export function emailRecuperacaoSenhaAnunciante(d: { nomeSite: string; link: string }): CorpoEmail {
  const site = esc(d.nomeSite)
  const html = moldura(
    [
      `<p style="margin:0 0 14px">Recebemos um pedido para redefinir a senha da sua conta de anunciante no <b>${site}</b>.</p>`,
      '<p style="margin:0">Para criar uma nova senha:</p>',
      botao(d.link, 'Criar nova senha'),
      '<p style="margin:0;color:#6b7280;font-size:13px">',
      'O link vale uma vez só e por pouco tempo. Se o botão não funcionar, copie e cole este endereço no navegador:<br>',
      `<span style="word-break:break-all">${esc(d.link)}</span></p>`,
    ].join(''),
    'Se você não pediu isso, ignore este e-mail: sua senha atual continua valendo.',
  )
  const texto = [
    `Recebemos um pedido para redefinir a senha da sua conta de anunciante no ${d.nomeSite}.`,
    '',
    'Para criar uma nova senha:',
    d.link,
    '',
    'O link vale uma vez só e por pouco tempo.',
    'Se você não pediu isso, ignore este e-mail: sua senha atual continua valendo.',
  ].join('\n')
  return { assunto: `${d.nomeSite} · redefinir a senha de anunciante`, html, texto }
}
