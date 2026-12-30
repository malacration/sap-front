import { Subject, of } from 'rxjs';
import { BatchStock } from '../../_models/BatchStock.model';
import { BatchStockService } from '../../_services/BatchStockService';
import { SelecaoLoteComponent } from './selecao-lote.component';

describe('SelecaoLoteComponent', () => {
  const lote = (quantidade: number) => Object.assign(new BatchStock(), {
    DistNumber: 'L1', Quantity: quantidade, quantitySelecionadaEditable: null,
  });

  it('uses supplied balances, validates partial quantities, and does not mutate the input', () => {
    const get = jasmine.createSpy('get').and.returnValue(of([]));
    const component = new SelecaoLoteComponent({ get } as unknown as BatchStockService);
    const original = lote(5);
    component.lotesDisponiveis = [original];
    component.parcial = true;
    component.quantidade = 5;
    component.change();
    expect(get).not.toHaveBeenCalled();
    expect(component.isDisable()).toBeTrue();
    component.lotes[0].quantitySelecionadaEditable = 2;
    expect(component.isDisable()).toBeFalse();
    const emit = spyOn(component.lotesSelecionados, 'emit');
    component.confirmar();
    expect(emit.calls.mostRecent().args[0][0].Quantity).toBe(2);
    expect(component.lotes[0].Quantity).toBe(5);
    expect(original.Quantity).toBe(5);
    expect(original.quantitySelecionadaEditable).toBeNull();
    component.lotes[0].quantitySelecionadaEditable = 6;
    expect(component.isDisable()).toBeTrue();
  });

  it('preserves exact selection in stock mode and ignores an outdated stock response', () => {
    const response = new Subject<BatchStock[]>();
    const component = new SelecaoLoteComponent({ get: () => response } as unknown as BatchStockService);
    component.quantidade = 5;
    component.change();
    component.lotesDisponiveis = [lote(5)];
    component.change();
    response.next([lote(10)]);
    expect(component.lotes[0].Quantity).toBe(5);
    component.lotes[0].quantitySelecionadaEditable = 2;
    expect(component.isDisable()).toBeTrue();
    component.lotes[0].quantitySelecionadaEditable = 5;
    expect(component.isDisable()).toBeFalse();
  });

  it('accepts fractional batches whose sum is the available total', () => {
    const component = new SelecaoLoteComponent({ get: () => of([]) } as unknown as BatchStockService);
    component.lotesDisponiveis = [lote(0.1), lote(0.2)];
    component.parcial = true; component.quantidade = 0.3; component.change();
    component.lotes[0].quantitySelecionadaEditable = 0.1;
    component.lotes[1].quantitySelecionadaEditable = 0.2;
    expect(component.isDisable()).toBeFalse();
  });
});
