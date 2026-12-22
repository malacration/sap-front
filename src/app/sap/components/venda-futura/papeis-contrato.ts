/**
 * Papeis que o backend aceita em cada acao do contrato: rules.yml do sap-rovema mais a conferencia dos controllers.
 * Serve so para nao oferecer um botao que daria 403; quem decide e o backend. Mudou a regra la, muda aqui.
 */
export const PAPEIS_CONTRATO = {
  /** POST {id}/emissao-adiantamentos. vf_adiantamento so na propria filial: a tela nao sabe a filial, o 403 explica. */
  emitirAdiantamentos: ['admin', 'vendedor', 'vendedor_admin', 'vf_adiantamento'],
  /** POST pedido-retirada */
  retirar: ['admin', 'vendedor', 'vendedor_admin'],
  /** POST troca */
  trocar: ['admin', 'vendedor', 'vendedor_admin'],
  /** POST {id}/vincular-devolucao */
  vincularDevolucao: ['admin'],
  /** POST /down-payment/contrato-venda-futura/{id}/pix: o controller exige User.isAllCreatePix, que nao inclui admin. */
  gerarPix: ['pix', 'pix_admin'],
  /** GET /pix/checar-chave e /pix/transaction */
  consultarPix: ['admin', 'pix', 'pix_admin'],
} as const;

export type AcaoContrato = keyof typeof PAPEIS_CONTRATO;

export function podeNoContrato(acao: AcaoContrato, temPapel: (papel: string) => boolean): boolean {
  return PAPEIS_CONTRATO[acao].some(temPapel);
}
