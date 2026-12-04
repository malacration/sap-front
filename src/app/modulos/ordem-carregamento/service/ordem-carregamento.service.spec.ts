import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { OrdemCarregamentoService } from './ordem-carregamento.service';
import { ConfigService } from '../../../core/services/config.service';

describe('OrdemCarregamentoService', () => {
  let svc: OrdemCarregamentoService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: ConfigService, useValue: { getHost: () => 'http://x' } },
      ],
    });
    svc = TestBed.inject(OrdemCarregamentoService);
    http = TestBed.inject(HttpTestingController);
  });

  it('envia as localidades como parametros repetidos', () => {
    svc.searchPedidos('', '', '1', ['5', '7'], null, '', 'todos', 0).subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/carregamento/search-pedidos'));
    expect(req.request.params.getAll('localidade')).toEqual(['5', '7']);
  });

  it('sem localidade nao manda o parametro', () => {
    svc.searchFaturas('', '', '1', [], null, '', 0).subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/carregamento/search-faturas'));
    expect(req.request.params.has('localidade')).toBeFalse();
  });

  it('sincronizarNotas chama o POST da ordem sem corpo', () => {
    svc.sincronizarNotas(9).subscribe();
    const req = http.expectOne('http://x/carregamento/9/sincronizar-notas');
    expect(req.request.method).toBe('POST');
  });
});
