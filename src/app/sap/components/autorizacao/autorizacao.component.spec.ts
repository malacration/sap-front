import { discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { defer, of, throwError } from 'rxjs';
import { SCREEN_SHOWS_ERRORS } from '../../../interceptors/error.interceptor';
import { AutorizacaoService } from '../../../modulos/sap-shared/_services/autorizacao.service';
import { sapLento } from '../../service/aguardar-operacao';
import { AutorizacaoComponent } from './autorizacao.component';

describe('AutorizacaoComponent - fila de pendentes com o SAP lento', () => {
  const ocupado = { status: 409, error: { codigo: 'EM_ANDAMENTO', mensagem: 'A consulta ainda está em andamento.' } };
  function criar(respostas: any[]) {
    const contextos: any[] = [];
    const http = { get: (_url: string, opcoes: any) => defer(() => {
      contextos.push(opcoes.context); const r = respostas.shift(); return Array.isArray(r) ? of(r) : throwError(() => r);
    }) };
    const alerta = { error: jasmine.createSpy('error') };
    const c = new AutorizacaoComponent(new AutorizacaoService({ getHost: () => '' } as any, http as any), alerta as any);
    return { c, contextos, alerta };
  }

  it('EM_ANDAMENTO repete sozinho, com o aviso de SAP lento e sem alerta', fakeAsync(() => {
    const { c, contextos, alerta } = criar([ocupado, ocupado, [{ Code: 1 }]]);
    c.carregar(); expect(c.loadingPendentes).toBeTrue(); expect(sapLento()).toBeTrue();
    tick(500); expect(contextos.length).toBe(2); tick(2000);
    expect(c.pendentes.map(p => p.Code)).toEqual([1]); expect(c.loadingPendentes).toBeFalse(); expect(sapLento()).toBeFalse();
    expect(contextos.every(x => x.get(SCREEN_SHOWS_ERRORS))).toBeTrue(); expect(alerta.error).not.toHaveBeenCalled();
  }));

  it('outra falha não repete: mostra o motivo no lugar da lista e deixa tentar de novo', () => {
    const { c, contextos } = criar([{ status: 504 }, []]);
    c.pendentes = [{ Code: 9 } as any]; c.carregar();
    expect(contextos.length).toBe(1); expect(c.pendentes).toEqual([]); expect(c.loadingPendentes).toBeFalse();
    expect(c.erroPendentes).toBe('Não foi possível carregar as autorizações pendentes.');
    c.carregar(); expect(c.erroPendentes).toBe('');
  });

  it('o histórico também repete e, se falhar, deixa tentar de novo sem alerta', fakeAsync(() => {
    const { c, contextos, alerta } = criar([ocupado, [{ Code: 2 }], { status: 504 }]);
    c.carregarHistorico(); tick(500); expect(c.historico.map(h => h.Code)).toEqual([2]); expect(c.loadingHistorico).toBeFalse();
    c.carregarHistorico(); expect(c.erroHistorico).toBe('Não foi possível carregar o histórico de autorizações.'); expect(c.loadingHistorico).toBeFalse();
    expect(contextos.length).toBe(3); expect(alerta.error).not.toHaveBeenCalled();
  }));

  it('sair da tela para de repetir', fakeAsync(() => {
    const { c, contextos } = criar([ocupado, []]);
    c.carregar(); c.ngOnDestroy(); tick(5000);
    expect(contextos.length).toBe(1); expect(sapLento()).toBeFalse(); discardPeriodicTasks();
  }));
});
