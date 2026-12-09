import { Subject, of, throwError } from 'rxjs';
import { FormularioComponent } from './formulario.component';

describe('FormularioComponent - custo do frete', () => {
  it('o DTO salvo nao leva U_custoFrete (editado na aba Logistica)', () => {
    const service = { save: jasmine.createSpy('save').and.returnValue(of(null)) };
    const alert = { info: () => new Promise(() => {}), error: jasmine.createSpy('error') };
    const c = new FormularioComponent(alert as any, null as any, null as any, null as any, service as any);
    c.ordemCarregamento = { DocEntry: 1, U_custoFrete: 99 } as any;
    c.selectedOrders = [];
    c.pedidosCarregados = true;
    c.sendOrder();
    const dto = service.save.calls.mostRecent().args[0];
    expect(JSON.parse(JSON.stringify(dto)).ordemCarregamento.U_custoFrete).toBeUndefined();
  });
});

describe('FormularioComponent - nome da ordem', () => {
  function criar(ordem: any) {
    const c = new FormularioComponent(null as any, null as any, null as any, null as any, null as any);
    c.ordemCarregamento = ordem;
    c.selectedBranch = { Bplname: 'Filial X' } as any;
    c.selectedOrders = [{ Name: 'Cuiaba' } as any];
    return c;
  }

  it('ordem existente mantem o nome salvo', () => {
    const c = criar({ DocEntry: 5, U_nameOrdem: 'Nome salvo' });
    c.updateOrderName();
    expect(c.ordemCarregamento.U_nameOrdem).toBe('Nome salvo');
  });

  it('ordem nova gera o nome automatico', () => {
    const c = criar({});
    c.updateOrderName();
    expect(c.ordemCarregamento.U_nameOrdem).toBe('Filial X Com Destino: Cuiaba');
  });
});

describe('FormularioComponent - carga dos pedidos da ordem', () => {
  function criar(getPedidosBy: any) {
    const alert = { error: jasmine.createSpy('error'), info: () => new Promise(() => {}) };
    const save = jasmine.createSpy('save').and.returnValue(of(null));
    const c = new FormularioComponent(alert as any, null as any, null as any, { getPedidosBy } as any, { save } as any);
    c.ordemCarregamento = { DocEntry: 7 } as any;
    return { c, alert, save };
  }

  it('erro na carga bloqueia o salvar e avisa', () => {
    const { c, alert, save } = criar(() => throwError(() => new Error('x')));
    c.carregarPedidosExistentes();
    expect(alert.error).toHaveBeenCalled();
    expect(c.pedidosCarregados).toBeFalse();
    c.sendOrder();
    expect(save).not.toHaveBeenCalled();
  });

  it('carga com sucesso libera o salvar', () => {
    const { c } = criar(() => of([{ DocEntry: 1 }]));
    c.carregarPedidosExistentes();
    expect(c.pedidosCarregados).toBeTrue();
  });
});

describe('FormularioComponent - troca de ordem durante a carga', () => {
  it('resposta atrasada da ordem A nao sobrescreve a selecao da ordem B', () => {
    const resp: Record<number, Subject<any[]>> = { 1: new Subject(), 2: new Subject() };
    const c = new FormularioComponent({ error: () => {} } as any, null as any, null as any,
      { getPedidosBy: (id: number) => resp[id].asObservable() } as any, null as any);
    c.ordemCarregamento = { DocEntry: 1 } as any;
    c.carregarPedidosExistentes();
    c.ordemCarregamento = { DocEntry: 2 } as any;
    c.carregarPedidosExistentes();
    resp[2].next([{ DocEntry: 20 } as any]);
    resp[1].next([{ DocEntry: 10 } as any]);
    expect(c.selectedOrders.map(p => p.DocEntry)).toEqual([20]);
    expect(c.pedidosCarregados).toBeTrue();
  });
});

describe('FormularioComponent - erro ao salvar', () => {
  function salvar(err: any) {
    const alert = { error: jasmine.createSpy('error'), info: () => new Promise(() => {}) };
    const c = new FormularioComponent(alert as any, null as any, null as any, null as any, { save: () => throwError(() => err) } as any);
    c.ordemCarregamento = { DocEntry: 1 } as any;
    c.pedidosCarregados = true;
    c.selectedOrders = [];
    c.sendOrder();
    return { c, alert };
  }

  it('erro com corpo: so o interceptor avisa, o componente so reseta o loading', () => {
    const { c, alert } = salvar({ error: { mensagem: 'x' } });
    expect(alert.error).not.toHaveBeenCalled();
    expect(c.loading).toBeFalse();
  });

  it('erro sem corpo: alerta generico', () => {
    const { alert } = salvar({ error: null });
    expect(alert.error).toHaveBeenCalledWith('Erro ao salvar a ordem.');
  });
});
