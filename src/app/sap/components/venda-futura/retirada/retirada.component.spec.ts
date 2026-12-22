import { RetiradaComponent } from './retirada.component';
import { of, throwError } from 'rxjs';

describe('RetiradaComponent - quantidade e confirmação', () => {
  function criar() {
    const alert = { confirm: jasmine.createSpy().and.resolveTo({ isConfirmed: true }), info: jasmine.createSpy().and.resolveTo({}) };
    const service = { retirar: jasmine.createSpy().and.returnValue(of({})) };
    const c = new RetiradaComponent(alert as any, {} as any, service as any);
    c.vendaFutura = { AR_CF_LINHACollection: [{ LineId: 1, qtdDisponivel: 3 }], getPedidoRetirada: () => ({}) } as any;
    c.selectedItem = { LineId: 1, U_itemCode: 'A', U_description: 'Produto', U_quantity: 10, qtdDisponivel: 3 } as any;
    return { c, alert, service };
  }
  it('recusa zero, negativo e quantidade acima do disponível', () => {
    const { c } = criar();
    for (const q of [0, -1, 4]) { c.quantity = q; c.validateEhAdiciona(); expect(c.erroQuantidade).toBeTruthy(); }
    expect(c.itensRetirados.length).toBe(0);
    c.quantity = 3; c.validateEhAdiciona(); expect(c.itensRetirados.length).toBe(1);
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
