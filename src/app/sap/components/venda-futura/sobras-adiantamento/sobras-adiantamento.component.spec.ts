import { of, throwError } from 'rxjs';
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

  it('sem contrato nao consulta', () => {
    let chamou = false;
    const component = new SobrasAdiantamentoComponent({ listar: () => { chamou = true; return of([]); } } as any, ref);
    component.ngOnChanges();
    expect(chamou).toBeFalse();
  });
});
