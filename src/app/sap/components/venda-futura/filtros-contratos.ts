import { ParamMap } from '@angular/router';

export type SituacaoFiltro = 'desbalanceado' | 'entregaPendente' | 'tituloVencido' | 'problema';

/** Os valores sao os que o servidor recebe em `filtros`. */
export const FILTROS_CONTRATO: ReadonlyArray<{ valor: SituacaoFiltro; rotulo: string; ajuda: string }> = [
  { valor: 'desbalanceado', rotulo: 'Desbalanceados', ajuda: 'O total do contrato e os adiantamentos dele diferem em mais de R$ 0,10.' },
  { valor: 'entregaPendente', rotulo: 'Com entrega pendente', ajuda: 'Algum produto ainda tem quantidade a entregar.' },
  { valor: 'tituloVencido', rotulo: 'Títulos vencidos', ajuda: 'Algum adiantamento em aberto venceu antes de hoje.' },
  { valor: 'problema', rotulo: 'Com problemas', ajuda: 'Entrega ou devolução com lançamento que ficou sem acertar. O motivo aparece na linha do contrato.' },
];

export const STATUS_CONTRATO = [
  { valor: 'aberto', rotulo: 'Aberto' }, { valor: 'entregue', rotulo: 'Entregue' }, { valor: 'concluido', rotulo: 'Concluído' },
  { valor: 'cancelado', rotulo: 'Cancelado' }, { valor: 'todos', rotulo: 'Todos' },
] as const;
export type StatusFiltro = typeof STATUS_CONTRATO[number]['valor'];

export interface FiltrosContratos {
  status: StatusFiltro;
  /** Vazio = todos, em todos os campos. */
  contrato: string;
  filial: string;
  cliente: string;
  vendedor: string;
  situacoes: SituacaoFiltro[];
}

export const semFiltros = (): FiltrosContratos => ({ status: 'aberto', contrato: '', filial: '', cliente: '', vendedor: '', situacoes: [] });

/** O nome do parametro do contrato aberto e `id`; o do filtro precisa ser outro. O cliente vai so pelo codigo. */
export function filtrosDaUrl(url: ParamMap): FiltrosContratos {
  const numero = (nome: string): string => /^-?\d+$/.test(url.get(nome) ?? '') ? url.get(nome) : '';
  const pedidas = (url.get('filtros') ?? '').split(',');
  return {
    status: STATUS_CONTRATO.find(it => it.valor === url.get('status'))?.valor ?? 'aberto',
    contrato: numero('contrato'), filial: numero('filial'), cliente: url.get('cliente') ?? '', vendedor: numero('vendedor'),
    situacoes: FILTROS_CONTRATO.map(it => it.valor).filter(it => pedidas.includes(it)),
  };
}

/** Nulo tira o parametro: a URL so leva o que foge do padrao. */
export function filtrosParaUrl(f: FiltrosContratos): Record<string, string | null> {
  return {
    status: f.status === 'aberto' ? null : f.status, contrato: f.contrato || null, filial: f.filial || null, cliente: f.cliente || null,
    vendedor: f.vendedor || null, filtros: f.situacoes.join(',') || null,
  };
}

/** Filtros que juntos nunca trazem contrato; nulo quando podem trazer. A busca por numero ignora o status. */
export function combinacaoImpossivel(f: FiltrosContratos): string | null {
  if (f.status !== 'cancelado' || f.contrato) return null;
  const vazios = FILTROS_CONTRATO.filter(it => it.valor !== 'problema' && f.situacoes.includes(it.valor)).map(it => `"${it.rotulo}"`);
  return vazios.length ? `Contrato cancelado nunca aparece em ${vazios.join(' nem em ')}. Escolha outro status ou "Todos".` : null;
}
