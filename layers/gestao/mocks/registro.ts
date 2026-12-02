import gestao from './gestao.mock.ts'
import portal from './portal.mock.ts'

/**
 * A lista de mocks que o Nitro EMPACOTA, no lugar da que o mocker-nuxt 1.0.6 gera.
 *
 * O registro gerado importa cada `*.mock.ts` por URL `file://`. O Nitro trata isso como módulo externo e o
 * entrega ao Node, que carrega o arquivo cru: sem o alias `~~/`, que o domínio do gestão usa
 * (`requisitos.ts`) e o mapper do portal também. O mock carregava, a primeira importação com alias
 * derrubava o middleware do mocker, e com ele TODA requisição do `pnpm dev:gestao` respondia 500. O painel
 * não mostrava, porque o store cai no seed local quando o mock falha (`MockGestaoRepository`).
 *
 * Importado daqui, pelo caminho e não por URL, o arquivo entra no bundle e o alias resolve. O preço é a
 * lista à mão em vez da descoberta da pasta: `test/app/portal-demo.test.ts` cai se um `*.mock.ts` novo
 * ficar de fora. O `nuxt.config` do layer aponta o `#mock-registry` para cá.
 */
export default [
  { file: 'layers/gestao/mocks/gestao.mock.ts', definitions: gestao },
  { file: 'layers/gestao/mocks/portal.mock.ts', definitions: portal },
]
