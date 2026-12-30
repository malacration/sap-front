import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { ErrorInterceptor } from '../../interceptors/error.interceptor';
import { AlertService } from '../../shared/service/alert.service';
import { DownPaymentService } from './DownPaymentService';
import { FutureDeliverySalesService } from './FutureDeliverySales.service';
import { VendaFuturaService } from './venda-futura.service';
import { AdiantamentoContratoService } from './adiantamento-contrato.service';
import { DevolucaoEntregaService } from './devolucao-entrega.service';
import { HistoricoContratoService } from './historico-contrato.service';
import { SobraAdiantamentoService } from './sobra-adiantamento.service';
import { TrocaContratoService } from './troca-contrato.service';

describe('leituras do contrato com 409 EM_ANDAMENTO', () => {
  const VF = 'http://b/contrato-venda-futura';
  const vf = () => TestBed.inject(VendaFuturaService);
  const leituras: [string, () => Observable<any>, string, any][] = [
    ['lista', () => vf().getAll('1', '-1', 'aberto', 'C1'), `${VF}?filial=1&idContrato=-1&status=aberto&cliente=C1`, { content: [] }],
    ['lista com vendedor e situações', () => vf().getAll('-1', '-1', 'todos', '-1', { vendedor: '-1', situacoes: ['problema', 'tituloVencido'] }), `${VF}?filial=-1&idContrato=-1&status=todos&cliente=-1&vendedor=-1&filtros=problema,tituloVencido`, { content: [] }],
    ['vendedores do filtro', () => vf().getVendedores(), `${VF}/vendedores`, []],
    ['próxima página', () => vf().getNextLink('link'), `${VF}/nextlink`, { content: [] }],
    ['contrato', () => vf().get('7'), `${VF}/7`, { DocEntry: 7 }],
    ['resumo dos valores', () => vf().getResumo(7), `${VF}/7?resumo=1`, { contrato: 7 }],
    ['produtos', () => vf().getAllItens(7), `${VF}/7/produtos`, []],
    ['entregas', () => vf().getEntregas(7), `${VF}/entregas/7`, []],
    ['pendentes de baixa', () => vf().listarPendentesBaixa(7), `${VF}/pendentes-baixa/7`, []],
    ['adiantamentos', () => TestBed.inject(DownPaymentService).getByContrato(7), 'http://b/down-payment/contrato-venda-futura/7', []],
    ['boletos bancários', () => TestBed.inject(DownPaymentService).getBoletosBanco(7), 'http://b/down-payment/contrato-venda-futura/7?banco=true', []],
    ['pedidos', () => TestBed.inject(FutureDeliverySalesService).getPedidosByContrato(7), 'http://b/future-sales/pedidos/7', []],
    ['negociação', () => vf().negociacao(7), `${VF}/7/negociacao`, {}],
    ['endereços de entrega', () => vf().enderecosEntrega(7), `${VF}/7/enderecos-entrega`, []],
    ['candidatos ao vínculo', () => TestBed.inject(AdiantamentoContratoService).previaVinculo(7, [1, 2]), `${VF}/7/adiantamentos/candidatos?substituir=1,2`, {}],
    ['prévia da equalização', () => TestBed.inject(AdiantamentoContratoService).previaEqualizacao(7), `${VF}/7/adiantamentos/equalizacao/previa`, {}],
    ['itens da devolução', () => TestBed.inject(DevolucaoEntregaService).itens(7, 9), `${VF}/7/entregas/9/devolucao/itens`, {}],
    ['devolução por concluir', () => TestBed.inject(DevolucaoEntregaService).pendente(7, 9), `${VF}/7/entregas/9/devolucao/pendente`, { docEntry: 5, docNum: '6' }],
    ['prévia da devolução', () => TestBed.inject(DevolucaoEntregaService).previaSelecao(7, 9, { chave: 'k', linhas: [] }), `${VF}/7/entregas/9/devolucao/previa`, {}],
    ['prévia da troca', () => TestBed.inject(TrocaContratoService).previa({ docEntry: 7 } as any), `${VF}/troca/previa`, {}],
    ['histórico', () => TestBed.inject(HistoricoContratoService).listar(7), `${VF}/7/historico`, []],
    ['sobras de adiantamento', () => TestBed.inject(SobraAdiantamentoService).listar(7), `${VF}/7/sobras-adiantamento`, []],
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

  it('duas leituras repetem de forma independente e sem alerta', fakeAsync(() => {
    const contrato = jasmine.createSpy('contrato');
    const produtos = jasmine.createSpy('produtos');
    vf().get('7').subscribe(contrato);
    vf().getAllItens(7).subscribe(produtos);
    for (const url of [`${VF}/7`, `${VF}/7/produtos`]) http.expectOne(url).flush(LENTO, { status: 409, statusText: 'Conflict' });
    tick(500);
    http.expectOne(`${VF}/7`).flush({});
    expect(contrato).toHaveBeenCalledTimes(1);
    expect(produtos).not.toHaveBeenCalled();
    http.expectOne(`${VF}/7/produtos`).flush([]);
    expect(produtos).toHaveBeenCalledTimes(1);
    expect(alerta.error).not.toHaveBeenCalled();
  }));

  it('prévias por POST repetem o corpo do primeiro pedido, mesmo que o formulário mude no meio', fakeAsync(() => {
    const devolucao = { chave: 'k', linhas: [{ linha: 0, item: 'A', quantidade: 2, lotes: [] }] }; const troca: any = { docEntry: 7, itemSaida: [{ quantidade: 2 }] };
    TestBed.inject(DevolucaoEntregaService).previaSelecao(7, 9, devolucao).subscribe(); TestBed.inject(TrocaContratoService).previa(troca).subscribe();
    const urls = [`${VF}/7/entregas/9/devolucao/previa`, `${VF}/troca/previa`];
    const antes = urls.map(url => { const r = http.expectOne(url); const corpo = JSON.stringify(r.request.body); r.flush(LENTO, { status: 409, statusText: 'Conflict' }); return corpo; });
    devolucao.linhas[0].quantidade = 9; troca.itemSaida[0].quantidade = 9; tick(2000);
    expect(urls.map(url => { const r = http.expectOne(url); r.flush({}); return JSON.stringify(r.request.body); })).toEqual(antes); expect(antes[0]).toContain('"chave":"k"');
  }));

  it('gravar nunca é repetido, nem com EM_ANDAMENTO', fakeAsync(() => {
    const ad = TestBed.inject(AdiantamentoContratoService); const pedido: any = {}; const erro = jasmine.createSpy('erro');
    const gravacoes: [Observable<any>, string][] = [[TestBed.inject(TrocaContratoService).trocar(pedido), `${VF}/troca`], [TestBed.inject(DevolucaoEntregaService).devolverV2(7, 9, pedido), `${VF}/7/entregas/9/devolucoes`],
      [TestBed.inject(DevolucaoEntregaService).concluir(7, 9), `${VF}/7/entregas/9/devolucao/concluir`],
      [ad.vincular(7, pedido), `${VF}/7/adiantamentos/vincular`], [ad.equalizar(7), `${VF}/7/adiantamentos/equalizar`], [ad.devolver(7, 3), `${VF}/7/adiantamento/3/devolver`]];
    gravacoes.forEach(([envio, url]) => { envio.subscribe({ error: erro }); http.expectOne(url).flush(LENTO, { status: 409, statusText: 'Conflict' }); });
    tick(20000); expect(erro).toHaveBeenCalledTimes(gravacoes.length);
  }));

  leituras.forEach(([nome, ler, url, resposta]) => {
    const lento = () => { const r = http.expectOne(url); r.flush(LENTO, { status: 409, statusText: 'Conflict' }); return r.request; };
    it(`${nome}: repete o mesmo pedido em 0,5 s e depois a cada 2 s até a resposta, sem alerta`, fakeAsync(() => {
      const next = jasmine.createSpy('next'); const error = jasmine.createSpy('error'); ler().subscribe({ next, error });
      const primeiro = lento(); tick(499); http.expectNone(url); tick(1);
      lento(); tick(1999); http.expectNone(url); tick(1);
      const segundo = http.expectOne(url); expect([segundo.request.method, segundo.request.body]).toEqual([primeiro.method, primeiro.body]);
      expect(next).not.toHaveBeenCalled(); segundo.flush(resposta); tick(10000);
      expect(next).toHaveBeenCalledTimes(1); expect(error).not.toHaveBeenCalled(); expect(alerta.error).not.toHaveBeenCalled();
    }));
    it(`${nome}: desiste depois de cinco repetições; outro erro não repete; sair cancela`, fakeAsync(() => {
      const error = jasmine.createSpy('error'); ler().subscribe({ error });
      for (let i = 0; i < 5; i++) { lento(); expect(error).not.toHaveBeenCalled(); tick(2000); }
      lento(); expect(error).toHaveBeenCalledTimes(1); tick(10000);
      ler().subscribe({ error }); http.expectOne(url).flush({ mensagem: 'x', codigo: 'OUTRO' }, { status: 409, statusText: 'Conflict' }); tick(10000);
      expect(error).toHaveBeenCalledTimes(2); expect(alerta.error).not.toHaveBeenCalled();
      const s = ler().subscribe({ error }); lento(); s.unsubscribe(); tick(10000);
      http.expectNone(url); expect(error).toHaveBeenCalledTimes(2);
    }));
  });
});
