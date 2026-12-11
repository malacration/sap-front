import { CatalogoRelatorio } from '../../../shared/components/relatorio-colunas/relatorio-colunas.model';

export interface DepositoNecessidade {
  whsCode: string;
  whsName: string;
  filial: number;
  filialNome: string | null;
  estoque: number;
}

/** Quantidades na unidade de estoque do item. */
export interface NecessidadeProducaoLinha {
  itemCode: string;
  itemName: string;
  grupo: string | null;
  /** U_linha_sustennutri (premium, mega...). A tela agrupa por ela. */
  linha: string | null;
  /** Descricao do valor valido (OX PREMIUM). */
  linhaNome: string | null;
  /** Posicao do valor valido no SAP: ordem dos grupos. */
  linhaOrdem: number | null;
  unidade: string | null;
  estoque: number;
  pedido: number;
  contratoVendaFutura: number;
  /** So simples faturamento. */
  semPrevisao: number;
  emProducao: number;
  /** Total de pedidos e notas em ordem de carregamento. */
  emCarregamento: number;
}

export interface NecessidadeProducao {
  linhas: NecessidadeProducaoLinha[];
  /** Depositos em que o estoque foi somado. */
  depositos: string[];
  /** Filiais em que a venda (pedido e sem previsao) foi somada. */
  filiais: number[];
  depositosExcluidos: string[];
  utilizacoesSimplesFaturamento: number[];
}

export interface NecessidadeProducaoFiltro {
  itemDe: string;
  itemAte: string;
  filiais: number[];
  depositos: string[];
}

/** Produtos de uma mesma linha (U_linha_sustennutri) com os subtotais por id de coluna. */
export interface GrupoLinhaProduto {
  chave: string;
  nome: string;
  linhas: NecessidadeProducaoLinha[];
  totais: Map<string, number>;
  /** Colunas calculadas: quantas linhas do grupo ficaram em erro (fora da soma). */
  erros: Map<string, number>;
}

/** Celula clicada: o `detalhe` do campo no catalogo. */
export type DetalheNecessidade = 'PEDIDO' | 'CONTRATO' | 'SEM_PREVISAO' | 'EM_PRODUCAO' | 'EM_CARREGAMENTO';

export const DETALHES_NECESSIDADE: DetalheNecessidade[] = ['PEDIDO', 'CONTRATO', 'SEM_PREVISAO', 'EM_PRODUCAO', 'EM_CARREGAMENTO'];

/** Id do relatorio em /relatorios/{id}/visoes. */
export const RELATORIO_NECESSIDADE_ID = 'necessidade-producao';

/**
 * Catalogo usado enquanto a visao do usuario nao chega (ou se ela falhar): a tela segue usavel.
 * Ids = nomes das propriedades do JSON; o backend e a fonte, isto e so o espelho.
 */
export const CATALOGO_NECESSIDADE_PADRAO: CatalogoRelatorio = {
  id: RELATORIO_NECESSIDADE_ID,
  campos: [
    { id: 'grupo', rotulo: 'Grupo', tipo: 'TEXTO' },
    { id: 'estoque', rotulo: 'Estoque', tipo: 'QUANTIDADE' },
    { id: 'pedido', rotulo: 'Pedido', tipo: 'QUANTIDADE', detalhe: 'PEDIDO' },
    { id: 'contratoVendaFutura', rotulo: 'Contrato', tipo: 'QUANTIDADE', detalhe: 'CONTRATO' },
    { id: 'semPrevisao', rotulo: 'Sem previsão', tipo: 'QUANTIDADE', detalhe: 'SEM_PREVISAO' },
    { id: 'emProducao', rotulo: 'Em produção', tipo: 'QUANTIDADE', detalhe: 'EM_PRODUCAO' },
    { id: 'emCarregamento', rotulo: 'Em carregamento', tipo: 'QUANTIDADE', detalhe: 'EM_CARREGAMENTO' },
  ],
};

export type TipoDocumentoNecessidade = 'PEDIDO' | 'VENDA_FUTURA' | 'SIMPLES_FATURAMENTO' | 'ORDEM_PRODUCAO';

/** Um documento por tras da celula, na unidade de estoque. saldo e o que entra na celula. */
export interface DocumentoNecessidade {
  tipo: TipoDocumentoNecessidade;
  docEntry: number;
  docNum: number;
  data: string | null;
  previsao: string | null;
  cardCode: string | null;
  cardName: string | null;
  filial: number;
  filialNome: string | null;
  deposito: string | null;
  vendedor: string | null;
  contratoVendaFutura: number | null;
  /** Em carregamento: numero da ordem de carregamento do documento. */
  ordemCarregamento?: number | null;
  quantidade: number;
  /** Na venda futura ja desconta a devolucao. */
  entregue: number;
  /** So no contrato: retirada que ja virou pedido. */
  emPedido: number;
  saldo: number;
}

export interface NecessidadeProducaoDetalhe {
  itemCode: string;
  detalhe: DetalheNecessidade;
  documentos: DocumentoNecessidade[];
  /** Filiais em que a venda foi somada. */
  filiais: number[];
  total: number;
}

/** O que identifica uma celula: produto, coluna e as filiais da venda no relatorio que a gerou. */
export interface NecessidadeProducaoDetalheFiltro {
  itemCode: string;
  detalhe: DetalheNecessidade;
  filiais: number[];
  /** So EM_PRODUCAO: os depositos do relatorio que a gerou. */
  depositos?: string[];
  /** Faixa e filiais escolhidas no relatorio (nenhuma = todas): o backend resolve as filiais como na consulta principal. */
  itemDe?: string;
  itemAte?: string;
}
