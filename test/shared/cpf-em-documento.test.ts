import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { tipoDeDocumento } from '../../shared/utils/cpf-cnpj'

/**
 * O repositório é público, e um plano chegou a citar o CPF das partes de um
 * contrato de verdade, copiado do material que a imobiliária mandou de exemplo.
 * Ninguém percebeu na revisão: no meio de um texto longo, CPF real e CPF de
 * exemplo são iguais para quem lê.
 *
 * Só olha CPF com dígito verificador válido: número inventado ao acaso quase
 * nunca passa, e assim o teste não reclama de máscara nem de telefone. Nome e
 * endereço continuam dependendo de quem revisa; não há regra que os reconheça.
 */
const FICTICIOS = new Set(['12345678909', '52998224725', '11144477735'])

const RAIZ = join(__dirname, '../..')

function arquivos(pasta: string): string[] {
  return readdirSync(join(RAIZ, pasta), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(md|ts|html|sql)$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
}

function cpfsReais(texto: string): string[] {
  return (texto.match(/(?<![\d.])(?:\d{3}\.\d{3}\.\d{3}-\d{2}|\d{11})(?!\d)/g) ?? []).filter(
    (c) => tipoDeDocumento(c) === 'cpf' && !FICTICIOS.has(c.replace(/\D/g, '')),
  )
}

describe('CPF de pessoa não entra em documento nem em teste', () => {
  test('a busca reconhece um CPF válido fora da lista, com e sem máscara', () => {
    // Montado aqui em partes: escrito inteiro, o próprio arquivo cairia no teste.
    const cpf = ['390', '533', '447'].join('.') + '-05'
    expect(cpfsReais(`locador (${cpf})`)).toEqual([cpf])
    expect(cpfsReais(`doc ${cpf.replace(/\D/g, '')}.`)).toHaveLength(1)
    expect(cpfsReais('ex.: 529.982.247-25')).toEqual([])
  })

  test('nenhum em docs/ nem em test/', () => {
    // Só o caminho na mensagem: o log do CI também é público.
    const achados = ['docs', 'test'].flatMap(arquivos).filter((f) => cpfsReais(readFileSync(f, 'utf8')).length)
    expect(achados.map((f) => f.slice(RAIZ.length + 1))).toEqual([])
  })
})
