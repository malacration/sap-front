export type TipoCampo = 'QUANTIDADE' | 'TEXTO';

/** Campo que o backend permite mostrar. `detalhe` liga a celula a um drill-down. */
export interface CampoCatalogo {
  id: string;
  rotulo: string;
  tipo: TipoCampo;
  detalhe?: string;
}

export interface CatalogoRelatorio {
  id: string;
  campos: CampoCatalogo[];
}

export interface ColunaLayout {
  id: string;
  visivel: boolean;
  cor: string | null;
}

/** Coluna calculada: `formula` usa {id} de campos QUANTIDADE do catalogo ou de outras calculadas da mesma visao. */
export interface CalculadaLayout {
  id: string;
  nome: string;
  formula: string;
  cor: string | null;
  casas: number;
}

export interface LayoutRelatorio {
  v: 1;
  colunas: ColunaLayout[];
  calculadas: CalculadaLayout[];
}

export type Visibilidade = 'PRIVADA' | 'PUBLICA';

/** Visualizacao nomeada (linha da lista de GET /relatorios/{r}/visoes). */
export interface VisaoResumo {
  code: string;
  nome: string;
  dono: string;
  donoNome: string;
  visibilidade: Visibilidade;
  /** Sou o dono. */
  minha: boolean;
  /** Posso editar/excluir (dono, ou admin numa publica). */
  podeEditar: boolean;
  /** E a minha padrao. */
  padrao: boolean;
  alterado?: string;
  /** Versao para o PUT (409 versao_conflitante se alguem alterou). Vem na lista e no detalhe. */
  versao?: number;
  /** Code da visualizacao de que esta e copia, se for. */
  copiaDe?: string | null;
}

/** GET /visoes/{code} e resposta dos PUT/POST: a visualizacao com o layout. */
export interface VisaoDetalhe {
  catalogo: CatalogoRelatorio;
  visao: VisaoResumo;
  layout: LayoutRelatorio;
}

/** GET /visoes/minha: a que vale para mim. `visao` null = padrao do sistema/colunas pessoais. */
export interface VisaoRelatorio {
  catalogo: CatalogoRelatorio;
  layout: LayoutRelatorio;
  salvo: boolean;
  visao?: VisaoResumo | null;
  /** Ex.: "sua visualizacao padrao foi excluida"; a tela mostra e o usuario dispensa. */
  aviso?: string | null;
}

/** O que a tela mostra agora: a minha padrao ou uma previa (nunca grava). */
export interface ExibicaoVisao {
  visao: VisaoResumo | null;
  layout: LayoutRelatorio;
  modo: 'padrao' | 'previa';
}
