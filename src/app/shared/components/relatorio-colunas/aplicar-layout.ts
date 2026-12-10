import { CalculadaLayout, CatalogoRelatorio, ColunaLayout, LayoutRelatorio } from './relatorio-colunas.model';

/** Calculadas do layout salvo: so as bem formadas e sem id repetido (a formula invalida fica, para o usuario corrigir). */
export function calculadasDe(salvo: LayoutRelatorio | null | undefined): CalculadaLayout[] {
  const vistos = new Set<string>();
  return (salvo?.calculadas ?? []).flatMap((it) => {
    if (!it || typeof it.id != 'string' || !it.id || vistos.has(it.id)) return [];
    vistos.add(it.id);
    const casas = Number.isInteger(it.casas) ? Math.min(4, Math.max(0, it.casas)) : 2;
    return [{ id: it.id, nome: String(it.nome ?? ''), formula: String(it.formula ?? ''), cor: it.cor ?? null, casas }];
  });
}

/**
 * Casa o layout salvo com o catalogo atual: ids que o catalogo (nem as calculadas) nao tem mais saem (e repetidos so
 * valem na primeira vez); campos e calculadas novos entram no fim, visiveis. Sem layout salvo: catalogo na ordem, tudo visivel.
 */
export function aplicarLayout(catalogo: CatalogoRelatorio, salvo: LayoutRelatorio | null | undefined): ColunaLayout[] {
  const calculadas = calculadasDe(salvo);
  const ids = new Set([...catalogo.campos.map((it) => it.id), ...calculadas.map((it) => it.id)]);
  const vistos = new Set<string>();
  const colunas: ColunaLayout[] = [];
  (salvo?.colunas ?? []).forEach((it) => {
    if (!ids.has(it.id) || vistos.has(it.id)) return;
    vistos.add(it.id);
    colunas.push({ id: it.id, visivel: !!it.visivel, cor: it.cor ?? null });
  });
  [...catalogo.campos, ...calculadas].forEach((it) => {
    if (!vistos.has(it.id)) colunas.push({ id: it.id, visivel: true, cor: null });
  });
  return colunas;
}

export function layoutDe(colunas: ColunaLayout[], calculadas: CalculadaLayout[] = []): LayoutRelatorio {
  return { v: 1, colunas: colunas.map((it) => ({ ...it })), calculadas: calculadas.map((it) => ({ ...it })) };
}
