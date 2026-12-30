import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto'

/**
 * Cifra a chave de API do provedor de pagamento de cada imobiliária.
 *
 * A chave do Asaas emite, cancela e estorna cobrança no CNPJ do cliente. Com
 * ela em texto puro no banco, qualquer vazamento do banco — um dump, um backup,
 * um select esquecido num log — vira poder de mexer no dinheiro de quatro
 * imobiliárias. Cifrada, o banco sozinho não basta: falta a chave-mestra, que
 * mora só no ambiente do servidor.
 *
 * AES-256-GCM e não CBC: o GCM AUTENTICA. Um texto cifrado adulterado no banco
 * falha ao decifrar em vez de devolver lixo que viraria cabeçalho HTTP.
 *
 * A chave-mestra passa por sha256 em vez de exigir 32 bytes exatos em base64:
 * um formato rígido é o tipo de coisa que quebra em produção porque alguém
 * colou com uma quebra de linha (ver `segredo.ts`). O custo é nenhum — a
 * entropia vem do valor, e o mínimo de 32 caracteres a garante.
 */

const VERSAO = 'v1'

/**
 * Dois cofres, duas chaves-mestras. `consulta` guarda a senha da Rede Busca e o
 * XML da consulta cadastral (spec 2026-12-17-consulta-rede-busca). Chave separada
 * da de pagamentos de propósito: quem obtiver uma não abre o que a outra cifrou,
 * e trocar uma (que torna ilegível o que ela cifrou) não derruba a outra.
 */
export type Cofre = 'pagamentos' | 'consulta'

const COFRES: Record<Cofre, { nome: string; erro: string }> = {
  pagamentos: {
    nome: 'PAYMENTS_ENCRYPTION_KEY',
    erro: 'A cobrança ainda não está habilitada nesta plataforma. Fale com o suporte.',
  },
  consulta: {
    nome: 'CONSULTA_ENCRYPTION_KEY',
    erro: 'A consulta cadastral ainda não está habilitada nesta plataforma. Fale com o suporte.',
  },
}

function chaveBruta(cofre: Cofre): string {
  const c = COFRES[cofre]
  // Leitura explícita de cada campo, e não `config[campo]`: o guardrail de
  // `segredos-em-runtime.test.ts` procura o nome do campo colado ao helper, e
  // um acesso dinâmico passaria invisível por ele.
  const bruta =
    cofre === 'consulta'
      ? segredoDeRuntime(useRuntimeConfig().consultaEncryptionKey, 'CONSULTA_ENCRYPTION_KEY')
      : segredoDeRuntime(useRuntimeConfig().paymentsEncryptionKey, 'PAYMENTS_ENCRYPTION_KEY')
  if (bruta.length < 32) {
    logError('cofre.chave_ausente', { cofre, dica: `Defina NUXT_${c.nome} (32+ caracteres) e faça redeploy.` })
    throw createError({ statusCode: 503, statusMessage: c.erro })
  }
  return bruta
}

function chaveMestra(cofre: Cofre): Buffer {
  return createHash('sha256').update(chaveBruta(cofre)).digest()
}

export function cifrar(texto: string, cofre: Cofre = 'pagamentos'): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', chaveMestra(cofre), iv)
  const cifrado = Buffer.concat([c.update(texto, 'utf8'), c.final()])
  return [VERSAO, iv.toString('base64'), c.getAuthTag().toString('base64'), cifrado.toString('base64')].join(':')
}

export function decifrar(guardado: string, cofre: Cofre = 'pagamentos'): string {
  const [versao, iv, tag, cifrado] = guardado.split(':')
  if (versao !== VERSAO || !iv || !tag || !cifrado) throw new Error('cofre: formato desconhecido')
  const d = createDecipheriv('aes-256-gcm', chaveMestra(cofre), Buffer.from(iv, 'base64'))
  d.setAuthTag(Buffer.from(tag, 'base64'))
  return Buffer.concat([d.update(Buffer.from(cifrado, 'base64')), d.final()]).toString('utf8')
}

/**
 * Impressão digital do CPF/CNPJ para achar «já consultado» sem guardar o número
 * (a 0063 proíbe a coluna com o documento inteiro, e a 0076 mantém isso).
 *
 * HMAC e não sha256 puro: CPF tem só 11 dígitos, e um sha256 sem segredo se
 * reverte testando todos em minutos. Com a chave fora do banco, um dump sozinho
 * não diz de quem é a linha.
 *
 * A chave sai da mesma chave-mestra da consulta, mas por HKDF com rótulo próprio:
 * cifra e HMAC não usam os mesmos bytes. Trocar a chave-mestra muda todos os
 * HMACs — o reaproveitamento das consultas antigas some, o que é aceitável.
 */
export function hmacDeDocumento(documento: string): string {
  const chave = Buffer.from(hkdfSync('sha256', chaveBruta('consulta'), Buffer.alloc(0), 'consulta-documento-hmac', 32))
  return createHmac('sha256', chave).update(documento.replace(/\D/g, '')).digest('hex')
}

/** sha256 hex — para o segredo do webhook, que só precisa ser COMPARADO. */
export function hashDeSegredo(segredo: string): string {
  return createHash('sha256').update(segredo).digest('hex')
}

/**
 * Segredo novo para o webhook. 48 bytes em base64url = 64 caracteres, dentro
 * da faixa de 32 a 255 que o Asaas exige para o `authToken`.
 */
export function novoSegredoDeWebhook(): string {
  return randomBytes(48).toString('base64url')
}
