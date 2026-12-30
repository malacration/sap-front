/** Resposta de POST /contrato-venda-futura/troca/previa (TrocaContratoService no sap-service). */

export type BaseFrete = 'RESIDUAL' | 'TABELA' | 'MANUAL' | 'CONTRATO_ABAIXO_MINIMO'
export type TipoFrete = 'ENTREGA' | 'RETIRADA' | 'INDEFINIDO'
export type RegraLiberacao = 'FRETE_TROCA' | 'INADIMPLENCIA_CONTRATO' | 'DESCONTO_CONTRATO'

export interface FreteTabela {
  regiao: string | null
  localidade: number
  distanciaKm: number
  faixaQuantidade: number | null
  valorKm: number | null
  custoTransporte: number
  quantidadeReferencia: number
  minimoEntrega: number | null
  porUnidade: number | null
  regiaoNome?: string | null
}

/** Regiao e localidade do frete (so contrato de entrega); nomes podem faltar no cadastro. */
export interface LocalFrete {
  regiao: string | null
  regiaoNome: string | null
  localidade: number | null
  localidadeNome: string | null
  /** A tabela de frete foi consultada com esta regiao e localidade (quantidade adicionada). */
  usadoNaTabela: boolean
}

export interface ParteFrete {
  quantidade: number
  porUnidade: number
  total: number
  base: BaseFrete
  tabela?: FreteTabela | null
}

export interface BoletoTroca {
  docEntry: number | null
  docNum: number | null
  valor: number
  vencimento: string | null
  vencimentoOriginal?: string | null
}

export interface PreviaTroca {
  contrato: number
  tipoFrete: TipoFrete
  quantidadeAtual: number
  quantidadeNova: number
  quantidadeAdicionada: number
  quantidadeRemovida: number
  produtosAtual: number
  produtosNovo: number
  diferencaProdutos: number
  freteAtual: number
  freteNovo: number
  diferencaFrete: number
  saldoFrete: { freteResidual: number, quantidadeResidual: number, porUnidade: number | null }
  freteRemovido: ParteFrete | null
  freteAdicionado: ParteFrete | null
  diferencaTotal: number
  boletosCancelar: Array<BoletoTroca>
  boletosEmitir: Array<BoletoTroca>
  liberacoesNecessarias: Array<RegraLiberacao>
  liberacoesFaltantes: Array<RegraLiberacao>
  erros: Array<string>
  avisos: Array<string>
  podeConfirmar: boolean
  localFrete?: LocalFrete | null
  /** Hash do plano; volta na confirmacao (PedidoTroca.previaEsperada). */
  assinatura?: string
  /** Condicao (GroupNum) que precifica os produtos novos; em contrato antigo, a do pedido original. */
  condicaoPagamento?: number | null
}

export interface LiberacaoEmitida {
  nonce: string
  regra: RegraLiberacao
  contrato: number
  expiraEm: string
  limite?: number | null
  vencimento?: string | null
  /** Frete por unidade aprovado pelo liberador (FRETE_TROCA): a troca exige este valor. */
  frete?: number | null
}

export const DESCRICAO_LIBERACAO: Record<RegraLiberacao, string> = {
  FRETE_TROCA: 'Frete digitado na troca',
  INADIMPLENCIA_CONTRATO: 'Contrato com adiantamento vencido',
  DESCONTO_CONTRATO: 'Desconto acima do limite da comissão',
}

export const DESCRICAO_BASE_FRETE: Record<BaseFrete, string> = {
  RESIDUAL: 'frete residual do contrato',
  TABELA: 'tabela de frete da região',
  MANUAL: 'frete digitado (liberado)',
  CONTRATO_ABAIXO_MINIMO: 'frete por unidade do contrato (abaixo do mínimo de entrega)',
}
