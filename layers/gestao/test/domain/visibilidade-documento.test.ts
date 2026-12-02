import { describe, expect, test } from 'vitest'
import { definirVisibilidadeDocumento, enviarDocumentoLocacao } from '../../domain/acoes-locacao'
import type { Estado } from '../../domain/acoes'
import { documentosLocacaoSeed } from '../../domain/locacao-seed'
import { ator, estadoCom, ID, locacaoBase, Q } from './fixtures-locacao'

const enviar = (e: Estado, nome: string, categoria: 'locacao' | 'vistoria' | 'financeiro' | 'pessoas', requisito?: string) => {
  const r = enviarDocumentoLocacao(e, { nome, categoria, processoId: ID, tamanho: 1000, requisito }, ator, Q)
  if (!r.ok) throw new Error(r.erro)
  return r.estado
}

describe('documento da locação visível ao cliente', () => {
  test('o envio nasce com o padrão do servidor: contrato e vistoria visíveis, o resto oculto', () => {
    const base = estadoCom(locacaoBase())
    expect(enviar(base, 'contrato.pdf', 'locacao').documentos[0]!.visivelCliente).toBe(true)
    expect(enviar(base, 'laudo.pdf', 'vistoria').documentos[0]!.visivelCliente).toBe(true)
    expect(enviar(base, 'boleto.pdf', 'financeiro').documentos[0]!.visivelCliente).toBe(false)
    expect(enviar(base, 'rg.pdf', 'pessoas', 'locador:rg-cnh').documentos[0]!.visivelCliente).toBe(false)
  })

  test('liga e desliga o documento', () => {
    const e = enviar(estadoCom(locacaoBase()), 'rg.pdf', 'pessoas')
    const id = e.documentos[0]!.id
    const ligado = definirVisibilidadeDocumento(e, id, true)
    expect(ligado.ok && ligado.estado.documentos[0]!.visivelCliente).toBe(true)
    const desligado = ligado.ok && definirVisibilidadeDocumento(ligado.estado, id, false)
    expect(desligado && desligado.ok && desligado.estado.documentos[0]!.visivelCliente).toBe(false)
  })

  test('documento de venda e documento inexistente são recusados', () => {
    const e: Estado = { ...estadoCom(locacaoBase()), documentos: [{ id: 'dv', nome: 'x.pdf', categoria: 'venda', processoId: 'V-2026-0001', estado: 'enviado', tamanho: 1, versoes: 1, enviadoPor: 'a', apagado: null }] }
    expect(definirVisibilidadeDocumento(e, 'dv', true)).toEqual({ ok: false, erro: 'Só documentos de locação aparecem na Área do Cliente.' })
    expect(definirVisibilidadeDocumento(e, 'nao-existe', true)).toEqual({ ok: false, erro: 'Documento não encontrado.' })
  })

  test('documento financeiro é recusado: a Área do Cliente nunca o lista', () => {
    const e = enviar(estadoCom(locacaoBase()), 'boleto.pdf', 'financeiro')
    expect(definirVisibilidadeDocumento(e, e.documentos[0]!.id, true)).toEqual({ ok: false, erro: 'Boletos e comprovantes chegam ao cliente pela cobrança, não por aqui.' })
  })

  test('o seed das locações de exemplo traz a chave em todo documento', () => {
    expect(documentosLocacaoSeed().length).toBeGreaterThan(0)
    expect(documentosLocacaoSeed().every((d) => typeof d.visivelCliente === 'boolean')).toBe(true)
  })
})
