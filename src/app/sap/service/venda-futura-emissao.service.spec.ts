import { fakeAsync, tick } from '@angular/core/testing';
import { defer, of, Subject, throwError } from 'rxjs';
import { SCREEN_SHOWS_ERRORS, SILENT_ERRORS } from '../../interceptors/error.interceptor';
import { AdiantamentoContratoService } from './adiantamento-contrato.service';
import { DownPaymentService } from './DownPaymentService';
import { CorrecaoPendenciaService } from './correcao-pendencia.service';
import { DevolucaoEntregaService } from './devolucao-entrega.service';
import { VendaFuturaService } from './venda-futura.service';

describe('VendaFuturaService - emissão assíncrona', () => {
  it('uses the issuance endpoints and preserves the confirmed body', () => {
    const http = jasmine.createSpyObj('http', ['post', 'get']);
    http.post.and.returnValue(of(null)); http.get.and.returnValue(of(null));
    const service = new VendaFuturaService({ getHost: () => 'http://backend' } as any, http);
    service.iniciarEmissao(42, { chave: 'key', valorConferido: 123.45 }).subscribe();
    expect(http.post.calls.mostRecent().args.slice(0, 2)).toEqual([
      'http://backend/contrato-venda-futura/42/emissao-adiantamentos', { chave: 'key', valorConferido: 123.45 },
    ]);
    service.operacaoEmissao(42, 'op/1').subscribe();
    expect(http.get.calls.mostRecent().args[0]).toBe('http://backend/contrato-venda-futura/42/emissao-adiantamentos/operacoes/op%2F1');
  });

  it('reads the balance per item, without the global error alert', () => {
    const http = jasmine.createSpyObj('http', ['get']); http.get.and.returnValue(of([]));
    new VendaFuturaService({ getHost: () => 'http://backend' } as any, http).getSaldo(42).subscribe();
    const [url, opcoes] = http.get.calls.mostRecent().args;
    expect(url).toBe('http://backend/contrato-venda-futura/42/saldo'); expect(opcoes.context.get(SILENT_ERRORS)).toBeTrue();
  });

  it('balance: repeats while the server is still reading; any other refusal goes straight to the screen', fakeAsync(() => {
    const recusa = (status: number, codigo: string) => throwError(() => ({ status, error: { codigo } }));
    const ler = (...respostas: any[]) => {
      let vezes = 0; const next = jasmine.createSpy('next'); const error = jasmine.createSpy('error');
      const http: any = { get: () => defer(() => respostas[vezes++]) };
      new VendaFuturaService({ getHost: () => '' } as any, http).getSaldo(42).subscribe({ next, error });
      return { next, error, vezes: () => vezes };
    };
    const saldo = [{ itemCode: 'A' }];
    const lenta = ler(recusa(409, 'EM_ANDAMENTO'), recusa(409, 'EM_ANDAMENTO'), of(saldo));
    expect(lenta.error).not.toHaveBeenCalled(); tick(500); expect(lenta.next).not.toHaveBeenCalled();
    tick(2000); expect(lenta.next).toHaveBeenCalledOnceWith(saldo); expect(lenta.vezes()).toBe(3); expect(lenta.error).not.toHaveBeenCalled();
    const recusada = ler(recusa(404, 'X')); expect(recusada.error).toHaveBeenCalledTimes(1); expect(recusada.vezes()).toBe(1);
  }));

  it('issuance, close, delivery return and corrections drop only the global alert: a 401 follows the normal path', fakeAsync(() => {
    const contextos: any[] = [];
    const responder = (opcoes: any) => { contextos.push(opcoes.context); return of({ id: 'op', situacao: 'CONCLUIDO' }); };
    const http: any = { get: (_: string, o: any) => responder(o), post: (_: string, __: any, o: any) => responder(o) };
    const config: any = { getHost: () => '' }; const op: any = { id: 'op' };
    const vf = new VendaFuturaService(config, http); const dev = new DevolucaoEntregaService(config, http); const cor = new CorrecaoPendenciaService(config, http);
    const pedidos = [vf.iniciarEmissao(1, {} as any), vf.aguardarEmissao(1, op), vf.previaEncerramento(1), vf.previaAdiantamentos(1), vf.vincularDevolucao(1, 2, 3), vf.baixarComSpread(1, 0.1),
      new AdiantamentoContratoService(config, http).previaEqualizacao(1), new DownPaymentService(config, http).gerarPixContrato(1), vf.encerrarContrato(1), vf.aguardarEncerramento(1, op),
      dev.itens(1, 2), dev.previaSelecao(1, 2, {} as any), dev.devolverV2(1, 2, {} as any), dev.pendente(1, 2), dev.concluir(1, 2), dev.aguardar(1, op),
      cor.previa(), cor.contratosExcluidos(), cor.liberarContrato(1, 'm'), cor.aguardarDecisao(1, 'op'), cor.aplicar('a'), cor.aguardar('a')];
    pedidos.forEach((p: any) => p.subscribe()); tick(1);
    expect(contextos.length).toBe(pedidos.length);
    expect(contextos.every(c => c.get(SCREEN_SHOWS_ERRORS) && !c.get(SILENT_ERRORS))).toBeTrue();
  }));

  it('uses the close preview, POST and poll endpoints', () => {
    const http = jasmine.createSpyObj('http', ['post', 'get']);
    http.post.and.returnValue(of({ id: 'op/1' })); http.get.and.returnValue(of({ id: 'op/1', situacao: 'CONCLUIDO' }));
    const service = new VendaFuturaService({ getHost: () => 'http://backend' } as any, http);
    service.previaEncerramento(42).subscribe();
    expect(http.get.calls.mostRecent().args[0]).toBe('http://backend/contrato-venda-futura/42/encerramento/previa');
    service.encerrarContrato(42).subscribe();
    expect(http.post.calls.mostRecent().args[0]).toBe('http://backend/contrato-venda-futura/42/encerrar');
  });

  it('does not cancel a slow poll and waits for a terminal result', fakeAsync(() => {
    const http = jasmine.createSpyObj('http', ['get']);
    const slow = new Subject<any>();
    http.get.and.returnValues(slow, of({ id: 'op', situacao: 'CONCLUIDO' }));
    const service = new VendaFuturaService({ getHost: () => '' } as any, http);
    let final: any;
    service.aguardarEmissao(42, { id: 'op' } as any, 10, 100).subscribe(op => final = op);
    tick(30); expect(http.get).toHaveBeenCalledTimes(1);
    slow.next({ id: 'op', situacao: 'EXECUTANDO' }); slow.complete();
    tick(10); expect(final.situacao).toBe('CONCLUIDO');
  }));

  it('polls the close operation until it ends', fakeAsync(() => {
    const http = jasmine.createSpyObj('http', ['get']);
    http.get.and.returnValues(of({ id: 'op/1', situacao: 'EXECUTANDO' }), of({ id: 'op/1', situacao: 'ERRO' }));
    const service = new VendaFuturaService({ getHost: () => '' } as any, http);
    let final: any;
    service.aguardarEncerramento(42, { id: 'op/1' } as any, 10, 100).subscribe(op => final = op);
    tick(10); expect(final.situacao).toBe('ERRO');
    expect(http.get.calls.mostRecent().args[0]).toBe('/contrato-venda-futura/42/encerramento/operacoes/op%2F1');
  }));
});
