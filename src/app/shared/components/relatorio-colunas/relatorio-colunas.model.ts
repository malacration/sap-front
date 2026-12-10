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

export interface VisaoRelatorio {
  catalogo: CatalogoRelatorio;
  layout: LayoutRelatorio;
  salvo: boolean;
}
