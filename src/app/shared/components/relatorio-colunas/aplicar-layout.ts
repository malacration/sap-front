import { CatalogoRelatorio, ColunaLayout, LayoutRelatorio } from './relatorio-colunas.model';

/**
 * Casa o layout salvo com o catalogo atual: ids que o catalogo nao tem mais saem (e repetidos so
 * valem na primeira vez); campos novos entram no fim, visiveis. Sem layout salvo: catalogo na ordem, tudo visivel.
 */
export function aplicarLayout(catalogo: CatalogoRelatorio, salvo: LayoutRelatorio | null | undefined): ColunaLayout[] {
  const ids = new Set(catalogo.campos.map((it) => it.id));
  const vistos = new Set<string>();
  const colunas: ColunaLayout[] = [];
  (salvo?.colunas ?? []).forEach((it) => {
    if (!ids.has(it.id) || vistos.has(it.id)) return;
    vistos.add(it.id);
    colunas.push({ id: it.id, visivel: !!it.visivel, cor: it.cor ?? null });
  });
  catalogo.campos.forEach((it) => {
    if (!vistos.has(it.id)) colunas.push({ id: it.id, visivel: true, cor: null });
  });
  return colunas;
}

export function layoutDe(colunas: ColunaLayout[]): LayoutRelatorio {
  return { v: 1, colunas: colunas.map((it) => ({ ...it })), calculadas: [] };
}
