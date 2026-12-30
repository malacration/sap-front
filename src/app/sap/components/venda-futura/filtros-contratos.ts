import { ParamMap } from '@angular/router';
import { STATUS_CONTRATO } from '../../model/venda/venda-futura';

export type SituacaoFiltro = 'desbalanceado' | 'entregaPendente' | 'tituloVencido' | 'problema';

/** Os valores sao os que o servidor recebe em `filtros`. */
export const FILTROS_CONTRATO: ReadonlyArray<{ valor: SituacaoFiltro; rotulo: string; ajuda: string }> = [
  { valor: 'desbalanceado', rotulo: 'Desbalanceados', ajuda: 'O total do contrato e os adiantamentos dele diferem em mais de R$ 0,10.' },
  { valor: 'entregaPendente', rotulo: 'Com entrega pendente', ajuda: 'Algum produto ainda tem quantidade a entregar.' },
  { valor: 'tituloVencido', rotulo: 'Títulos vencidos', ajuda: 'Algum adiantamento em aberto venceu antes de hoje.' },
  { valor: 'problema', rotulo: 'Com problemas', ajuda: 'Entrega ou devolução com lançamento que ficou sem acertar. O motivo aparece na linha do contrato.' },
];

export type StatusFiltro = typeof STATUS_CONTRATO[number]['valor'];

export const todosOsStatus = (): StatusFiltro[] => STATUS_CONTRATO.map(it => it.valor);

export interface FiltrosContratos {
  /** Os ligados. Nenhum vale o mesmo que os quatro: a lista nunca fica vazia por falta de status. */
  status: StatusFiltro[];
  /** Vazio = todos, em todos os campos. */
  contrato: string;
  filial: string;
  cliente: string;
  vendedor: string;
  situacoes: SituacaoFiltro[];
}

export const semFiltros = (): FiltrosContratos => ({ status: ['aberto'], contrato: '', filial: '', cliente: '', vendedor: '', situacoes: [] });

/** Liga ou desliga um valor, sempre na ordem da tela, seja qual for a dos toques. */
export const alternar = <T>(ordem: T[], ligados: T[], valor: T): T[] => ordem.filter(it => (it === valor) !== ligados.includes(it));

export const valeTodos = (status: StatusFiltro[]): boolean => !status.length || status.length === STATUS_CONTRATO.length;

/** Como vai ao servidor e a URL: "todos" ou os ligados, separados por virgula. */
export const statusEmTexto = (status: StatusFiltro[]): string => valeTodos(status) ? 'todos' : status.join(',');

function statusDaUrl(texto: string | null): StatusFiltro[] {
  const pedidos = (texto ?? '').split(',');
  if (pedidos.includes('todos')) return todosOsStatus();
  const validos = todosOsStatus().filter(it => pedidos.includes(it));
  return validos.length ? validos : semFiltros().status;
}

/** O nome do parametro do contrato aberto e `id`; o do filtro precisa ser outro. O cliente vai so pelo codigo. */
export function filtrosDaUrl(url: ParamMap): FiltrosContratos {
  const numero = (nome: string): string => /^-?\d+$/.test(url.get(nome) ?? '') ? url.get(nome) : '';
  const pedidas = (url.get('filtros') ?? '').split(',');
  return {
    status: statusDaUrl(url.get('status')),
    contrato: numero('contrato'), filial: numero('filial'), cliente: url.get('cliente') ?? '', vendedor: numero('vendedor'),
    situacoes: FILTROS_CONTRATO.map(it => it.valor).filter(it => pedidas.includes(it)),
  };
}

/** Nulo tira o parametro: a URL so leva o que foge do padrao. */
export function filtrosParaUrl(f: FiltrosContratos): Record<string, string | null> {
  const status = statusEmTexto(f.status);
  return {
    status: status === 'aberto' ? null : status, contrato: f.contrato || null, filial: f.filial || null, cliente: f.cliente || null,
    vendedor: f.vendedor || null, filtros: f.situacoes.join(',') || null,
  };
}

/** Trazem a mesma lista. Com o numero do contrato o status nao vale. */
export function mesmosFiltros(a: FiltrosContratos, b: FiltrosContratos): boolean {
  const pedido = (f: FiltrosContratos) => JSON.stringify(filtrosParaUrl(f.contrato ? { ...f, status: [] } : f));
  return pedido(a) === pedido(b);
}

/** Filtros que juntos nunca trazem contrato; nulo quando podem trazer. A busca por numero ignora o status. */
export function combinacaoImpossivel(f: FiltrosContratos): string | null {
  if (statusEmTexto(f.status) !== 'cancelado' || f.contrato) return null;
  const vazios = FILTROS_CONTRATO.filter(it => it.valor !== 'problema' && f.situacoes.includes(it.valor)).map(it => `"${it.rotulo}"`);
  return vazios.length ? `Contrato cancelado nunca aparece em ${vazios.join(' nem em ')}. Escolha outro status ou "Todos".` : null;
}
