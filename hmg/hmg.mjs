/**
 * Homologação local: um Supabase descartável em Docker com a MESMA estrutura da
 * produção e nenhum dado dela.
 *
 *   pnpm hmg subir              sobe, monta e semeia (não faz nada se já estiver de pé)
 *   pnpm hmg zerar              joga fora e monta de novo
 *   pnpm hmg derrubar           desliga e apaga
 *   pnpm hmg conferir <json>    compara a produção de agora com o retrato
 *   pnpm hmg retrato <json>     atualiza o retrato depois de aplicar migration em produção
 *
 * Por que não `supabase db reset` com as migrations: a pasta e o banco
 * divergiram (supabase/migrations/README.md). O que vale é `estrutura.sql`, um
 * retrato conferido objeto por objeto contra a produção; por cima dele rodam só
 * as migrations que ainda não foram aplicadas lá. É a mesma situação que elas
 * vão encontrar no dia, que é o que se quer testar.
 *
 * Passo a passo e o porquê: docs/runbooks/homologacao-docker.md
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { semear } from './semear.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = join(AQUI, '..')
const MIGRATIONS = join(RAIZ, 'supabase/migrations')
const BANCO = 'supabase_db_imob-ai-hmg'
const ENV = join(RAIZ, '.env.hmg')

/**
 * Versão fixa e por `npx`, fora do package.json: como dependência, ela
 * reescrevia centenas de linhas do lockfile do site por causa de uma ferramenta
 * que nunca vai para produção.
 */
const CLI = 'supabase@3.8.0'
/** O que o app não usa. Sem isto são ~2 GB a mais de imagem. */
const FORA = 'studio,imgproxy,logflare,vector,edge-runtime,supavisor,postgres-meta'

function rodar(cmd, args, { input, mostrar = false } = {}) {
  const r = spawnSync(cmd, args, {
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', mostrar ? 'inherit' : 'pipe'],
    // Docker Hub: o registro padrão do CLI (ECR público) limita download anônimo.
    env: { SUPABASE_INTERNAL_IMAGE_REGISTRY: 'docker.io', DO_NOT_TRACK: '1', SUPABASE_TELEMETRY_DISABLED: '1', ...process.env },
  })
  if (r.error) throw new Error(`não consegui rodar ${cmd}: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} falhou:\n${(r.stderr || r.stdout || '').slice(-2000)}`)
  return r.stdout
}

const supabase = (...args) => rodar('npx', ['--yes', CLI, ...args, '--workdir', AQUI])

/** Pelo psql de dentro do container: quem usa não precisa ter Postgres instalado. */
function sql(texto, usuario = 'postgres') {
  return rodar('docker', ['exec', '-i', '-e', 'PGPASSWORD=postgres', BANCO,
    'psql', '-h', '127.0.0.1', '-U', usuario, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input: texto })
}

const ler = (nome) => readFileSync(join(AQUI, nome), 'utf8')
const lerJson = (caminho) => JSON.parse(readFileSync(caminho, 'utf8'))
const impressao = () => JSON.parse(sql(ler('impressao.sql')))

function aplicadas() {
  return ler('aplicadas.txt').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
}

/** Migration que está no repo e ainda não está em produção. */
function pendentes() {
  const ja = new Set(aplicadas())
  return readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !ja.has(f)).sort()
}

export function diferencas(esperado, obtido) {
  const chaves = [...new Set([...Object.keys(esperado), ...Object.keys(obtido)])].sort()
  return chaves.filter((k) => esperado[k] !== obtido[k])
    .map((k) => `${k}: ${!(k in esperado) ? 'sobra' : !(k in obtido) ? 'falta' : 'diferente'}`)
}

function exigirIgual(esperado, obtido, oque) {
  const d = diferencas(esperado, obtido)
  if (d.length) throw new Error(`${oque}:\n  ${d.join('\n  ')}`)
}

const montado = () => sql("select to_regclass('public.tenants') is not null").trim() === 't'

function ligar() {
  try {
    rodar('docker', ['info'])
  } catch {
    throw new Error('O Docker não está rodando. Abra o Docker Desktop (ou suba o `dockerd`) e tente de novo.')
  }
  console.log('Subindo o Supabase local (na primeira vez baixa as imagens)...')
  supabase('start', '-x', FORA)
}

function montar() {
  // `supabase_admin` porque o retrato traz privilégios padrão desse papel. O
  // `drop schema` leva junto os privilégios padrão da imagem: com eles ali, cada
  // tabela nasceria com GRANT ao anon e o banco pareceria mais aberto que o real.
  sql(`drop schema public cascade;\n${ler('estrutura.sql')}`, 'supabase_admin')
  exigirIgual(lerJson(join(AQUI, 'producao.json')), impressao(), 'O banco montado não bate com o retrato da produção')
  for (const arquivo of pendentes()) {
    // Duas vezes: toda migration daqui precisa ser idempotente (CLAUDE.md).
    const texto = readFileSync(join(MIGRATIONS, arquivo), 'utf8')
    for (const vez of [1, 2]) {
      try {
        sql(`begin;\n${texto}\n;commit;`)
      } catch (e) {
        throw new Error(`${arquivo} falhou na ${vez}ª aplicação.\n${e.message}`)
      }
    }
    console.log(`  + ${arquivo} (ainda não está em produção)`)
  }
  sql("notify pgrst, 'reload schema'")
}

function gravarEnv() {
  const saida = supabase('status', '-o', 'env')
  const v = Object.fromEntries([...saida.matchAll(/^([A-Z_0-9]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]))
  if (!v.API_URL || !v.ANON_KEY || !v.SERVICE_ROLE_KEY) throw new Error('O Supabase local não informou URL e chaves.')
  // E-mail, IA, captcha e pagamento vazios DE PROPÓSITO, e não ausentes: assim
  // uma chave real exportada no terminal é a única forma de um teste enviar algo.
  writeFileSync(ENV, `# Gerado por \`pnpm hmg subir\`. Chaves públicas do Supabase local; não valem em lugar nenhum.
SUPABASE_URL=${v.API_URL}
SUPABASE_KEY=${v.ANON_KEY}
SUPABASE_SERVICE_ROLE_KEY=${v.SERVICE_ROLE_KEY}
NUXT_DEFAULT_TENANT=demo
NUXT_PLATFORM_DOMAIN=localhost
RATE_LIMIT_IP_SALT=homologacao
NUXT_GESTAO_OTP_PEPPER=homologacao-local-sem-valor-fora-daqui
NUXT_PUBLIC_GESTAO_BACKEND=http
NUXT_GESTAO_SEM_SEGUNDO_FATOR=true
MAIL_API_KEY=
MAIL_FROM=
NUXT_ANTHROPIC_API_KEY=
NUXT_PUBLIC_TURNSTILE_SITE_KEY=
NUXT_TURNSTILE_SECRET=
`)
  return { url: v.API_URL, chave: v.SERVICE_ROLE_KEY }
}

async function subir() {
  ligar()
  const novo = !montado()
  if (novo) montar()
  const acesso = gravarEnv()
  // Fora do `if`: a semente é idempotente, e refazê-la conserta uma subida
  // interrompida entre montar o banco e semear.
  await semear(acesso)
  console.log(`${novo ? 'Montado e igual à produção' : 'Já estava montado'}. Rode \`pnpm hmg:dev\` e abra http://localhost:3100/?tenant=demo`)
  if (!novo) console.log('Mudou migration? `pnpm hmg zerar` remonta do início.')
}

const derrubar = () => supabase('stop', '--no-backup')

function lerProducao(caminho) {
  if (!caminho || !existsSync(caminho)) {
    throw new Error('Passe o JSON que hmg/impressao.sql devolve quando rodada na PRODUÇÃO (é só leitura).')
  }
  return lerJson(caminho)
}

/** Retrato novo = retrato atual + migrations que entraram. Só grava se bater com a produção. */
function retrato(caminho) {
  const producao = lerProducao(caminho)
  derrubar()
  ligar()
  montar()
  exigirIgual(producao, impressao(), 'Retrato + migrations pendentes não dá a produção de agora; nada foi gravado')
  gravarRetrato()
  writeFileSync(join(AQUI, 'producao.json'), `${JSON.stringify(producao, null, 1)}\n`)
  const novas = pendentes()
  if (novas.length) writeFileSync(join(AQUI, 'aplicadas.txt'), `${ler('aplicadas.txt').trimEnd()}\n${novas.join('\n')}\n`)
  console.log('Retrato atualizado.')
}

function gravarRetrato() {
  const bruto = rodar('docker', ['exec', '-e', 'PGPASSWORD=postgres', BANCO,
    'pg_dump', '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', 'postgres', '--schema-only', '--schema=public'])
  // Cabeçalhos e `\restrict` (chave aleatória) mudam a cada dump e sujariam o diff.
  const limpo = bruto.split('\n').filter((l) => !/^(--|\\(un)?restrict)/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  writeFileSync(join(AQUI, 'estrutura.sql'),
    `-- GERADO por \`pnpm hmg retrato\`. Não edite: a montagem confere contra producao.json.\n${limpo}\n\n${sql(ler('fora-do-public.sql'), 'supabase_admin').trim()}\n`)
}

const comandos = {
  subir,
  derrubar,
  zerar: async () => { derrubar(); await subir() },
  conferir: (arquivo) => {
    exigirIgual(lerJson(join(AQUI, 'producao.json')), lerProducao(arquivo), 'A produção mudou desde o retrato')
    console.log('Produção e retrato são iguais.')
  },
  retrato,
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [nome, ...args] = process.argv.slice(2)
  const comando = Object.hasOwn(comandos, nome ?? '') ? comandos[nome] : null
  try {
    if (!comando) throw new Error(`Uso: pnpm hmg <${Object.keys(comandos).join('|')}>`)
    await comando(...args)
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
