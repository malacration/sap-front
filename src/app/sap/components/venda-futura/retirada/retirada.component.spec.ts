import { RetiradaComponent } from './retirada.component';
import { of, throwError } from 'rxjs';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';

describe('RetiradaComponent - quantidade e confirmação', () => {
  /** Item A nas linhas com estas quantidades, com `aEntregar` por entregar no total. */
  function contrato(linhas: number[], aEntregar: number, reservado = 0): VendaFutura {
    const contratado = linhas.reduce((s, q) => s + q, 0); const v = new VendaFutura();
    v.definirItens(linhas.map((U_quantity, i) => Object.assign(new LinhaItem(), { LineId: i + 1, U_itemCode: 'A', U_description: 'Produto', U_quantity })));
    v.definirSaldo([{ item: 'A', contratado, entregue: contratado - aEntregar, reservado, aEntregar }]);
    return v;
  }
  function criar() {
    const alert = { confirm: jasmine.createSpy().and.resolveTo({ isConfirmed: true }), info: jasmine.createSpy().and.resolveTo({}) };
    const service = { retirar: jasmine.createSpy().and.returnValue(of({})) };
    const c = new RetiradaComponent(alert as any, {} as any, service as any);
    c.vendaFutura = contrato([10], 3);
    c.selectedItem = c.vendaFutura.AR_CF_LINHACollection[0];
    return { c, alert, service };
  }
  it('recusa zero, negativo e quantidade acima do disponível', () => {
    const { c } = criar();
    for (const q of [0, -1, 4]) { c.quantity = q; c.validateEhAdiciona(); expect(c.erroQuantidade).toBeTruthy(); }
    expect(c.itensRetirados.length).toBe(0);
    c.quantity = 3; c.validateEhAdiciona(); expect(c.itensRetirados.length).toBe(1);
  });
  it('item em duas linhas: a segunda só aceita o que sobra do item, até o contratado nela', async () => {
    const { c, alert } = criar(); c.vendaFutura = contrato([10, 4], 8);
    const [l1, l2] = c.vendaFutura.AR_CF_LINHACollection;
    expect([l1, l2].map(l => c.disponivel(l))).toEqual([8, 4]);
    c.selectedItem = l1; c.quantity = 6; c.validateEhAdiciona();
    expect(c.disponivel(l2)).toBe(2); expect(c.filteredItems.map(o => o.description)).toEqual(['Produto - Máximo nesta linha: 2']);
    c.selectedItem = l2; c.quantity = 3; c.validateEhAdiciona();
    expect(c.erroQuantidade).toBeTruthy(); expect(c.itensRetirados.length).toBe(1);
    c.quantity = 2; c.validateEhAdiciona(); await c.salvarPedido();
    expect(alert.confirm.calls.mostRecent().args[0].match(/saldo restante: 0/g).length).toBe(2);
  });
  it('desconta o que já está em outra retirada aberta; sem saldo lido não oferece item', () => {
    const { c } = criar(); c.vendaFutura = contrato([10], 8, 5);
    expect(c.disponivel(c.vendaFutura.AR_CF_LINHACollection[0])).toBe(3);
    c.vendaFutura = contrato([10], 8, 8); expect(c.filteredItems).toEqual([]);
    c.vendaFutura = contrato([10], 8); c.vendaFutura.definirSaldo(null); expect(c.filteredItems).toEqual([]);
  });
  it('não envia a confirmação se os itens mudarem durante o diálogo', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    let aceitar: (value: any) => void;
    alert.confirm.and.returnValue(new Promise(resolve => aceitar = resolve));
    const aguardando = c.salvarPedido(); c.itensRetirados[0].quantidade = 1;
    aceitar({ isConfirmed: true }); await aguardando;
    expect(service.retirar).not.toHaveBeenCalled();
    expect(alert.info).toHaveBeenCalled();
  });
  it('recusa do servidor (saldo menor que o da tela) mantém os itens para corrigir', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    service.retirar.and.returnValue(throwError(() => ({ status: 400, error: { mensagem: 'Disponível: 1' } })));
    const retirou = spyOn(c.eventoRetirou, 'emit');
    await c.salvarPedido();
    expect(c.itensRetirados.length).toBe(1); expect(c.loadingSalvar).toBeFalse();
    expect(alert.info).not.toHaveBeenCalled(); expect(retirou).not.toHaveBeenCalled();
  });
  it('confirma os itens e saldo antes de enviar', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    await c.salvarPedido();
    expect(alert.confirm.calls.mostRecent().args[0]).toContain('saldo restante: 1');
    expect(service.retirar).toHaveBeenCalled();
  });
});
