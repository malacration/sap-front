import { fakeAsync, tick } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { VendaFuturaService } from './venda-futura.service';

describe('VendaFuturaService - emissão assíncrona', () => {
  it('uses the issuance endpoints and preserves the confirmed body', () => {
    const http = jasmine.createSpyObj('http', ['post', 'get']);
    http.post.and.returnValue(of(null)); http.get.and.returnValue(of(null));
    const service = new VendaFuturaService({ getHost: () => 'http://backend' } as any, http);
    service.iniciarEmissao(42, { chave: 'key', saldoConfirmado: 123.45 }).subscribe();
    expect(http.post.calls.mostRecent().args.slice(0, 2)).toEqual([
      'http://backend/contrato-venda-futura/42/emissao-adiantamentos', { chave: 'key', saldoConfirmado: 123.45 },
    ]);
    service.operacaoEmissao(42, 'op/1').subscribe();
    expect(http.get.calls.mostRecent().args[0]).toBe('http://backend/contrato-venda-futura/42/emissao-adiantamentos/operacoes/op%2F1');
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
});
