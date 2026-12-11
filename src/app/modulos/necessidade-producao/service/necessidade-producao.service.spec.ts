import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ConfigService } from '../../../core/services/config.service';
import { NecessidadeProducaoService } from './necessidade-producao.service';

describe('NecessidadeProducaoService', () => {
  let http: HttpTestingController;
  let service: NecessidadeProducaoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ConfigService, useValue: { getHost: () => 'http://api' } }],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(NecessidadeProducaoService);
  });

  it('detalhe manda faixa, filiais e depositos; sem faixa nao manda itemDe/itemAte', () => {
    service.getDetalhe({ itemCode: 'A', detalhe: 'EM_PRODUCAO', filiais: [2, 11], itemDe: 'PAC1', itemAte: 'PAC9', depositos: ['500.01'] }).subscribe();
    const req = http.expectOne((r) => r.url == 'http://api/relatorios/necessidade-producao/detalhe');
    expect(req.request.params.get('itemDe')).toBe('PAC1');
    expect(req.request.params.get('itemAte')).toBe('PAC9');
    expect(req.request.params.getAll('filiais')).toEqual(['2', '11']);
    expect(req.request.params.getAll('depositos')).toEqual(['500.01']);
    req.flush({});

    service.getDetalhe({ itemCode: 'A', detalhe: 'PEDIDO', filiais: [] }).subscribe();
    const req2 = http.expectOne((r) => r.url == 'http://api/relatorios/necessidade-producao/detalhe');
    expect(req2.request.params.has('itemDe')).toBeFalse();
    expect(req2.request.params.has('filiais')).toBeFalse();
    req2.flush({});
  });

  it('so um dos limites: nao manda nenhum (o backend responde 400 com um so)', () => {
    service.getDetalhe({ itemCode: 'A', detalhe: 'PEDIDO', filiais: [], itemDe: 'PAC1' }).subscribe();
    const req = http.expectOne((r) => r.url == 'http://api/relatorios/necessidade-producao/detalhe');
    expect(req.request.params.has('itemDe')).toBeFalse();
    expect(req.request.params.has('itemAte')).toBeFalse();
    req.flush({});
  });
});
