import { chaveGuardada, guardadasCom } from '../../../../core/guardados-por-usuario';
import { RetiradaComponent } from './retirada.component';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { defer, NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { SCREEN_SHOWS_ERRORS, SILENT_ERRORS } from '../../../../interceptors/error.interceptor';
import { aguardarPrevia } from '../../../service/aguardar-operacao';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { BPAddress } from '../../../model/business-partner/business-partner';
import { AlertService } from '../../../../shared/service/alert.service';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { ItemRetirada } from '../../../model/venda/item-retirada';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';

describe('RetiradaComponent - quantidade e confirmação', () => {
  /** Item A nas linhas com estas quantidades, com `aEntregar` por entregar no total. */
  function contrato(linhas: number[], aEntregar: number, reservado = 0, aguardandoAutorizacao: number | null = 0): VendaFutura {
    const contratado = linhas.reduce((s, q) => s + q, 0); const v = new VendaFutura();
    v.definirItens(linhas.map((U_quantity, i) => Object.assign(new LinhaItem(), { LineId: i + 1, U_itemCode: 'A', U_description: 'Produto', U_quantity, U_precoNegociado: 65 + i })));
    v.definirSaldo([{ item: 'A', contratado, entregue: contratado - aEntregar, reservado, aEntregar, aguardandoAutorizacao }]);
    return v;
  }
  function criar() {
    const alert = { confirm: jasmine.createSpy().and.resolveTo({ isConfirmed: true }), info: jasmine.createSpy().and.resolveTo({}),
      atencao: jasmine.createSpy().and.resolveTo({}), error: jasmine.createSpy().and.resolveTo({}), escolher: jasmine.createSpy().and.resolveTo({ isConfirmed: true }) };
    const service = { retirar: jasmine.createSpy().and.returnValue(of({})) };
    const c = new RetiradaComponent(alert as any, service as any);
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
    const { c, alert, service } = criar(); c.vendaFutura = contrato([10, 4], 8);
    const [l1, l2] = c.vendaFutura.AR_CF_LINHACollection;
    expect([l1, l2].map(l => c.disponivel(l))).toEqual([8, 4]);
    c.selectedItem = l1; c.quantity = 6; c.validateEhAdiciona();
    expect(c.disponivel(l2)).toBe(2); expect(c.filteredItems.map(o => o.description.replace(/\s/g, ' '))).toEqual(['Produto (linha 2, R$ 66,00) - Máximo nesta linha: 2']);
    c.selectedItem = l2; c.quantity = 3; c.validateEhAdiciona();
    expect(c.erroQuantidade).toBeTruthy(); expect(c.itensRetirados.length).toBe(1);
    c.quantity = 2; c.validateEhAdiciona(); await c.salvarPedido();
    const texto = alert.confirm.calls.mostRecent().args[0].replace(/\s/g, ' ');
    expect(texto.match(/saldo restante: 0/g).length).toBe(2);
    expect(texto).toContain('Produto (linha 1, R$ 65,00): 6'); expect(texto).toContain('Produto (linha 2, R$ 66,00): 2');
    expect(service.retirar.calls.mostRecent().args[0].itensRetirada.map((i: any) => i.descricao)).toEqual(['Produto', 'Produto']);
  });
  it('a recusa diz se quem limita é a linha ou o item', () => {
    const { c } = criar();
    const recusa = (v: VendaFutura, q: number) => { c.vendaFutura = v; c.selectedItem = v.AR_CF_LINHACollection[0]; c.quantity = q; c.validateEhAdiciona(); return c.erroQuantidade; };
    expect(recusa(contrato([15, 10], 17), 16)).toBe('A quantidade supera o máximo desta linha (15).');
    expect(recusa(contrato([15, 10], 17, 5), 13)).toBe('A quantidade supera o saldo disponível do item.');
    expect(recusa(contrato([15], 15), 16)).toBe('A quantidade supera o saldo disponível do item.');
  });
  it('desconta o que já está em outra retirada aberta; sem saldo lido não oferece item', () => {
    const { c } = criar(); c.vendaFutura = contrato([10], 8, 5);
    expect(c.disponivel(c.vendaFutura.AR_CF_LINHACollection[0])).toBe(3);
    c.vendaFutura = contrato([10], 8); c.vendaFutura.definirSaldo(null); expect(c.filteredItems).toEqual([]);
  });
  it('item todo reservado continua na lista, desligado e com o motivo; entregue por completo sai dela', () => {
    const { c } = criar();
    const opcoes = (...args: [number, number, number?]) => { c.vendaFutura = contrato([10], ...args); return c.filteredItems.map(o => [o.description, !!o.disabled]); };
    expect(opcoes(8, 8)).toEqual([['Produto - reservado em retiradas/pedidos abertos', true]]);
    expect(opcoes(8, 5, 3)).toEqual([['Produto - reservado em retiradas/pedidos abertos e em retiradas aguardando autorização', true]]);
    expect(opcoes(8, 0, 8)).toEqual([['Produto - reservado em retiradas aguardando autorização', true]]);
    expect(opcoes(8, 5, 1)).toEqual([['Produto - Qtd: 2', false]]);
    expect(opcoes(0, 0)).toEqual([]);
    c.vendaFutura = contrato([10, 4], 8, 8);
    expect(c.filteredItems.map(o => o.description.replace(/\s/g, ' '))).toEqual([
      'Produto (linha 1, R$ 65,00) - reservado em retiradas/pedidos abertos', 'Produto (linha 2, R$ 66,00) - reservado em retiradas/pedidos abertos']);
  });
  it('tela: a opção reservada vem desligada; sem ler as autorizações, avisa já ao abrir que o saldo pode ser menor', () => {
    TestBed.configureTestingModule({ declarations: [RetiradaComponent, SelectComponent], imports: [FormsModule],
      providers: [{ provide: AlertService, useValue: {} }, { provide: VendaFuturaService, useValue: {} }] });
    const tela = (v: VendaFutura, selecionar = true) => {
      const f = TestBed.createComponent(RetiradaComponent); f.componentInstance.vendaFutura = v;
      f.componentInstance.selectedItem = selecionar ? v.AR_CF_LINHACollection[0] : null; f.detectChanges(); return f.nativeElement as HTMLElement;
    };
    expect(tela(contrato([10], 8, 8)).querySelectorAll('option')[1].disabled).toBeTrue();
    const conhecida = tela(contrato([10], 8, 0, 3));
    expect(conhecida.querySelectorAll('option')[1].disabled).toBeFalse();
    expect(conhecida.textContent).toContain('Aguardando autorização: 3'); expect(conhecida.textContent).not.toContain('pode ser menor');
    expect(tela(contrato([10], 8, 0, null)).textContent).toContain('Saldo disponível: 8');
    for (const selecionar of [true, false]) expect(tela(contrato([10], 8, 0, null), selecionar).textContent).toContain('aguardam autorização: o saldo pode ser menor');
  });
  it('enquanto lê o saldo avisa; se falhar, mostra o erro e deixa tentar de novo', () => {
    TestBed.configureTestingModule({ declarations: [RetiradaComponent, SelectComponent], imports: [FormsModule],
      providers: [{ provide: AlertService, useValue: {} }, { provide: VendaFuturaService, useValue: {} }] });
    const abrir = (carregando: boolean, erro: boolean) => {
      const f = TestBed.createComponent(RetiradaComponent);
      f.componentRef.setInput('carregandoSaldo', carregando); f.componentRef.setInput('erroSaldo', erro); f.detectChanges();
      return { c: f.componentInstance, tela: f.nativeElement as HTMLElement };
    };
    expect(abrir(true, false).tela.textContent).toContain('Conferindo o saldo');
    const { c, tela } = abrir(false, true); const recarregar = spyOn(c.recarregarSaldo, 'emit');
    expect(tela.textContent).not.toContain('Conferindo o saldo');
    tela.querySelector<HTMLButtonElement>('.erro-saldo button').click(); expect(recarregar).toHaveBeenCalledTimes(1);
    expect(abrir(false, false).tela.querySelector('.erro-saldo')).toBeNull();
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
    expect(alert.error).toHaveBeenCalledOnceWith('Disponível: 1', 'Retirada não criada'); expect(alert.atencao).not.toHaveBeenCalled(); expect(c.resultadoIncerto).toBeFalse();
  });
  // um teste que termina sem confirmacao nao pode deixar a retirada para o proximo
  const limpar = () => Object.keys(localStorage).filter(it => it.startsWith('vf:')).forEach(it => localStorage.removeItem(it));
  beforeEach(limpar); afterEach(limpar);
  const chaves = (service: any) => service.retirar.calls.allArgs().map(([p]: any) => p.chave);
  it('depois de criada nada fica para reenviar, e a próxima retirada leva outra chave', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    const retirou = spyOn(c.eventoRetirou, 'emit'); let fechar: (v: any) => void;
    alert.info.and.returnValue(new Promise(r => fechar = r));
    await c.salvarPedido();
    expect(c.temRascunho).toBeFalse(); expect(c.loadingSalvar).toBeFalse();
    await c.salvarPedido(); expect(service.retirar).toHaveBeenCalledTimes(1);
    fechar!({}); await Promise.resolve(); expect(retirou).toHaveBeenCalledTimes(1);
    c.selectedItem = c.vendaFutura.AR_CF_LINHACollection[0]; c.quantity = 2; c.validateEhAdiciona(); await c.salvarPedido();
    const [a, b] = chaves(service); expect(a).toBeTruthy(); expect(b).toBeTruthy(); expect(a).not.toBe(b);
  });
  for (const erro of [{ status: 504, error: null }, { status: 0, error: {} }, { status: 502, error: '<html>' }, { status: 500, error: { message: 'Internal Server Error' } }, { status: 409, error: { codigo: 'RESULTADO_INCERTO' } },
    { status: 409, error: { codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Resultado desconhecido: confira as cotações do contrato antes de repetir.' } }]) {
    it(`resultado desconhecido ${JSON.stringify(erro)}: avisa, recarrega e repete os mesmos dados com a mesma chave`, async () => {
      const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
      service.retirar.and.returnValue(throwError(() => erro));
      const [fechou, recarregou] = [spyOn(c.retirados, 'emit'), spyOn(c.eventoRetirou, 'emit')];
      await c.salvarPedido(); await Promise.resolve();
      expect(alert.atencao.calls.mostRecent().args[0]).toBe('Resultado desconhecido: confira as cotações do contrato antes de repetir.');
      expect(alert.error).not.toHaveBeenCalled(); expect(fechou).toHaveBeenCalledTimes(1); expect(recarregou).toHaveBeenCalledTimes(1);
      expect(c.resultadoIncerto).toBeTrue();
      await c.salvarPedido(); c.itensRetirados[0].quantidade = 1; await c.salvarPedido();
      const [a, b, outra] = chaves(service); expect(b).toBe(a); expect(outra).not.toBe(a);
      await c.descartar(); expect(c.itensRetirados).toEqual([]); expect(c.resultadoIncerto).toBeTrue(); // a primeira continua sem confirmação
      c.restaurar(); expect(c.itensRetirados[0].quantidade).toBe(2);
      await c.descartar(); expect(c.resultadoIncerto).toBeFalse(); expect(c.itensRetirados).toEqual([]);
    });
  }
  it('chave já usada com outros itens (409 sem código) é recusa, não resultado incerto', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    const mensagem = 'Esta confirmação já foi usada com outros itens; abra a retirada de novo';
    service.retirar.and.returnValue(throwError(() => ({ status: 409, error: { mensagem, traceId: '' } })));
    const recarregou = spyOn(c.eventoRetirou, 'emit');
    await c.salvarPedido(); await Promise.resolve();
    expect(alert.error).toHaveBeenCalledOnceWith(mensagem, 'Retirada não criada'); expect(alert.atencao).not.toHaveBeenCalled();
    expect(c.resultadoIncerto).toBeFalse(); expect(recarregou).not.toHaveBeenCalled();
  });
  it('a chave cabe no formato do servidor, também sem randomUUID (página sem https)', async () => {
    const enviar = async () => { const { c, service } = criar(); c.quantity = 2; c.validateEhAdiciona(); await c.salvarPedido(); return chaves(service)[0]; };
    const formato = /^[A-Za-z0-9-]{8,64}$/;
    expect(await enviar()).toMatch(formato);
    spyOnProperty(globalThis as any, 'crypto', 'get').and.returnValue({});
    const semUuid = await enviar(); expect(semUuid).toMatch(formato); expect(semUuid).toMatch(/^dev-/);
  });
  it('500 com texto é a recusa do SAP: mostra o motivo e mantém os itens', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    service.retirar.and.returnValue(throwError(() => ({ status: 500, error: { mensagem: 'Período fechado', traceId: 'abc' } })));
    await c.salvarPedido();
    expect(alert.error).toHaveBeenCalledOnceWith('Período fechado', 'Erro - abc'); expect(c.resultadoIncerto).toBeFalse(); expect(c.itensRetirados.length).toBe(1);
  });
  it('401 é do interceptor: a tela não mostra outro aviso e mantém os itens', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    service.retirar.and.returnValue(throwError(() => ({ status: 401, error: { mensagem: 'x' } })));
    await c.salvarPedido();
    expect(alert.atencao).not.toHaveBeenCalled(); expect(alert.error).not.toHaveBeenCalled(); expect(c.itensRetirados.length).toBe(1);
  });
  describe('guardada no navegador', () => {
    const envios = () => guardadasCom<any>(null, 'retirada:77:'); const rascunhos = () => guardadasCom<any>(null, 'retirada-rascunho:77:');
    const abrirDeNovo = () => { const t = criar(); t.c.vendaFutura.DocEntry = 77; t.c.selectedItem = null; return t; };
    const incerta = async () => {
      const t = abrirDeNovo(); t.c.enderecoEntrega = new BPAddress('Fazenda'); t.c.selectedItem = t.c.vendaFutura.AR_CF_LINHACollection[0]; t.c.quantity = 2; t.c.validateEhAdiciona();
      t.service.retirar.and.returnValue(throwError(() => ({ status: 504, error: null }))); await t.c.salvarPedido(); return t;
    };
    const listaDeEnderecos = (c: RetiradaComponent, ...nomes: string[]) => {
      (c as any).service.enderecosEntrega = () => of(nomes.map((AddressName, i) => ({ AddressName, padrao: i === 0 })));
      c.carregaEnderecos();
    };

    for (const ordem of ['antes', 'depois'])
      it(`resultado incerto volta em outra abertura e repete com a mesma chave (endereços chegam ${ordem})`, async () => {
        const a = await incerta(); expect(a.c.podeSair(false)).toBeTrue(); expect(a.alert.confirm).toHaveBeenCalledTimes(1);
        const b = abrirDeNovo();
        if (ordem === 'antes') { listaDeEnderecos(b.c, 'Sede', 'Fazenda'); expect(b.c.enderecoEntrega.AddressName).toBe('Sede'); }
        b.c.restaurar();
        if (ordem === 'depois') listaDeEnderecos(b.c, 'Sede', 'Fazenda');
        expect(b.c.resultadoIncerto).toBeTrue(); expect(b.c.enderecoEntrega).toBe(b.c.enderecosEntrega[1].value as any);
        await b.c.salvarPedido();
        const [antes, depois] = [a, b].map(t => t.service.retirar.calls.mostRecent().args[0]);
        expect(depois.chave).toBe(antes.chave); expect(depois.shipToCode).toBe('Fazenda'); expect(JSON.stringify(depois)).toBe(JSON.stringify(antes));
        expect(envios()).toEqual([]); // criada: nada mais a repetir
        expect(b.c.enderecoEntrega.AddressName).toBe('Sede');
      });
    it('enviada sem endereço continua sem endereço, para a chave valer', async () => {
      const a = abrirDeNovo(); a.c.selectedItem = a.c.vendaFutura.AR_CF_LINHACollection[0]; a.c.quantity = 2; a.c.validateEhAdiciona();
      a.service.retirar.and.returnValue(throwError(() => ({ status: 0 }))); await a.c.salvarPedido();
      const b = abrirDeNovo(); b.c.restaurar(); listaDeEnderecos(b.c, 'Sede'); expect(b.c.enderecoEntrega).toBeNull();
      await b.c.salvarPedido(); expect(chaves(b.service)).toEqual(chaves(a.service));
    });
    it('já está guardada enquanto o envio não responde; mudar os itens depois gera outra chave', async () => {
      const a = abrirDeNovo(); a.c.selectedItem = a.c.vendaFutura.AR_CF_LINHACollection[0]; a.c.quantity = 2; a.c.validateEhAdiciona();
      a.service.retirar.and.returnValue(NEVER); await a.c.salvarPedido();
      expect(a.c.podeSair(false)).not.toBeTrue(); expect(await a.c.podeSair(false)).toBeFalse();
      const b = abrirDeNovo(); b.c.restaurar(); expect(b.c.resultadoIncerto).toBeTrue();
      b.c.itensRetirados[0].quantidade = 1; await b.c.salvarPedido(); expect(chaves(b.service)[0]).not.toBe(chaves(a.service)[0]);
      expect(envios().map(it => it.valor.chave)).toEqual(chaves(a.service)); // criar a outra nada diz sobre a primeira
    });
    it('editar e sair não mexe no que foi enviado: a edição volta à parte, e voltar ao enviado repete com a mesma chave', async () => {
      const a = await incerta(); const enviado = localStorage.getItem(envios()[0].entrada);
      a.c.itensRetirados[0].quantidade = 1; expect(a.c.diferenteDoEnviado).toBeTrue(); expect(a.c.podeSair(false)).toBeTrue();
      expect(localStorage.getItem(envios()[0].entrada)).toBe(enviado); expect(rascunhos().length).toBe(1);
      const b = abrirDeNovo(); b.c.restaurar(); expect(b.c.itensRetirados[0].quantidade).toBe(1); expect(b.c.diferenteDoEnviado).toBeTrue();
      b.alert.confirm.and.resolveTo({ isConfirmed: false }); await b.c.salvarPedido(); expect(b.alert.confirm.calls.mostRecent().args[0]).toContain('esta será OUTRA retirada');
      b.c.voltarAoEnviado(); expect(b.c.diferenteDoEnviado).toBeFalse(); b.alert.confirm.and.resolveTo({ isConfirmed: true }); await b.c.salvarPedido();
      expect(b.alert.confirm.calls.mostRecent().args[0]).not.toContain('OUTRA'); expect(chaves(b.service)).toEqual(chaves(a.service));
      expect(envios()).toEqual([]); expect(rascunhos()).toEqual([]);
    });
    it('sem nenhum item, "Fechar" ainda pergunta antes de descartar; sair só deixa guardado', async () => {
      const a = await incerta(); a.c.removerItem(0); a.alert.escolher.and.resolveTo({ isConfirmed: false, isDismissed: true }); const fechou = spyOn(a.c.fecharSemSalvar, 'emit');
      expect(await a.c.descartar()).toBeFalse(); expect(a.alert.escolher.calls.mostRecent().args[0]).toContain('confira as cotações'); expect(envios().length).toBe(1); expect(fechou).not.toHaveBeenCalled();
      expect(a.c.podeSair(false)).toBeTrue(); expect(envios()[0].valor.itens.length).toBe(1);
      a.c.restaurar(); expect(a.c.itensRetirados.length).toBe(1);
      a.alert.escolher.and.resolveTo({ isConfirmed: true }); expect(await a.c.descartar()).toBeTrue(); expect(envios()).toEqual([]); expect(a.c.resultadoIncerto).toBeFalse();
    });
    it('"Fechar e manter" fecha sem perder o envio, a chave nem a edição', async () => {
      const a = await incerta(); const enviado = localStorage.getItem(envios()[0].entrada); a.c.itensRetirados[0].quantidade = 1;
      a.alert.escolher.and.resolveTo({ isConfirmed: false, isDenied: true }); const fechou = spyOn(a.c.fecharSemSalvar, 'emit');
      expect(await a.c.descartar()).toBeTrue(); expect(fechou).toHaveBeenCalledTimes(1); expect(a.alert.escolher.calls.mostRecent().args.slice(1, 3)).toEqual(['Descartar', 'Fechar e manter']);
      expect(localStorage.getItem(envios()[0].entrada)).toBe(enviado); expect(a.c.resultadoIncerto).toBeTrue(); expect(a.c.itensRetirados[0].quantidade).toBe(1);
      const b = abrirDeNovo(); b.c.restaurar(); expect(b.c.itensRetirados[0].quantidade).toBe(1); b.c.voltarAoEnviado();
      await b.c.salvarPedido(); expect(chaves(b.service)).toEqual(chaves(a.service));
    });
    describe('duas sem confirmação no mesmo contrato', () => {
      const duas = async () => { const t = await incerta(); t.c.itensRetirados[0].quantidade = 1; await t.c.salvarPedido(); expect(envios().length).toBe(2); return t; };
      const qtds = () => envios().map(it => it.valor.itens[0].quantidade).sort();
      it('descartar apaga só a que está na tela, e a outra aparece na próxima abertura', async () => {
        const a = await duas(); expect(a.c.mostrada.itens[0].quantidade).toBe(1); expect(a.c.avisoOutras).toBe('Há mais 1 retirada sem confirmação neste contrato.');
        expect(await a.c.descartar()).toBeTrue(); expect(a.alert.escolher.calls.mostRecent().args[0]).toContain('Há mais 1 retirada sem confirmação'); expect(qtds()).toEqual([2]);
        a.c.restaurar(); expect(a.c.itensRetirados[0].quantidade).toBe(2); expect(a.c.diferenteDoEnviado).toBeFalse(); expect(a.c.avisoOutras).toBe('');
        const [chave] = chaves(a.service); await a.c.salvarPedido(); expect(a.service.retirar.calls.mostRecent().args[0].chave).toBe(chave);
      });
      it('em outra abertura mostra a mais antiga, e é ela que o descarte apaga', async () => {
        await duas(); const maisAntiga = envios()[0]; const b = abrirDeNovo(); b.c.restaurar(); expect(b.c.mostrada.chave).toBe(maisAntiga.valor.chave);
        await b.c.descartar(); expect(envios().length).toBe(1); expect(envios()[0].entrada).not.toBe(maisAntiga.entrada);
      });
      it('com a tela editada, descartar apaga só a edição: não dá para saber de qual ela é', async () => {
        const a = await duas(); a.c.itensRetirados[0].quantidade = 3; expect(a.c.mostrada).toBeUndefined(); expect(a.c.avisoOutras).toBe('Há 2 retiradas sem confirmação neste contrato.');
        await a.c.descartar(); expect(a.alert.escolher.calls.mostRecent().args[0]).toContain('Só os dados que estão na tela serão descartados. Há 2 retiradas'); expect(qtds()).toEqual([1, 2]);
        expect(a.c.itensRetirados).toEqual([]); expect(rascunhos()).toEqual([]); a.c.restaurar(); expect(a.c.mostrada).toBeDefined();
      });
    });
    it('aba aberta além de 24 h: não repete com a chave que o servidor esqueceu', async () => {
      const a = await incerta(); a.service.retirar.calls.reset(); const depois = Date.now() + 24 * 3600 * 1000; spyOn(Date, 'now').and.returnValue(depois);
      await a.c.salvarPedido(); expect(a.service.retirar).not.toHaveBeenCalled(); expect(a.alert.atencao.calls.mostRecent().args[0]).toContain('Verifique as cotações deste contrato antes de criar de novo');
      expect(a.c.resultadoIncerto).toBeFalse(); expect(envios()).toEqual([]);
    });
    it('recusa e descarte apagam; depois de 24 h nada volta, e a entrada espera o aviso do contrato', async () => {
      const a = await incerta(); expect(envios().length).toBe(1); await a.c.descartar(); expect(envios()).toEqual([]);
      const r = abrirDeNovo(); r.c.selectedItem = r.c.vendaFutura.AR_CF_LINHACollection[0]; r.c.quantity = 2; r.c.validateEhAdiciona();
      r.service.retirar.and.returnValue(throwError(() => ({ status: 400, error: { mensagem: 'Disponível: 1' } }))); await r.c.salvarPedido(); expect(envios()).toEqual([]);
      await incerta(); const { entrada, valor } = envios()[0]; localStorage.setItem(entrada, JSON.stringify({ ...valor, em: valor.em - 24 * 3600 * 1000 }));
      const b = abrirDeNovo(); b.c.restaurar(); expect(b.c.temRascunho).toBeFalse(); expect(b.c.resultadoIncerto).toBeFalse(); expect(envios().length).toBe(1);
      localStorage.setItem(entrada, '{'); b.c.restaurar(); expect(b.c.temRascunho).toBeFalse();
    });
    it('recusa de uma repetição não apaga o resultado incerto anterior', async () => {
      const a = await incerta(); a.service.retirar.and.returnValue(throwError(() => ({ status: 400, error: { mensagem: 'x' } }))); await a.c.salvarPedido();
      expect(envios().length).toBe(1);
    });
    it('é de quem enviou: outro login não vê, e o fim da sessão não muda o dono', async () => {
      const entrar = (jti: string) => localStorage.setItem('token', `x.${btoa(JSON.stringify({ jti }))}.y`); const daMaria = chaveGuardada('1', 'retirada-rascunho:77:');
      try {
        entrar('1'); const a = abrirDeNovo(); a.c.selectedItem = a.c.vendaFutura.AR_CF_LINHACollection[0]; a.c.quantity = 2; a.c.validateEhAdiciona();
        localStorage.removeItem('token'); a.c.podeSair(true); expect(localStorage.getItem(daMaria)).not.toBeNull();
        entrar('2'); const b = abrirDeNovo(); b.c.restaurar(); expect(b.c.temRascunho).toBeFalse();
        entrar('1'); const c = abrirDeNovo(); c.c.restaurar(); expect(c.c.temRascunho).toBeTrue();
      } finally { localStorage.removeItem('token'); localStorage.removeItem(daMaria); }
    });
    it('sem conseguir guardar, o resultado incerto pergunta antes de sair', async () => {
      const a = await incerta(); spyOn(Storage.prototype, 'setItem').and.throwError('cheio'); a.alert.confirm.calls.reset(); a.alert.confirm.and.resolveTo({ isConfirmed: false });
      expect(await a.c.podeSair(false)).toBeFalse(); expect(a.alert.confirm).toHaveBeenCalledTimes(1); expect(a.alert.escolher).not.toHaveBeenCalled(); // sem guardar, manter seria mentira
    });
    it('sem sessão sai sem pergunta e os itens voltam depois do login, sem aviso de resultado incerto', async () => {
      const a = abrirDeNovo(); a.c.selectedItem = a.c.vendaFutura.AR_CF_LINHACollection[0]; a.c.quantity = 2; a.c.validateEhAdiciona();
      expect(a.c.podeSair(true)).toBeTrue(); expect(a.alert.confirm).not.toHaveBeenCalled();
      const b = abrirDeNovo(); b.c.restaurar(); expect(JSON.stringify(b.c.itensRetirados)).toBe(JSON.stringify(a.c.itensRetirados)); expect(b.c.resultadoIncerto).toBeFalse();
      b.service.retirar.and.returnValue(throwError(() => ({ status: 401 }))); await b.c.salvarPedido();
      const c = abrirDeNovo(); c.c.restaurar(); expect(c.c.itensRetirados.length).toBe(1); expect(c.c.resultadoIncerto).toBeFalse();
    });
  });
  it('não envia duas vezes enquanto a primeira não responde', async () => {
    const { c, service } = criar(); c.quantity = 2; c.validateEhAdiciona(); service.retirar.and.returnValue(NEVER);
    await c.salvarPedido(); await c.salvarPedido();
    expect(service.retirar).toHaveBeenCalledTimes(1); expect(c.loadingSalvar).toBeTrue();
  });
  it('o envio não abre o alerta global por cima do da tela', () => {
    const http = { post: jasmine.createSpy('post').and.returnValue(of({})) };
    new VendaFuturaService({ getHost: () => '' } as any, http as any).retirar({} as any);
    expect(http.post.calls.mostRecent().args[2].context.get(SCREEN_SHOWS_ERRORS)).toBeTrue();
    expect(http.post.calls.mostRecent().args[2].context.get(SILENT_ERRORS)).toBeFalse();
  });
  it('a confirmação também avisa quando as autorizações não foram lidas', async () => {
    for (const [aguardando, avisa] of [[null, true], [0, false]] as const) {
      const { c, alert } = criar(); c.vendaFutura = contrato([10], 3, 0, aguardando); c.selectedItem = c.vendaFutura.AR_CF_LINHACollection[0];
      c.quantity = 2; c.validateEhAdiciona(); await c.salvarPedido();
      expect(alert.confirm.calls.mostRecent().args[0].includes(c.avisoAutorizacoes)).toBe(avisa);
    }
  });
  it('confirma os itens e saldo antes de enviar', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    await c.salvarPedido();
    expect(alert.confirm.calls.mostRecent().args[0]).toContain('saldo restante: 1');
    expect(service.retirar).toHaveBeenCalled();
  });
  const endereco = (AddressName: string, padrao = false) => ({ AddressName, AddressType: 'bo_ShipTo', Street: 'RUA EXEMPLO', StreetNo: null, ZipCode: null, U_Localidade: 5, padrao });
  function comEnderecos(...respostas: Observable<any>[]) {
    const enderecosEntrega = jasmine.createSpy('enderecosEntrega').and.returnValues(...respostas);
    TestBed.configureTestingModule({ declarations: [RetiradaComponent, SelectComponent], imports: [FormsModule],
      providers: [{ provide: AlertService, useValue: {} }, { provide: VendaFuturaService, useValue: { enderecosEntrega } }] });
    const f = TestBed.createComponent(RetiradaComponent); const tela: HTMLElement = f.nativeElement;
    f.componentRef.setInput('vendaFutura', Object.assign(new VendaFutura(), { DocEntry: 77 })); f.detectChanges();
    return { f, c: f.componentInstance, tela, enderecosEntrega, ver: () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); } };
  }
  it('endereço: começa no que o servidor marcou como padrão, e a marca não fica no endereço', () => {
    const { c, tela, enderecosEntrega } = comEnderecos(of([endereco('MATRIZ'), endereco('FAZENDA', true)]));
    expect(enderecosEntrega).toHaveBeenCalledOnceWith(77); expect(c.enderecoEntrega.AddressName).toBe('FAZENDA');
    expect(c.enderecoEntrega).toBe(c.enderecosEntrega[1].value as any); expect('padrao' in c.enderecoEntrega).toBeFalse();
    expect(tela.textContent).toContain('Entrega | MATRIZ | RUA EXEMPLO | - | -');
  });
  it('endereços que não carregam: diz que falhou, sem dizer que o cliente não tem, e tenta de novo', () => {
    const { tela, ver } = comEnderecos(throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO' } })), of([]));
    expect(tela.textContent).toContain('Não foi possível carregar os endereços'); expect(tela.textContent).not.toContain('não possui endereço');
    tela.querySelector<HTMLButtonElement>('.erro-enderecos button').click(); ver();
    expect(tela.querySelector('.erro-enderecos')).toBeNull(); expect(tela.textContent).toContain('não possui endereço');
  });
  it('quem não pode retirar neste contrato vê o motivo do servidor, sem tentar de novo', () => {
    const { tela } = comEnderecos(throwError(() => ({ status: 403, error: { mensagem: 'Contrato de outro vendedor.' } })));
    expect(tela.querySelector('.erro-enderecos').textContent.trim()).toBe('Contrato de outro vendedor.');
    expect(tela.querySelector('.erro-enderecos button')).toBeNull(); expect(tela.textContent).not.toContain('não possui endereço');
  });
  it('só cria a retirada depois que a leitura dos endereços termina, com lista, vazia ou com erro', async () => {
    const fins: ((r: Subject<any>) => void)[] = [r => r.next([endereco('FAZENDA', true)]), r => r.next([]), r => r.error({ status: 504 })];
    for (const terminar of fins) {
      const lenta = new Subject<any>(); const { c, tela, ver } = comEnderecos(lenta); const confirm = jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false });
      (c as any).alertService = { confirm }; c.vendaFutura = contrato([10], 3); c.itensRetirados = [new ItemRetirada('A', 2, 'Produto', 1)]; ver();
      const botao = () => tela.querySelector<HTMLButtonElement>('.btn-primary');
      expect(botao().disabled).toBeTrue(); expect(tela.querySelector('.aguarda-enderecos')).not.toBeNull();
      await c.salvarPedido(); expect(confirm).not.toHaveBeenCalled();
      terminar(lenta); ver(); expect(botao().disabled).toBeFalse(); expect(tela.querySelector('.aguarda-enderecos')).toBeNull();
      await c.salvarPedido(); expect(confirm).toHaveBeenCalledTimes(1); TestBed.resetTestingModule();
    }
  });
  it('mostra o carregamento durante a repetição da consulta de endereços e cancela ao sair', fakeAsync(() => {
    const segundaResposta = new Subject<any>();
    const consulta = jasmine.createSpy('consulta').and.returnValues(
      throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO' } })),
      segundaResposta,
    );
    const { f, tela, ver } = comEnderecos(aguardarPrevia(defer(consulta)));
    expect(tela.textContent).toContain('Carregando endereços');
    tick(500); ver();
    expect(consulta).toHaveBeenCalledTimes(2);
    expect(tela.textContent).toContain('Carregando endereços');
    expect(tela.querySelector('.erro-enderecos')).toBeNull();
    f.destroy();
    expect(segundaResposta.observed).toBeFalse();
  }));
  it('retirada segura por uma regra de autorização não é anunciada como criada', async () => {
    const { c, alert, service } = criar(); c.quantity = 2; c.validateEhAdiciona();
    service.retirar.and.returnValue(of({ pendente: true, motivo: 'Desconto acima do limite' }));
    await c.salvarPedido();
    expect(alert.info).not.toHaveBeenCalled(); expect(alert.atencao.calls.mostRecent().args[0]).toContain('Desconto acima do limite'); expect(c.itensRetirados).toEqual([]);
  });
});
