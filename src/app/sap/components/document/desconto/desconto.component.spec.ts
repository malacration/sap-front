import { DescontoComponent } from './desconto.component';

describe('DescontoComponent - teto da comissao', () => {

  let component: DescontoComponent;
  let emitido: any;
  let fechou: boolean;

  beforeEach(() => {
    component = new DescontoComponent({ detectChanges: () => {} } as any);
    component.valor = 100;
    component.descontoMaximo = 12;
    emitido = null;
    fechou = false;
    component.descontoPercentual.subscribe(it => emitido = it);
    component.descontoModal = { closeModal: () => fechou = true, openModal: () => {} } as any;
  });

  it('na venda bloqueia acima do teto', () => {
    component.desconto = 15;
    expect(component.excedeDescontoMaximo).toBeTrue();
    expect(component.bloqueado).toBeTrue();
    component.confirmarDesconto();
    expect(emitido).toBeNull();
  });

  it('dentro do teto confirma', () => {
    component.desconto = 12;
    component.confirmarDesconto();
    expect(Number(emitido)).toEqual(12);
    expect(fechou).toBeTrue();
  });

  it('na troca confirma acima do teto (a troca pede o codigo)', () => {
    component.permiteLiberacao = true;
    component.desconto = 17;
    expect(component.bloqueado).toBeFalse();
    component.confirmarDesconto();
    expect(Number(emitido)).toEqual(17);
  });

  it('limite indisponivel (teto 0) bloqueia qualquer desconto na venda', () => {
    component.descontoMaximo = 0;
    component.limiteIndisponivel = true;
    component.desconto = 1;
    expect(component.bloqueado).toBeTrue();
  });
});
