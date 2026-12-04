import { Subject, of, throwError } from 'rxjs';
import { OrdemCarregamentoSelectedComponent } from './selected';
import { BusinessPartner } from '../../../../sap/model/business-partner/business-partner';

describe('OrdemCarregamentoSelectedComponent - transportadora', () => {

  function parceiro(cardCode: string, cardName: string): BusinessPartner {
    return Object.assign(new BusinessPartner(), { CardCode: cardCode, CardName: cardName });
  }

  // Ordem aberta e sem notas (ordemAberta = true). So os services que a transportadora usa.
  function novo(bpService: any) {
    const alert = { error: jasmine.createSpy('error') };
    const c = new OrdemCarregamentoSelectedComponent(alert as any, null as any, bpService, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto', U_transportadora: 'FOR0001' } as any;
    return { c, alert };
  }

  it('ao abrir a ordem carrega a transportadora gravada', () => {
    const { c } = novo({ get: () => of(parceiro('FOR0001', 'TRANSPORTES X')) });
    (c as any).carregarTransportadora('FOR0001');
    expect(c.businessPartner?.CardName).toBe('TRANSPORTES X');
  });

  it('antes do SAP responder ja guarda o codigo, para salvar nao gravar nulo', () => {
    const resposta = new Subject<BusinessPartner>();
    const { c } = novo({ get: () => resposta });
    (c as any).carregarTransportadora('FOR0001');
    expect(c.businessPartner?.CardCode).toBe('FOR0001');
  });

  it('ordem sem transportadora limpa a da ordem aberta antes', () => {
    const { c } = novo({ get: () => of(parceiro('FOR0001', 'TRANSPORTES X')) });
    c.businessPartner = parceiro('FOR0009', 'DA ORDEM ANTERIOR');
    (c as any).carregarTransportadora(null);
    expect(c.businessPartner).toBeNull();
  });

  it('resposta que chega depois de trocar de ordem e descartada', () => {
    const resposta = new Subject<BusinessPartner>();
    const { c } = novo({ get: () => resposta });
    c.selectBp(parceiro('FOR0001', 'TRANSPORTES X'));
    // Abrir outra ordem (sem transportadora) passa pelo hydrate, que chama carregarTransportadora.
    c.selected = { DocEntry: 2, U_Status: 'Aberto' } as any;
    (c as any).carregarTransportadora(undefined);
    resposta.next(parceiro('FOR0001', 'TRANSPORTES X'));
    expect(c.businessPartner).toBeNull();
  });

  it('a gravada que chega depois de o usuario limpar o campo nao volta', () => {
    const resposta = new Subject<BusinessPartner>();
    const { c } = novo({ get: () => resposta });
    (c as any).carregarTransportadora('FOR0001');
    c.selectBp(undefined);
    resposta.next(parceiro('FOR0001', 'TRANSPORTES X'));
    expect(c.businessPartner).toBeNull();
  });

  it('a escolhida vale na hora, mesmo se o GET do cadastro falhar', () => {
    const { c, alert } = novo({ get: () => throwError(() => new Error('SAP fora')) });
    c.selectBp(parceiro('FOR0002', 'TRANSPORTES Y'));
    expect(c.businessPartner?.CardCode).toBe('FOR0002');
    // O ErrorInterceptor ja avisa a falha HTTP; um alerta aqui seria o segundo.
    expect(alert.error).not.toHaveBeenCalled();
  });

  it('o botao de limpar (undefined) zera a transportadora sem erro', () => {
    const { c } = novo({ get: () => of(parceiro('FOR0001', 'TRANSPORTES X')) });
    c.businessPartner = parceiro('FOR0001', 'TRANSPORTES X');
    expect(() => c.selectBp(undefined)).not.toThrow();
    expect(c.businessPartner).toBeNull();
  });
});


describe('OrdemCarregamentoSelectedComponent - importar notas do SAP', () => {
  // statusDoBackend: o que o GET devolve em cada chamada; fechar: resposta do POST /status.
  function novo(resultado: any, statusDoBackend: Array<string | Error> = ['Aberto', 'Fechado'], fechar: any = of({})) {
    const alert = { confirm: () => Promise.resolve({ isConfirmed: true }), info: jasmine.createSpy('info'), error: jasmine.createSpy('error') };
    const respostas = [...statusDoBackend];
    const service = {
      sincronizarNotas: jasmine.createSpy('sincronizarNotas').and.returnValue(of(resultado)),
      get: () => {
        const r = respostas.length > 1 ? respostas.shift()! : respostas[0];
        return r instanceof Error ? throwError(() => r) : of({ U_Status: r, U_custoFrete: 10 });
      },
      atualizarStatus: jasmine.createSpy('atualizarStatus').and.returnValue(fechar),
    };
    const c = new OrdemCarregamentoSelectedComponent(alert as any, service as any, null as any, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto' } as any;
    const loadNotas = spyOn(c as any, 'loadNotas');
    return { c, alert, loadNotas, service };
  }

  const base = { vinculadas: [11], jaVinculadas: [], conflitos: [], pedidosSemNota: [], todosFaturados: false };

  it('importacao parcial avisa conflitos e pedidos sem nota e nao deixa fechar a ordem', async () => {
    const { c, alert, loadNotas, service } = novo({ ...base, conflitos: [20], pedidosSemNota: [30, 31], faturasReservaPendentes: 2 });
    c.importarNotasSap();
    await Promise.resolve();
    const msg = alert.info.calls.mostRecent().args[0];
    expect(msg).toContain('1 nota(s) vinculada(s)');
    expect(msg).toContain('outra ordem de carregamento: 20');
    expect(msg).toContain('2 pedido(s) ainda sem nota');
    expect(msg).toContain('Retiradas de fatura de reserva pendentes: 2');
    expect(loadNotas).toHaveBeenCalled();
    expect(service.atualizarStatus).not.toHaveBeenCalled();
    expect(c.selected!.U_custoFrete).toBe(10);
  });

  it('resumo mostra entregas de venda futura vinculadas e as nao vinculadas', async () => {
    const { c, alert } = novo({ ...base, entregasVinculadas: [7, 8], entregasConflito: [9, 10] });
    c.importarNotasSap();
    await Promise.resolve();
    const msg = alert.info.calls.mostRecent().args[0];
    expect(msg).toContain('Entregas de venda futura vinculadas: 2');
    expect(msg).toContain('Entregas não vinculadas (quantidade maior que a retirada): 9, 10');
  });

  it('resumo omite as linhas de entrega quando os campos faltam ou vem vazios', async () => {
    const { c, alert } = novo({ ...base, entregasConflito: [] });
    c.importarNotasSap();
    await Promise.resolve();
    expect(alert.info.calls.mostRecent().args[0]).not.toContain('Entregas');
  });

  it('tudo faturado fecha a ordem, confere o status no backend e recarrega as notas', async () => {
    const { c, loadNotas, service } = novo({ ...base, todosFaturados: true });
    c.importarNotasSap();
    await Promise.resolve();
    expect(service.atualizarStatus).toHaveBeenCalledWith(1, { U_Status: 'Fechado' });
    expect(c.selected!.U_Status).toBe('Fechado');
    expect(c.loading).toBeFalse();
    expect(loadNotas).toHaveBeenCalled();
    expect(c.sincronizandoNotas).toBeFalse();
  });

  it('fechamento recusado pelo backend (400): a ordem continua como o backend diz, sem presumir Fechado', async () => {
    const { c, service } = novo({ ...base, todosFaturados: true }, ['Aberto'], throwError(() => ({ status: 400 })));
    c.importarNotasSap();
    await Promise.resolve();
    expect(service.atualizarStatus).toHaveBeenCalled();
    expect(c.selected!.U_Status).toBe('Aberto');
    expect(c.loading).toBeFalse();
  });

  it('se recarregar a ordem falhar, mostra o erro e nao fecha', async () => {
    const { c, alert, service } = novo({ ...base, todosFaturados: true }, [new Error('fora')]);
    c.importarNotasSap();
    await Promise.resolve();
    expect(alert.error).toHaveBeenCalled();
    expect(service.atualizarStatus).not.toHaveBeenCalled();
    expect(c.selected!.U_Status).toBe('Aberto');
  });
});

describe('OrdemCarregamentoSelectedComponent - entregas pendentes de fatura de reserva', () => {
  function novo(confirmado = true) {
    const alert = { confirm: jasmine.createSpy('confirm').and.returnValue(Promise.resolve({ isConfirmed: confirmado })) };
    const c = new OrdemCarregamentoSelectedComponent(alert as any, null as any, null as any, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto' } as any;
    c.notas = [{ DocEntry: 5 } as any];
    return { c, alert };
  }

  it('so aparece com nota, ordem aberta e pendencia vinda da importacao', () => {
    const { c } = novo();
    expect(c.podeGerarEntregasPendentes).toBeFalse();
    c.faturasReservaPendentes = 2;
    expect(c.podeGerarEntregasPendentes).toBeTrue();
    c.notas = [];
    expect(c.podeGerarEntregasPendentes).toBeFalse();
    c.notas = [{ DocEntry: 5 } as any];
    c.selected!.U_Status = 'Fechado';
    expect(c.podeGerarEntregasPendentes).toBeFalse();
  });

  function comServico(linhas: any[] | Error, confirmado = true) {
    const ctx = novo(confirmado);
    const service = { getEntregasPendentes: jasmine.createSpy('getEntregasPendentes').and.returnValue(linhas instanceof Error ? throwError(() => linhas) : of(linhas)) };
    (ctx.c as any).ordemCarregamentoService = service;
    (ctx.alert as any).info = jasmine.createSpy('info');
    return { ...ctx, service };
  }

  const linhaNf = { DocEntry: 77, DocNum: 700, BaseType: 13, BaseLine: 2, ItemCode: 'X', Dscription: 'Racao', WarehouseCode: '01', Quantity: 4, CardCode: 'C1', CardName: 'Cliente' };

  it('confirma, busca so as linhas pendentes e abre o modal de lotes com o saldo', async () => {
    const { c, alert, service } = comServico([linhaNf]);
    c.gerarEntregasPendentes();
    await Promise.resolve();
    expect(alert.confirm).toHaveBeenCalled();
    expect(service.getEntregasPendentes).toHaveBeenCalledWith(1);
    expect(c.showLoteModalPedido).toBeTrue();
    expect(c.pedidosXAuxiliares.length).toBe(1);
    expect(c.pedidosXAuxiliares[0].baseType).toBe(13);
    expect(c.pedidosXAuxiliares[0].itens[0].quantidade).toBe(4);
    expect(c.pedidosXAuxiliares[0].itens[0].baseLine).toBe(2);
    expect(c.loading).toBeFalse();
  });

  it('lista vazia avisa que nao ha nada a gerar, esconde o botao e nao abre o modal', async () => {
    const { c, alert } = comServico([]);
    c.faturasReservaPendentes = 1;
    c.gerarEntregasPendentes();
    await Promise.resolve();
    expect((alert as any).info).toHaveBeenCalled();
    expect(c.showLoteModalPedido).toBeFalse();
    expect(c.faturasReservaPendentes).toBe(0);
  });

  it('erro ao buscar as pendencias nao abre o modal e destrava a tela', async () => {
    const { c } = comServico(new Error('500'));
    c.gerarEntregasPendentes();
    await Promise.resolve();
    expect(c.showLoteModalPedido).toBeFalse();
    expect(c.loading).toBeFalse();
  });

  it('cancelar a confirmacao nao busca nem abre nada', async () => {
    const { c, service } = comServico([linhaNf], false);
    c.gerarEntregasPendentes();
    await Promise.resolve();
    expect(service.getEntregasPendentes).not.toHaveBeenCalled();
    expect(c.showLoteModalPedido).toBeFalse();
  });

  it('erro na geracao (lotes recusados) recarrega a ordem e as notas', () => {
    const { c } = novo();
    const get = jasmine.createSpy('get').and.returnValue(of({ U_Status: 'Aberto' }));
    (c as any).ordemCarregamentoService = { saveSelectedLotes: () => throwError(() => ({ error: { mensagem: 'x' } })), get };
    (c as any).alertService.error = jasmine.createSpy('error');
    const loadNotas = spyOn(c as any, 'loadNotas');
    c.onLotesPedidoConfirmados([{ pedidoId: '1', docEntry: 1, docNum: 1, cardCode: '', cardName: '',
      itens: [{ itemId: 'a', itemCode: 'X', descricao: '', quantidade: 1, deposito: '', lotesSelecionados: [{ DistNumber: 'L', Quantity: 1 } as any] }] } as any]);
    expect(get).toHaveBeenCalled();
    expect(loadNotas).toHaveBeenCalled();
    expect(c.loading).toBeFalse();
  });

  it('apos gerar com sucesso zera a pendencia e esconde o botao antes de recarregar', () => {
    const { c } = novo();
    const service = { saveSelectedLotes: () => of({}), get: () => of({ U_Status: 'Aberto' }) };
    (c as any).ordemCarregamentoService = service;
    (c as any).alertService.info = () => Promise.resolve();
    (c as any).alertService.confirm = () => Promise.resolve({ isConfirmed: true });
    spyOn(c as any, 'loadNotas');
    c.faturasReservaPendentes = 2;
    c.onLotesPedidoConfirmados([{ pedidoId: '1', docEntry: 1, docNum: 1, cardCode: '', cardName: '',
      itens: [{ itemId: 'a', itemCode: 'X', descricao: '', quantidade: 1, deposito: '', lotesSelecionados: [{ DistNumber: 'L', Quantity: 1 } as any] }] } as any]);
    expect(c.faturasReservaPendentes).toBe(0);
    expect(c.podeGerarEntregasPendentes).toBeFalse();
  });
});

describe('OrdemCarregamentoSelectedComponent - carga das notas', () => {
  it('abrir ou atualizar uma ordem com nota nao fecha a ordem sozinho', () => {
    const service = {
      statusNotas: () => of([]),
      getNotasByCarregamentos: () => of([{ DocEntry: 5, DocumentLines: [] }]),
      historico: () => of([]),
      atualizarStatus: jasmine.createSpy('atualizarStatus'),
    };
    const c = new OrdemCarregamentoSelectedComponent({} as any, service as any, null as any, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto' } as any;
    (c as any).loadNotas();
    expect(service.atualizarStatus).not.toHaveBeenCalled();
    expect(c.selected!.U_Status).toBe('Aberto');
  });
});

describe('OrdemCarregamentoSelectedComponent - cancelar ordem', () => {
  function novo(confirmado: boolean, cancelar: any, statusDepois = 'Cancelado') {
    const alert = { confirm: () => Promise.resolve({ isConfirmed: confirmado }), info: jasmine.createSpy('info'), error: jasmine.createSpy('error') };
    const service = {
      cancelar: jasmine.createSpy('cancelar').and.returnValue(cancelar),
      get: jasmine.createSpy('get').and.returnValue(of({ U_Status: statusDepois })),
    };
    const c = new OrdemCarregamentoSelectedComponent(alert as any, service as any, null as any, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto' } as any;
    return { c, alert, service };
  }

  it('espera a confirmacao: recusar nao cancela', async () => {
    const { c, service } = novo(false, of({}));
    c.cancelarOrdem();
    await Promise.resolve();
    expect(service.cancelar).not.toHaveBeenCalled();
  });

  it('sucesso: avisa e pega o status do backend', async () => {
    const { c, alert, service } = novo(true, of({}));
    c.cancelarOrdem();
    await Promise.resolve();
    expect(alert.info).toHaveBeenCalled();
    expect(service.get).toHaveBeenCalled();
    expect(c.selected!.U_Status).toBe('Cancelado');
    expect(c.loading).toBeFalse();
  });

  it('400 (ordem alterada por outro usuario): nao presume cancelada, recarrega e destrava', async () => {
    const { c, alert, service } = novo(true, throwError(() => ({ status: 400 })), 'Fechado');
    c.cancelarOrdem();
    await Promise.resolve();
    expect(alert.info).not.toHaveBeenCalled();
    expect(service.get).toHaveBeenCalled();
    expect(c.selected!.U_Status).toBe('Fechado');
    expect(c.loading).toBeFalse();
  });
});
