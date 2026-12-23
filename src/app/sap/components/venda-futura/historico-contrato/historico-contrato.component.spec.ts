import { of, Subject, throwError } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { SCREEN_SHOWS_ERRORS } from '../../../../interceptors/error.interceptor';
import { HistoricoContratoService } from '../../../service/historico-contrato.service';
import { HistoricoContratoComponent } from './historico-contrato.component';

describe('HistoricoContratoComponent', () => {

  const ref = { markForCheck: () => {} } as any;

  const eventos = [
    { tipo: 'CRIADO', descricao: 'Contrato criado', nome: 'Fulano', data: '2026-12-16', hora: '09:00:00',
      docTipo: 'ORDR', docEntry: 5, docNum: 105, valor: 1000 },
    { tipo: 'NOTA_EMITIDA', descricao: 'Nota de entrega emitida', nome: 'Beltrano', email: 'b@empresa.com.br',
      data: '2026-12-17', hora: '10:30:00', docTipo: 'OINV', docEntry: 9 },
  ];

  it('lista o historico do contrato, mais novo primeiro', () => {
    let pedido: number;
    const component = new HistoricoContratoComponent({ listar: (id: number) => { pedido = id; return of(eventos); } } as any, ref);
    component.idContrato = 658;
    component.ngOnChanges();
    expect(pedido).toEqual(658);
    expect(component.eventos.map(it => it.tipo)).toEqual(['NOTA_EMITIDA', 'CRIADO']);
    expect(component.quando(component.eventos[0])).toEqual('17/12/2026 10:30:00');
    expect(component.documento(component.eventos[1])).toEqual('Pedido nº 105');
    expect(component.documento(component.eventos[0])).toEqual('Nota (DocEntry 9)');
    expect(component.erro).toBeNull();
  });

  it('coluna Usuario so aparece quando o backend manda o login (admin)', () => {
    const component = new HistoricoContratoComponent({ listar: () => of(eventos) } as any, ref);
    component.idContrato = 658;
    component.ngOnChanges();
    expect(component.mostraUsuario).toBeFalse();
    const admin = new HistoricoContratoComponent({ listar: () => of([{ ...eventos[0], usuario: '12345678900' }]) } as any, ref);
    admin.idContrato = 658;
    admin.ngOnChanges();
    expect(admin.mostraUsuario).toBeTrue();
  });

  it('sem permissao mostra aviso proprio, outro erro mostra aviso generico', () => {
    const negado = new HistoricoContratoComponent({ listar: () => throwError(() => ({ status: 403 })) } as any, ref);
    negado.idContrato = 658;
    negado.ngOnChanges();
    expect(negado.erro).toContain('permissão');
    expect(negado.eventos).toEqual([]);
    const fora = new HistoricoContratoComponent({ listar: () => throwError(() => ({ status: 500 })) } as any, ref);
    fora.idContrato = 658;
    fora.ngOnChanges();
    expect(fora.erro).toContain('Não foi possível');
  });

  it('trocar de contrato ou sair cancela a leitura que ainda repete', () => {
    const leituras: Record<number, Subject<any>> = { 1: new Subject(), 2: new Subject() };
    const component = new HistoricoContratoComponent({ listar: (id: number) => leituras[id] } as any, ref);
    component.idContrato = 1; component.ngOnChanges(); component.idContrato = 2; component.ngOnChanges();
    expect([leituras[1].observed, leituras[2].observed, component.loading]).toEqual([false, true, true]);
    component.ngOnDestroy(); expect(leituras[2].observed).toBeFalse();
  });

  it('sem contrato nao consulta', () => {
    let chamou = false;
    const component = new HistoricoContratoComponent({ listar: () => { chamou = true; return of([]); } } as any, ref);
    component.ngOnChanges();
    expect(chamou).toBeFalse();
  });

  it('403 vira um aviso na aba, sem botão nem alerta global; outro erro deixa tentar de novo', () => {
    const tela = (status: number): HTMLElement => {
      TestBed.resetTestingModule().configureTestingModule({ declarations: [HistoricoContratoComponent],
        providers: [{ provide: HistoricoContratoService, useValue: { listar: () => throwError(() => ({ status, error: { mensagem: 'x' } })) } }] });
      const f = TestBed.createComponent(HistoricoContratoComponent); f.componentRef.setInput('idContrato', 700); f.detectChanges(); return f.nativeElement;
    };
    const negado = tela(403);
    expect(negado.querySelector('.alert').textContent.trim()).toBe('Sem permissão para ver o histórico deste contrato.'); expect(negado.querySelector('button')).toBeNull();
    expect(tela(500).querySelector('button').textContent).toContain('Tentar novamente');
    const http = { get: jasmine.createSpy('get').and.returnValue(of([])) };
    new HistoricoContratoService({ getHost: () => '' } as any, http as any).listar(700);
    expect(http.get.calls.mostRecent().args[1].context.get(SCREEN_SHOWS_ERRORS)).toBeTrue();
  });

  it('em tela estreita a tabela rola dentro da aba, sem alargar a página', () => {
    const evento = { ...eventos[1], usuario: 'usuario.exemplo', valor: 1234567.89, detalhe: 'Saldo da NF 105 depois da devolução 9' };
    TestBed.configureTestingModule({ declarations: [HistoricoContratoComponent],
      providers: [{ provide: HistoricoContratoService, useValue: { listar: () => of([evento]) } }] });
    const f = TestBed.createComponent(HistoricoContratoComponent);
    f.componentRef.setInput('idContrato', 700);
    f.detectChanges();
    const tela: HTMLElement = f.nativeElement;
    tela.style.display = 'block';
    tela.style.width = '300px';
    expect(tela.querySelector('table').offsetWidth).toBeGreaterThan(300);
    expect(tela.scrollWidth).toBeLessThanOrEqual(300);
  });
});
