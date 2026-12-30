export class Page<T> {
  content: Array<T> = [];
  totalElements: number = 0;
  size: number = 0;
  nextLink: string;
  /** Quantos ha no filtro inteiro, quando o servidor informa. */
  total?: number;
}
