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
    const loadNotas = spyOn(c as any, 'loadNotas').and.callFake((depois?: () => void) => depois?.());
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

  it('importacao segura o sincronizandoNotas (overlay) ate loadNotas terminar, mesmo se outro fluxo zerar loading', async () => {
    const post = new Subject<any>();
    const { c, loadNotas, service } = novo({ ...base });
    let terminarCarga!: () => void;
    loadNotas.and.callFake((depois?: () => void) => { terminarCarga = depois!; });
    service.sincronizarNotas.and.returnValue(post.asObservable());
    c.importarNotasSap();
    await Promise.resolve();
    c.loading = false; // ex.: geracao de boletos terminou no meio da importacao
    expect(c.sincronizandoNotas).toBeTrue();
    post.next({ ...base });
    expect(loadNotas).toHaveBeenCalled();
    expect(c.sincronizandoNotas).toBeTrue();
    terminarCarga();
    expect(c.sincronizandoNotas).toBeFalse();
  });

  it('erro na importacao desliga o overlay', async () => {
    const { c, service } = novo({ ...base });
    service.sincronizarNotas.and.returnValue(throwError(() => ({ status: 400 })));
    c.importarNotasSap();
    await Promise.resolve();
    expect(c.sincronizandoNotas).toBeFalse();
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
      getLinhasAGerar: () => of([]),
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

describe('OrdemCarregamentoSelectedComponent - gerar NF apos importar (pedido misto)', () => {
  function novo(linhas: any, reservas: any[] = []) {
    const service = {
      statusNotas: () => of([]),
      getNotasByCarregamentos: () => of([{ DocEntry: 5, DocumentLines: [] }]),
      historico: () => of([]),
      getEntregasPendentes: jasmine.createSpy('getEntregasPendentes').and.returnValue(of(reservas)),
      getLinhasAGerar: jasmine.createSpy('getLinhasAGerar').and.returnValue(linhas instanceof Error ? throwError(() => linhas) : of(linhas)),
    };
    const c = new OrdemCarregamentoSelectedComponent({ error: jasmine.createSpy('error') } as any, service as any, null as any, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto', pedidosVenda: [{ DocEntry: 10, ItemCode: 'A', Quantity: 9 }, { DocEntry: 11, ItemCode: 'B', Quantity: 5 }] } as any;
    spyOn(c as any, 'validateNotaFiscalLogistics').and.returnValue(true);
    (c as any).loadNotas();
    return { c, service };
  }

  it('com notas e linhas a gerar mostra a acao e limita a selecao de lotes a essas linhas', () => {
    const { c, service } = novo([{ DocEntry: 11, LineNum: 3, DocNum: 111, ItemCode: 'B', Quantity: 2, WarehouseCode: '05', CardCode: 'C9', CardName: 'Cliente B' }]);
    expect(service.getLinhasAGerar).toHaveBeenCalledWith(1);
    expect(c.ordemAberta).toBeFalse();
    expect(c.podeGerarNota).toBeTrue();
    c.iniciarGeracaoNota();
    expect(c.showLoteModalPedido).toBeTrue();
    expect(c.pedidosXAuxiliares.length).toBe(1);
    expect(c.pedidosXAuxiliares[0].docEntry).toBe(11);
    expect(c.pedidosXAuxiliares[0].itens.map(i => [i.itemCode, i.quantidade])).toEqual([['B', 2]]);
    expect(c.pedidosXAuxiliares[0].itens[0].deposito).toBe('05');
    expect(c.pedidosXAuxiliares[0].cardName).toBe('Cliente B');
  });

  it('com notas e nada a gerar mantem a acao escondida', () => {
    const { c } = novo([]);
    expect(c.podeGerarNota).toBeFalse();
  });

  it('recusa (400) nao mostra a acao; a mensagem do backend vem do interceptor', () => {
    const { c } = novo(new Error('400'));
    expect(c.linhasAGerar).toEqual([]);
    expect(c.podeGerarNota).toBeFalse();
  });

  it('ordem sem notas continua pela regra de antes, sem consultar o backend', () => {
    const { c, service } = novo([]);
    c.notas = [];
    expect(c.podeGerarNota).toBeTrue();
    service.getLinhasAGerar.calls.reset();
    c.iniciarGeracaoNota();
    expect(c.pedidosXAuxiliares.length).toBe(2);
    expect(service.getLinhasAGerar).not.toHaveBeenCalled();
  });

  const reserva = { DocEntry: 77, DocNum: 700, BaseType: 13, BaseLine: 2, ItemCode: 'X', WarehouseCode: '01', Quantity: 4, CardCode: 'C1', CardName: 'Cliente' };

  it('caso misto: uma geracao coleta lotes das linhas a faturar e das retiradas de reserva', () => {
    const { c } = novo([{ DocEntry: 11, LineNum: 3, DocNum: 111, ItemCode: 'B', Quantity: 2, WarehouseCode: '05' }], [reserva]);
    c.faturasReservaPendentes = 1;
    expect(c.podeGerarNota).toBeTrue();
    expect(c.podeGerarEntregasPendentes).toBeFalse(); // acao so de reserva some enquanto ha linhas a faturar
    c.iniciarGeracaoNota();
    expect(c.pedidosXAuxiliares.map(p => [p.docEntry, p.baseType])).toEqual([[11, undefined], [77, 13]]);
    expect(c.showLoteModalPedido).toBeTrue();
  });

  it('so reserva pendente (sem linhas a faturar): acao separada continua', () => {
    const { c } = novo([], [reserva]);
    c.faturasReservaPendentes = 1;
    expect(c.podeGerarEntregasPendentes).toBeTrue();
  });

  it('duas linhas do mesmo item mantem BaseLine distinto no payload dos lotes', () => {
    const { c } = novo([
      { DocEntry: 11, LineNum: 3, DocNum: 111, ItemCode: 'B', Quantity: 2, WarehouseCode: '05' },
      { DocEntry: 11, LineNum: 4, DocNum: 111, ItemCode: 'B', Quantity: 1, WarehouseCode: '05' }]);
    c.iniciarGeracaoNota();
    c.pedidosXAuxiliares[0].itens.forEach(i => i.lotesSelecionados = [{ DistNumber: 'L', Quantity: 1 } as any]);
    const save = jasmine.createSpy('save').and.returnValue(of({}));
    (c as any).ordemCarregamentoService.saveSelectedLotes = save;
    (c as any).ordemCarregamentoService.get = () => of({ U_Status: 'Aberto' });
    (c as any).alertService.confirm = () => Promise.resolve({ isConfirmed: true });
    spyOn(c as any, 'loadNotas');
    c.onLotesPedidoConfirmados(c.pedidosXAuxiliares);
    expect(save.calls.mostRecent().args[1].map((x: any) => x.BaseLine)).toEqual([3, 4]);
  });

  it('primeira geracao (sem notas): duas linhas do mesmo item enviam BaseLine distinto', () => {
    const { c } = novo([]);
    c.notas = [];
    c.selected!.pedidosVenda = [
      { DocEntry: 10, DocNum: 100, ItemCode: 'A', Quantity: 3, BaseLine: 0, DflWhs: '01' },
      { DocEntry: 10, DocNum: 100, ItemCode: 'A', Quantity: 2, BaseLine: 1, DflWhs: '01' }] as any;
    c.iniciarGeracaoNota();
    c.pedidosXAuxiliares[0].itens.forEach(i => i.lotesSelecionados = [{ DistNumber: 'L', Quantity: 1 } as any]);
    const save = jasmine.createSpy('save').and.returnValue(of({}));
    (c as any).ordemCarregamentoService.saveSelectedLotes = save;
    (c as any).ordemCarregamentoService.get = () => of({ U_Status: 'Aberto' });
    (c as any).alertService.confirm = () => Promise.resolve({ isConfirmed: true });
    spyOn(c as any, 'loadNotas');
    c.onLotesPedidoConfirmados(c.pedidosXAuxiliares);
    expect(save.calls.mostRecent().args[1].map((x: any) => x.BaseLine)).toEqual([0, 1]);
  });
});

describe('OrdemCarregamentoSelectedComponent - custo do frete na logistica', () => {
  function novo(salvar: any = of({})) {
    const alert = { error: jasmine.createSpy('error'), confirm: jasmine.createSpy('confirm') };
    const service = {
      atualizarLogistica: jasmine.createSpy('atualizarLogistica').and.returnValue(salvar),
      getHistorico: () => of([]),
    };
    const c = new OrdemCarregamentoSelectedComponent(alert as any, service as any, null as any, null as any,
      null as any, null as any, null as any, null as any, null as any, null as any);
    c.selected = { DocEntry: 1, U_Status: 'Aberto' } as any;
    spyOn(c as any, 'loadHistorico');
    return { c, alert, service };
  }

  it('envia U_custoFrete e atualiza a ordem selecionada', () => {
    const { c, service } = novo();
    c.placa = 'ABC-1234'; c.nomeMotorista = 'Joao'; c.custoFrete = 150.5;
    c.salvarLogistica();
    expect(service.atualizarLogistica.calls.mostRecent().args[1].U_custoFrete).toBe(150.5);
    expect(c.selected!.U_custoFrete).toBe(150.5);
  });

  it('salva so o custo, sem placa e motorista', () => {
    const { c, service, alert } = novo();
    c.custoFrete = 80;
    c.salvarLogistica();
    expect(alert.error).not.toHaveBeenCalled();
    expect(service.atualizarLogistica).toHaveBeenCalled();
  });

  it('campo limpo vai como null', () => {
    const { c, service } = novo();
    c.custoFrete = null;
    c.salvarLogistica();
    expect(service.atualizarLogistica.calls.mostRecent().args[1].U_custoFrete).toBeNull();
  });

  it('rejeita custo negativo', () => {
    const { c, service, alert } = novo();
    c.custoFrete = -1;
    c.salvarLogistica();
    expect(alert.error).toHaveBeenCalled();
    expect(service.atualizarLogistica).not.toHaveBeenCalled();
  });

  it('dados do veiculo parciais ainda exigem placa e motorista', () => {
    const { c, service, alert } = novo();
    c.placa = 'ABC-1234'; c.custoFrete = 10;
    c.salvarLogistica();
    expect(alert.error).toHaveBeenCalled();
    expect(service.atualizarLogistica).not.toHaveBeenCalled();
  });

  it('capacidade 0 (nao informada) + custo salva sem placa e motorista', () => {
    const { c, service, alert } = novo();
    c.capacidade = 0; c.custoFrete = 10;
    c.salvarLogistica();
    expect(alert.error).not.toHaveBeenCalled();
    expect(service.atualizarLogistica).toHaveBeenCalled();
    expect(service.atualizarLogistica.calls.mostRecent().args[1].U_capacidadeCaminhao).toBe('0');
  });

  it('capacidade > 0 exige placa e motorista, mesmo com custo', () => {
    const { c, service, alert } = novo();
    c.capacidade = 5000; c.custoFrete = 10;
    c.salvarLogistica();
    expect(alert.error).toHaveBeenCalled();
    expect(service.atualizarLogistica).not.toHaveBeenCalled();
  });

  it('capacidade 0 segue como "0" no payload e na hidratacao', () => {
    const { c, service } = novo();
    c.placa = 'ABC-1234'; c.nomeMotorista = 'Joao'; c.capacidade = 0;
    c.salvarLogistica();
    expect(service.atualizarLogistica.calls.mostRecent().args[1].U_capacidadeCaminhao).toBe('0');
    c.selected = { DocEntry: 1, U_Status: 'Aberto', U_capacidadeCaminhao: 0, pedidosVendaCarregados: true, pedidosVenda: [{}] } as any;
    c.capacidade = null;
    spyOn(c as any, 'syncPedidosState');
    (c as any).hydrateFromSelected();
    expect(c.capacidade).toBe(0);
  });

  [{ mensagem: 'Custo invalido' }, { error: 'falha' }].forEach(corpo => {
    it('erro do backend ' + JSON.stringify(corpo) + ': destrava e nao duplica o alerta do interceptor', () => {
      const { c, alert } = novo(throwError(() => ({ status: 400, error: corpo })));
      c.custoFrete = 5;
      c.salvarLogistica();
      expect(alert.error).not.toHaveBeenCalled();
      expect(c.loading).toBeFalse();
    });
  });

  it('selected recebe o custo enviado, nao o que o usuario digitou durante a requisicao', () => {
    const resposta = new Subject<any>();
    const { c } = novo(resposta);
    c.placa = 'ABC-1234'; c.nomeMotorista = 'Joao'; c.custoFrete = 100;
    c.salvarLogistica();
    c.custoFrete = 999;
    resposta.next({});
    resposta.complete();
    expect(c.selected!.U_custoFrete).toBe(100);
  });

  it('resposta que chega depois de trocar de ordem nao altera a outra ordem', () => {
    const resposta = new Subject<any>();
    const { c } = novo(resposta);
    c.placa = 'ABC-1234'; c.nomeMotorista = 'Joao'; c.custoFrete = 100;
    c.salvarLogistica();
    c.selected = { DocEntry: 2, U_Status: 'Aberto', U_placa: 'XYZ-0000' } as any;
    resposta.next({});
    resposta.complete();
    expect(c.selected!.U_placa).toBe('XYZ-0000');
    expect(c.selected!.U_custoFrete).toBeUndefined();
    expect(c.loading).toBeFalse();
  });
});
