import { of } from 'rxjs';
import { FormularioComponent } from './formulario.component';

describe('FormularioComponent - custo do frete', () => {
  it('o DTO salvo nao leva U_custoFrete (editado na aba Logistica)', () => {
    const service = { save: jasmine.createSpy('save').and.returnValue(of(null)) };
    const alert = { info: () => new Promise(() => {}), error: jasmine.createSpy('error') };
    const c = new FormularioComponent(alert as any, null as any, null as any, null as any, service as any);
    c.ordemCarregamento = { DocEntry: 1, U_custoFrete: 99 } as any;
    c.selectedOrders = [];
    c.sendOrder();
    const dto = service.save.calls.mostRecent().args[0];
    expect(JSON.parse(JSON.stringify(dto)).ordemCarregamento.U_custoFrete).toBeUndefined();
  });
});
