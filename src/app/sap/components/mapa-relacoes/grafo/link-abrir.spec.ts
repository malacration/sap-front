import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { MapaRelacoesGrafoComponent } from './mapa-relacoes-grafo.component';

describe('MapaRelacoesGrafoComponent - link "abrir"', () => {
  it('só aparece para a tela que a pessoa pode abrir', () => {
    const podeAbrir = jasmine.createSpy('podeAbrir').and.callFake((rota: string) => rota.startsWith('/producao'));
    const mapa = new MapaRelacoesGrafoComponent(TestBed.inject(Router), { podeAbrir } as any) as any;
    expect(mapa.construirUrlAbrir({ tipo: 'NOTA_FISCAL', docEntry: 7 })).toBeNull();
    expect(mapa.construirUrlAbrir({ tipo: 'ORDEM_PRODUCAO', docEntry: 7 })).toBe('/producao/ordens/7');
    expect(podeAbrir.calls.allArgs()).toEqual([['/financeiro/notas-fiscais'], ['/producao/ordens/7']]);
    podeAbrir.and.returnValue(true); expect(mapa.construirUrlAbrir({ tipo: 'NOTA_FISCAL', docEntry: 7 })).toBe('/financeiro/notas-fiscais?id=7');
    expect(mapa.construirUrlAbrir({ tipo: 'LOTE', docEntry: 7 })).toBeNull();
  });
});
