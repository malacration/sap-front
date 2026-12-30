import { CommonModule } from '@angular/common';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { defer, of, Subject, throwError } from 'rxjs';
import { aguardarPrevia } from '../../../service/aguardar-operacao';
import { SobraAdiantamentoService } from '../../../service/sobra-adiantamento.service';
import { SobrasAdiantamentoComponent } from './sobras-adiantamento.component';

describe('SobrasAdiantamentoComponent', () => {

  const ref = { markForCheck: () => {} } as any;

  it('lista as sobras do contrato e soma o total', () => {
    let pedido: number;
    const component = new SobrasAdiantamentoComponent({ listar: (id: number) => { pedido = id; return of([
      { DocEntry: 1, DocNum: '10', Sobra: 0.04 }, { DocEntry: 2, DocNum: '11', Sobra: 0.03 }]); } } as any, ref);
    component.idContrato = 658;
    component.ngOnChanges();
    expect(pedido).toEqual(658);
    expect(component.sobras.length).toEqual(2);
    expect(component.total).toBeCloseTo(0.07, 2);
  });

  it('erro na consulta mostra aviso sem quebrar a aba', () => {
    const component = new SobrasAdiantamentoComponent({ listar: () => throwError(() => ({ status: 500 })) } as any, ref);
    component.idContrato = 658;
    component.ngOnChanges();
    expect(component.erro).toBeTrue();
    expect(component.sobras).toEqual([]);
  });

  it('mostra o carregamento antes e durante as repetições, até receber a resposta', fakeAsync(() => {
    const primeiraResposta = new Subject();
    const consulta = jasmine.createSpy('consulta').and.returnValues(primeiraResposta, of([]));
    TestBed.configureTestingModule({
      declarations: [SobrasAdiantamentoComponent],
      imports: [CommonModule],
      providers: [{
        provide: SobraAdiantamentoService,
        useValue: { listar: () => aguardarPrevia(defer(consulta)) },
      }],
    });
    const fixture = TestBed.createComponent(SobrasAdiantamentoComponent);
    const tela: HTMLElement = fixture.nativeElement;
    fixture.componentRef.setInput('idContrato', 658);
    fixture.detectChanges();
    const carregamento = () => tela.querySelector('[role="status"]');
    expect(carregamento()?.textContent).toContain('Carregando...');

    primeiraResposta.error({ status: 409, error: { codigo: 'EM_ANDAMENTO' } });
    fixture.detectChanges();
    expect(carregamento()?.textContent).toContain('Carregando...');
    expect(tela.querySelector('.alert')).toBeNull();

    tick(500);
    fixture.detectChanges();
    expect(consulta).toHaveBeenCalledTimes(2);
    expect(carregamento()).toBeNull();
  }));

  it('trocar de contrato ou sair cancela a leitura que ainda repete', () => {
    const leituras: Record<number, Subject<any>> = { 1: new Subject(), 2: new Subject() };
    const component = new SobrasAdiantamentoComponent({ listar: (id: number) => leituras[id] } as any, ref);
    component.idContrato = 1; component.ngOnChanges(); component.idContrato = 2; component.ngOnChanges();
    expect([leituras[1].observed, leituras[2].observed, component.loading]).toEqual([false, true, true]);
    component.ngOnDestroy(); expect(leituras[2].observed).toBeFalse();
  });

  it('sem contrato nao consulta', () => {
    let chamou = false;
    const component = new SobrasAdiantamentoComponent({ listar: () => { chamou = true; return of([]); } } as any, ref);
    component.ngOnChanges();
    expect(chamou).toBeFalse();
  });
});
