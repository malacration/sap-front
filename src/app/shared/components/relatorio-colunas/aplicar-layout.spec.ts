import { aplicarLayout } from './aplicar-layout';
import { CatalogoRelatorio, LayoutRelatorio } from './relatorio-colunas.model';

describe('aplicarLayout', () => {
  const catalogo: CatalogoRelatorio = {
    id: 'r',
    campos: ['a', 'b', 'c'].map((id) => ({ id, rotulo: id.toUpperCase(), tipo: 'QUANTIDADE' as const })),
  };
  const layout = (...colunas: [string, boolean][]): LayoutRelatorio => ({
    v: 1, calculadas: [], colunas: colunas.map(([id, visivel]) => ({ id, visivel, cor: null })),
  });

  it('sem layout salvo: catalogo na ordem, tudo visivel', () => {
    expect(aplicarLayout(catalogo, null).map((it) => [it.id, it.visivel])).toEqual([['a', true], ['b', true], ['c', true]]);
  });

  it('respeita ordem e visibilidade salvas', () => {
    const r = aplicarLayout(catalogo, layout(['c', true], ['a', false], ['b', true]));
    expect(r.map((it) => [it.id, it.visivel])).toEqual([['c', true], ['a', false], ['b', true]]);
  });

  it('descarta id que saiu do catalogo e repetido', () => {
    const r = aplicarLayout(catalogo, layout(['x', true], ['b', false], ['b', true], ['a', true], ['c', true]));
    expect(r.map((it) => [it.id, it.visivel])).toEqual([['b', false], ['a', true], ['c', true]]);
  });

  it('campo novo do catalogo entra no fim, visivel', () => {
    const r = aplicarLayout(catalogo, layout(['b', false]));
    expect(r.map((it) => [it.id, it.visivel])).toEqual([['b', false], ['a', true], ['c', true]]);
  });
});
