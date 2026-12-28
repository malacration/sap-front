/**
 * Papeis que o backend aceita em cada acao do contrato: rules.yml do sap-rovema mais a conferencia dos controllers.
 * Serve so para nao oferecer um botao que daria 403; quem decide e o backend. Mudou a regra la, muda aqui.
 */
export const PAPEIS_CONTRATO = {
  /** POST {id}/vincular-devolucao */
  vincularDevolucao: ['admin'],
  /** POST /down-payment/contrato-venda-futura/{id}/pix: o controller exige User.isAllCreatePix, que nao inclui admin. */
  gerarPix: ['pix', 'pix_admin'],
  /** GET /pix/checar-chave e /pix/transaction */
  consultarPix: ['admin', 'pix', 'pix_admin'],
  /** GET /mapa-relacoes: sem regra no rules.yml, so o admin passa. */
  mapaRelacoes: ['admin'],
} as const;

/** O que GET /me diz de quem esta logado. */
export interface QuemUsa { id: string; origin: string; bussinesPlace: number[]; salesPersonCode?: number | null; }

type Contrato = { U_vendedor: number; U_filial: number | string };
type TemPapel = (papel: string) => boolean;

/** Cancelar (POST {id}/encerrar), retirar (POST pedido-retirada) e trocar (POST troca): admin, o vendedor dono do contrato e vendedor_admin na propria filial. */
export function respondePeloContrato(contrato: Contrato, usuario: QuemUsa | null | undefined, temPapel: TemPapel): boolean {
  return acessaContrato(contrato, usuario, temPapel, ['vendedor_admin']);
}

/** Gerar adiantamentos (POST {id}/emissao-adiantamentos): a mesma regra, mais o vf_adiantamento na propria filial. */
export function podeEmitirAdiantamentos(contrato: Contrato, usuario: QuemUsa | null | undefined, temPapel: TemPapel): boolean {
  return acessaContrato(contrato, usuario, temPapel, ['vendedor_admin', 'vf_adiantamento']);
}

/**
 * Mesma regra do AcessoContratoVendaFutura.exigir.
 * `usuario`: undefined enquanto o /me nao respondeu (nao oferece ainda); null se falhou (vale so o papel, o 403 explica).
 */
function acessaContrato(contrato: Contrato, usuario: QuemUsa | null | undefined, temPapel: TemPapel, papeisDaFilial: string[]): boolean {
  if (temPapel('admin')) return true;
  const papelDaFilial = papeisDaFilial.some(temPapel);
  const papelDeVendedor = temPapel('vendedor') || temPapel('vendedor_admin');
  if ((!papelDaFilial && !papelDeVendedor) || !contrato || usuario === undefined) return false;
  if (usuario === null) return true;
  // Mesma regra do AcessoContratoVendaFutura.dono: vale o vendedor vinculado ao login, de qualquer origem; sem ele, o id
  // so e codigo de vendedor quando a origem e SalePerson (senao e o codigo de colaborador, que pode coincidir).
  const vendedor = usuario.salesPersonCode ?? (usuario.origin === 'SalePerson' ? usuario.id : null);
  const dono = papelDeVendedor && vendedor != null && Number(vendedor) === Number(contrato.U_vendedor);
  return dono || (papelDaFilial && daFilial(contrato, usuario));
}

function daFilial(contrato: Contrato, usuario: QuemUsa): boolean {
  return (usuario.bussinesPlace ?? []).some(f => Number(f) === Number(contrato.U_filial));
}

/** Vincular, substituir e devolver adiantamento (VinculoAdiantamentoController.exigirAcesso): o vendedor dono nao entra. */
export function podeVincularAdiantamentos(contrato: Contrato, usuario: QuemUsa | null | undefined, temPapel: TemPapel): boolean {
  if (temPapel('admin')) return true;
  if (!temPapel('vf_adiantamento') || !contrato || usuario === undefined) return false;
  return usuario === null || daFilial(contrato, usuario);
}

const LEEM_HISTORICO = ['admin', 'vendedor', 'vendedor_admin', 'vf_adiantamento', 'vf_devolucao_entrega', 'vendedor_viewer'];

/** GET {id}/historico: a cobranca abre o contrato, mas nao o historico. Nos outros casos a propria aba mostra a recusa. */
export function podeVerHistorico(temPapel: TemPapel): boolean {
  return !temPapel('cobranca') || LEEM_HISTORICO.some(temPapel);
}

export type AcaoContrato = keyof typeof PAPEIS_CONTRATO;

export function podeNoContrato(acao: AcaoContrato, temPapel: (papel: string) => boolean): boolean {
  return PAPEIS_CONTRATO[acao].some(temPapel);
}
