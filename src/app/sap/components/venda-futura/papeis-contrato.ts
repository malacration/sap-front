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

/** O que GET /me diz de quem esta logado. */
export interface QuemUsa { id: string; origin: string; bussinesPlace: number[]; salesPersonCode?: number | null; }

/**
 * POST {id}/encerrar: admin, o vendedor dono do contrato e vendedor_admin na propria filial.
 * `usuario`: undefined enquanto o /me nao respondeu (nao oferece ainda); null se falhou (vale so o papel, o 403 explica).
 */
export function podeCancelarContrato(
  contrato: { U_vendedor: number; U_filial: number | string }, usuario: QuemUsa | null | undefined, temPapel: (papel: string) => boolean,
): boolean {
  if (temPapel('admin')) return true;
  const vendedorAdmin = temPapel('vendedor_admin');
  if ((!vendedorAdmin && !temPapel('vendedor')) || !contrato || usuario === undefined) return false;
  if (usuario === null) return true;
  // Mesma regra do AcessoContratoVendaFutura.dono: vale o vendedor vinculado ao login, de qualquer origem; sem ele, o id
  // so e codigo de vendedor quando a origem e SalePerson (senao e o codigo de colaborador, que pode coincidir).
  const vendedor = usuario.salesPersonCode ?? (usuario.origin === 'SalePerson' ? usuario.id : null);
  const dono = vendedor != null && Number(vendedor) === Number(contrato.U_vendedor);
  return dono || (vendedorAdmin && (usuario.bussinesPlace ?? []).some(f => Number(f) === Number(contrato.U_filial)));
}

export type AcaoContrato = keyof typeof PAPEIS_CONTRATO;

export function podeNoContrato(acao: AcaoContrato, temPapel: (papel: string) => boolean): boolean {
  return PAPEIS_CONTRATO[acao].some(temPapel);
}
