import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { ErrorInterceptor } from '../../interceptors/error.interceptor';
import { AlertService } from '../../shared/service/alert.service';
import { sapLento } from './aguardar-operacao';
import { DownPaymentService } from './DownPaymentService';
import { FutureDeliverySalesService } from './FutureDeliverySales.service';
import { VendaFuturaService } from './venda-futura.service';

describe('leituras do contrato com o SAP lento (409 EM_ANDAMENTO)', () => {
  const VF = 'http://b/contrato-venda-futura';
  const vf = () => TestBed.inject(VendaFuturaService);
  const leituras: [string, () => Observable<any>, string, any][] = [
    ['lista', () => vf().getAll('1', '-1', 'aberto', 'C1'), `${VF}?filial=1&idContrato=-1&status=aberto&cliente=C1`, { content: [] }],
    ['próxima página', () => vf().getNextLink('link'), `${VF}/nextlink`, { content: [] }],
    ['contrato', () => vf().get('7'), `${VF}/7`, { DocEntry: 7 }],
    ['produtos', () => vf().getAllItens(7), `${VF}/7/produtos`, []],
    ['entregas', () => vf().getEntregas(7), `${VF}/entregas/7`, []],
    ['pendentes de baixa', () => vf().listarPendentesBaixa(7), `${VF}/pendentes-baixa/7`, []],
    ['adiantamentos', () => TestBed.inject(DownPaymentService).getByContrato(7), 'http://b/down-payment/contrato-venda-futura/7', []],
    ['pedidos', () => TestBed.inject(FutureDeliverySalesService).getPedidosByContrato(7), 'http://b/future-sales/pedidos/7', []],
  ];
  const LENTO = { codigo: 'EM_ANDAMENTO', mensagem: 'A consulta está demorando.', message: 'A consulta está demorando.' };
  let http: HttpTestingController; let alerta: jasmine.SpyObj<AlertService>;
  beforeEach(() => {
    alerta = jasmine.createSpyObj('AlertService', ['error']);
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting(),
      { provide: HTTP_INTERCEPTORS, useClass: ErrorInterceptor, multi: true }, { provide: AlertService, useValue: alerta },
      { provide: Router, useValue: {} }, { provide: ConfigService, useValue: { getHost: () => 'http://b' } }] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('com duas leituras lentas, o aviso fica até a última responder', fakeAsync(() => {
    vf().get('7').subscribe(); vf().getAllItens(7).subscribe();
    for (const url of [`${VF}/7`, `${VF}/7/produtos`]) http.expectOne(url).flush(LENTO, { status: 409, statusText: 'Conflict' });
    tick(2000); http.expectOne(`${VF}/7`).flush({}); expect(sapLento()).toBeTrue();
    http.expectOne(`${VF}/7/produtos`).flush([]); expect(sapLento()).toBeFalse();
  }));

  leituras.forEach(([nome, ler, url, resposta]) => {
    const lento = () => { const r = http.expectOne(url); r.flush(LENTO, { status: 409, statusText: 'Conflict' }); return r.request; };
    it(`${nome}: repete o mesmo pedido a cada 2 s até a resposta, sem alerta`, fakeAsync(() => {
      const next = jasmine.createSpy('next'); const error = jasmine.createSpy('error'); ler().subscribe({ next, error });
      expect(sapLento()).toBeFalse(); const primeiro = lento(); expect(sapLento()).toBeTrue(); tick(1999); http.expectNone(url); tick(1);
      const segundo = http.expectOne(url); expect([segundo.request.method, segundo.request.body]).toEqual([primeiro.method, primeiro.body]);
      expect(next).not.toHaveBeenCalled(); segundo.flush(resposta); expect(sapLento()).toBeFalse(); tick(10000);
      expect(next).toHaveBeenCalledTimes(1); expect(error).not.toHaveBeenCalled(); expect(alerta.error).not.toHaveBeenCalled();
    }));
    it(`${nome}: desiste depois de cinco repetições; outro erro não repete; sair cancela`, fakeAsync(() => {
      const error = jasmine.createSpy('error'); ler().subscribe({ error });
      for (let i = 0; i < 5; i++) { lento(); expect(error).not.toHaveBeenCalled(); tick(2000); }
      expect(sapLento()).toBeTrue(); lento(); expect(error).toHaveBeenCalledTimes(1); expect(sapLento()).toBeFalse(); tick(10000);
      ler().subscribe({ error }); http.expectOne(url).flush({ mensagem: 'x', codigo: 'OUTRO' }, { status: 409, statusText: 'Conflict' }); tick(10000);
      expect(error).toHaveBeenCalledTimes(2); expect(alerta.error).not.toHaveBeenCalled();
      const s = ler().subscribe({ error }); lento(); expect(sapLento()).toBeTrue(); s.unsubscribe(); expect(sapLento()).toBeFalse(); tick(10000); expect(error).toHaveBeenCalledTimes(2);
    }));
  });
});
