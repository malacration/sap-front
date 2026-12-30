import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { DEFAULT_CURRENCY_CODE, LOCALE_ID, NO_ERRORS_SCHEMA } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { ComissaoService } from '../../../../modulos/sap-shared/_services/comissao.service';
import { of, Subject, throwError } from 'rxjs';
import { AlertService } from '../../../../shared/service/alert.service';
import { CondicaoPagamentoService } from '../../../service/condicao-pagamento.service';
import { TrocaContratoService } from '../../../service/troca-contrato.service';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { SCREEN_SHOWS_ERRORS, SILENT_ERRORS } from '../../../../interceptors/error.interceptor';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { TrocaComponent } from './troca.component';
import { Item } from '../../../model/item';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';
import { ItensComponent } from '../../document/itens/itens.component';

/**
 * A troca precificava os produtos novos sem o desconto da condicao de pagamento. Agora usa a
 * condicao do pedido original, gravada no contrato (U_condicaoPagamento).
 */
function previaOk(extra: any = {}) {
  return Object.assign({
    contrato: 658, tipoFrete: 'ENTREGA', quantidadeAtual: 400, quantidadeNova: 416, quantidadeAdicionada: 17, quantidadeRemovida: 1,
    produtosAtual: 21248, produtosNovo: 22096, diferencaProdutos: 848, freteAtual: 2880, freteNovo: 3223.15, diferencaFrete: 343.15,
    saldoFrete: { freteResidual: 2880, quantidadeResidual: 400, porUnidade: 7.2 }, freteRemovido: null,
    freteAdicionado: { quantidade: 16, porUnidade: 21.447, total: 343.15, base: 'TABELA' }, diferencaTotal: 1191.15,
    boletosCancelar: [], boletosEmitir: [], liberacoesNecessarias: [], liberacoesFaltantes: [], erros: [], avisos: [], podeConfirmar: true,
  }, extra);
}

/** Linha do item A, com `aEntregar` por entregar no item. */
function linha(LineId: number, U_quantity: number, aEntregar: number, U_precoNegociado = 53): LinhaItem {
  return Object.assign(new LinhaItem(), { U_itemCode: 'A', U_description: 'A', LineId, U_precoNegociado, U_quantity,
    saldo: { item: 'A', contratado: U_quantity, entregue: U_quantity - aEntregar, reservado: 0, aEntregar } });
}

describe('TrocaComponent - condicao de pagamento do contrato', () => {

  let component: TrocaComponent;
  let buscas: number;

  function item(tabela: string, preco = 100) {
    return Object.assign(new Item(), { ItemCode: 'NOVO', ItemDescription: 'Produto', PriceList: tabela, UnitPrice: preco, quantidade: 1 });
  }

  beforeEach(() => {
    buscas = 0;
    const condicoes = {
      getByTabelaParaContrato: (tabela: number) => {
        buscas++;
        return of(tabela == 3 ? [{ GroupNum: '15', PymntGroup: '30 dias', ListNum: '3', U_desconto: 5, U_juros: 2 }] : []);
      }
    };
    component = new TrocaComponent({ info: () => Promise.resolve() } as any, {} as any, condicoes as any,
      { previa: () => of(previaOk()) } as any);
    component.vendaFutura = Object.assign(new VendaFutura(), { U_condicaoPagamento: 15 });
  });

  it('aplica desconto e juros da condicao do contrato ao produto novo', () => {
    const novo = item('3');
    component.changeItensNovos([novo]);

    //100 x 0,95 x 1,02
    expect(Number(novo.unitPriceLiquid())).toEqual(96.9);
    expect(novo.GroupNum).toEqual('15');
    expect(component.pendenciasCondicao).toEqual([]);
    expect(component.condicaoOk).toBeTrue();
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeTrue();
  });

  it('bloqueia produto de tabela sem a condicao do contrato', () => {
    component.changeItensNovos([item('9')]);

    expect(component.pendenciasCondicao.length).toEqual(1);
    component.carregarPrevia().subscribe();
    expect(component.previa).toBeNull();
    expect(component.podeConfirmar).toBeFalse();
  });

  describe('contrato antigo, sem a condicao gravada', () => {
    let previa: jasmine.Spy;
    beforeEach(() => {
      component.vendaFutura.U_condicaoPagamento = null;
      previa = (component as any).trocaService.previa = jasmine.createSpy('previa').and.returnValue(of(previaOk({ condicaoPagamento: 15 })));
    });

    it('usa a condicao que a previa devolve, sem gravar no contrato da tela', () => {
      const novo = item('3');
      component.changeItensNovos([novo]);

      expect(Number(novo.unitPriceLiquid())).toEqual(96.9);
      expect(component.condicaoOk).toBeTrue();
      expect(component.vendaFutura.U_condicaoPagamento).toBeNull();
      component.changeItensNovos([novo, item('3')]);
      expect(previa).toHaveBeenCalledTimes(1);
      component.carregarPrevia().subscribe();
      expect(component.podeConfirmar).toBeTrue();
    });

    it('a busca lenta da condicao para ao tirar os produtos ou sair, e pode ser refeita', () => {
      const buscas: Subject<any>[] = []; previa.and.callFake(() => { const r = new Subject<any>(); buscas.push(r); return r; });
      component.changeItensNovos([item('3')]); expect(buscas[0].observed).toBeTrue(); component.changeItensNovos([]); expect(buscas[0].observed).toBeFalse();
      component.changeItensNovos([item('3')]); buscas[1].error({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }); expect(component.condicaoDemorou).toBeTrue(); expect(component.carregandoCondicao).toBeFalse();
      component.aplicaCondicaoDoContrato(); expect(component.condicaoDemorou).toBeFalse(); expect(buscas[2].observed).toBeTrue(); component.ngOnDestroy(); expect(buscas[2].observed).toBeFalse();
    });

    it('digitacao durante a busca nao repete a chamada e vale o ultimo produto', () => {
      const resposta = new Subject<any>();
      previa.and.returnValue(resposta);
      const novo = item('3');
      component.changeItensNovos([item('3')]);
      component.changeItensNovos([novo]);
      expect(component.carregandoCondicao).toBeTrue();
      expect(component.podeConfirmar).toBeFalse();
      resposta.next(previaOk({ condicaoPagamento: 15 })); resposta.complete();
      expect(previa).toHaveBeenCalledTimes(1);
      expect(Number(novo.unitPriceLiquid())).toEqual(96.9);
      expect(component.carregandoCondicao).toBeFalse();
    });

    it('pedido original sem condicao bloqueia; removido o produto, a troca segue', () => {
      previa.and.returnValue(of(previaOk({ condicaoPagamento: null })));
      component.changeItensNovos([item('3')]);
      expect(component.pendenciasCondicao[0]).toContain('não tem condição de pagamento');
      expect(component.podeConfirmar).toBeFalse();
      component.changeItensNovos([]);
      expect(component.condicaoOk).toBeTrue();
    });

    it('falha na previa bloqueia e tenta de novo na proxima mudanca', () => {
      previa.and.returnValues(throwError(() => ({ status: 409, error: { mensagem: 'Contrato ocupado' } })), of(previaOk({ condicaoPagamento: 15 })));
      component.changeItensNovos([item('3')]);
      expect(component.pendenciasCondicao).toEqual(['Contrato ocupado']);
      component.changeItensNovos([item('3')]);
      expect(component.pendenciasCondicao).toEqual([]);
    });
  });

  it('busca a condicao uma vez por tabela', () => {
    component.changeItensNovos([item('3')]);
    component.changeItensNovos([item('3'), item('3')]);

    expect(buscas).toEqual(1);
  });
});


describe('TrocaComponent - previa, frete e liberacoes', () => {

  let component: TrocaComponent;
  let troca: any;
  let alertas: string[];
  let avisos: jasmine.Spy;

  function retirar(qtd = 1) {
    component.itensRetirados = [{ itemCode: 'A', quantidade: qtd, descricao: 'A', lineId: 0, precoNegociado: 53 } as any];
  }

  beforeEach(() => {
    alertas = [];
    troca = {
      previa: jasmine.createSpy('previa').and.returnValue(of(previaOk())),
      trocar: jasmine.createSpy('trocar').and.returnValue(of([])),
      solicitarLiberacao: jasmine.createSpy('solicitar').and.returnValue(of(undefined)),
      trocarCodigo: jasmine.createSpy('trocarCodigo').and.callFake((_c: number, regra: string) =>
        of({ nonce: 'n-' + regra, regra, contrato: 658, expiraEm: '' })),
      cancelarLiberacao: jasmine.createSpy('cancelar').and.returnValue(of(undefined)),
    };
    avisos = jasmine.createSpy('atencao').and.resolveTo({});
    component = new TrocaComponent({ info: (m: string) => { alertas.push(m); return Promise.resolve(); }, atencao: avisos } as any,
      {} as any, {} as any, troca);
    component.vendaFutura = Object.assign(new VendaFutura(), { DocEntry: 658, U_condicaoPagamento: 15 });
  });

  it('mudar os itens cancela na hora a previa que ainda repete; tirar tudo tambem, e sair tambem', fakeAsync(() => {
    const respostas: Subject<any>[] = []; troca.previa.and.callFake(() => { const r = new Subject<any>(); respostas.push(r); return r; });
    component.ngOnInit(); retirar(); component.agendarPrevia(); tick(400); expect(respostas[0].observed).toBeTrue();
    retirar(2); component.agendarPrevia(); expect(respostas[0].observed).toBeFalse(); expect(component.podeConfirmar).toBeFalse();
    tick(399); expect(respostas.length).toBe(1); tick(1); expect(respostas[1].observed).toBeTrue();
    component.itensRetirados = []; component.agendarPrevia(); expect(respostas[1].observed).toBeFalse(); tick(400); expect(respostas.length).toBe(2); expect(component.carregandoPrevia).toBeFalse();
    retirar(); component.agendarPrevia(); tick(400); component.ngOnDestroy(); expect(respostas[2].observed).toBeFalse();
  }));

  it('fechar a troca cancela a previa que ainda repete', fakeAsync(() => {
    const lenta = new Subject<any>(); troca.previa.and.returnValue(lenta); (component as any).alertService.confirm = () => Promise.resolve({ isConfirmed: true });
    component.ngOnInit(); retirar(); component.agendarPrevia(); tick(400); expect(lenta.observed).toBeTrue();
    component.descartar(); tick(); expect(lenta.observed).toBeFalse(); tick(400); expect(troca.previa).toHaveBeenCalledTimes(1); component.ngOnDestroy();
  }));

  it('SAP lento: a previa pode ser pedida de novo; uma recusa nao oferece isso', fakeAsync(() => {
    component.ngOnInit(); retirar(); troca.previa.and.returnValue(throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO', mensagem: 'A consulta está demorando.' } })));
    component.agendarPrevia(); tick(400); expect(component.previaDemorou).toBeTrue(); expect(component.erroPrevia).toContain('demorando'); expect(component.podeConfirmar).toBeFalse();
    troca.previa.and.returnValue(of(previaOk())); component.agendarPrevia(); expect(component.previaDemorou).toBeFalse(); tick(400); expect(component.podeConfirmar).toBeTrue();
    troca.previa.and.returnValue(throwError(() => ({ status: 409, error: { mensagem: 'Contrato ocupado.' } }))); component.agendarPrevia(); tick(400); expect(component.previaDemorou).toBeFalse();
    component.ngOnDestroy();
  }));

  it('troca so de entrada pode ser confirmada', () => {
    component.itensNovos = [Object.assign(new Item(), { ItemCode: 'B', PriceList: '3', UnitPrice: 53, quantidade: 10 })];
    component.carregarPrevia().subscribe();
    expect(component.temAlteracao).toBeTrue();
    expect(component.podeConfirmar).toBeTrue();
  });

  it('erro na previa desliga o confirmar e mostra o motivo', () => {
    troca.previa.and.returnValue(of(previaOk({ erros: ['Contrato de entrega sem valor de frete.'], podeConfirmar: false })));
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeFalse();
    expect(component.motivoBloqueio).toContain('sem valor de frete');
  });

  it('falha HTTP da previa desliga o confirmar', () => {
    troca.previa.and.returnValue(throwError(() => ({ status: 409, error: { mensagem: 'Contrato ocupado' } })));
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.erroPrevia).toEqual('Contrato ocupado');
    expect(component.podeConfirmar).toBeFalse();
  });

  it('hides technical ODBC errors from the preview', () => {
    troca.previa.and.returnValue(throwError(() => ({ status: 500, error: { mensagem: 'No matching records found (ODBC -2028)' } })));
    retirar(); component.carregarPrevia().subscribe();
    expect(component.erroPrevia).toBe('Não foi possível calcular a troca. Revise os itens e tente novamente.');
  });

  it('shows the bank boleto refusal returned by the preview', () => {
    troca.previa.and.returnValue(throwError(() => ({ status: 409, error: { message: 'Cancele o boleto no banco.' } })));
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.erroPrevia).toBe('Cancele o boleto no banco.');
    expect(component.podeConfirmar).toBeFalse();
  });

  it('desconto alterado no produto novo desatualiza a previa e desliga o confirmar', () => {
    const condicoes = { getByTabelaParaContrato: () => of([{ GroupNum: '15', PymntGroup: '30 dias', ListNum: '3', U_desconto: 0, U_juros: 0 }]) };
    component = new TrocaComponent({ info: () => Promise.resolve() } as any, {} as any, condicoes as any, troca);
    component.vendaFutura = Object.assign(new VendaFutura(), { DocEntry: 658, U_condicaoPagamento: 15 });
    const itens = new ItensComponent({ getByIdTabela: () => of({ Code: '1', U_desconto: 12 }) } as any);
    itens.changeItens.subscribe(lista => component.changeItensNovos(lista));
    itens.addItem(Object.assign(new Item(), { ItemCode: 'B', ItemDescription: 'B', PriceList: '3', UnitPrice: 53 }));
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeTrue();

    itens.descontoChange(itens.itens[0], 5);

    expect(component.previaDesatualizada).toBeTrue();
    expect(component.podeConfirmar).toBeFalse();
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeTrue();
  });

  it('retirada valida contra o saldo disponivel, nao contra o contratado', () => {
    component.selectedItem = linha(0, 400, 10);
    component.quantity = 20;
    component.validateEhAdiciona();
    expect(component.itensRetirados.length).toEqual(0);
    expect(alertas.length).toEqual(1);

    component.selectedItem = linha(0, 400, 10);
    component.quantity = 10;
    component.validateEhAdiciona();
    expect(component.itensRetirados.length).toEqual(1);
  });

  it('previa desatualizada desliga o confirmar ate o novo calculo', () => {
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeTrue();
    component.agendarPrevia();
    expect(component.podeConfirmar).toBeFalse();
  });

  it('retirada esconde o frete e nao deixa digitar', () => {
    troca.previa.and.returnValue(of(previaOk({ tipoFrete: 'RETIRADA', freteAtual: 0, freteNovo: 0, diferencaFrete: 0, freteAdicionado: null })));
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.retirada).toBeTrue();
    expect(component.podeDigitarFrete).toBeFalse();
  });

  it('frete digitado vai no pedido so com o checkbox ligado', () => {
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.podeDigitarFrete).toBeTrue();
    component.freteManualPorUnidade = 1.5;
    expect(component.montarPedido().freteManualPorUnidade).toBeNull();
    component.freteManualAtivo = true;
    expect(component.montarPedido().freteManualPorUnidade).toEqual(1.5);
    component.freteManualAtivo = false;
    component.changeFreteManual();
    expect(component.freteManualPorUnidade).toBeNull();
  });

  it('descartar esquece o frete digitado, os codigos e as liberacoes, mesmo a que ainda estava a caminho', async () => {
    (component as any).alertService.confirm = () => Promise.resolve({ isConfirmed: true });
    const codigo = new Subject<any>(); troca.trocarCodigo.and.returnValue(codigo);
    retirar(); component.liberacoes.set('INADIMPLENCIA_CONTRATO', { nonce: 'n' } as any);
    component.freteManualAtivo = true; component.freteManualPorUnidade = 5;
    component.codigos = { FRETE_TROCA: 'ab12cd', DESCONTO_CONTRATO: 'x' }; component.validarCodigo('FRETE_TROCA');
    const limpo = () => expect([component.freteManualAtivo, component.freteManualPorUnidade, component.codigos, component.liberacoes.size]).toEqual([false, null, {}, 0]);
    expect(await component.descartar()).toBeTrue(); limpo();
    codigo.next({ nonce: 'n-f', regra: 'FRETE_TROCA', contrato: 658, expiraEm: '', frete: 30 }); limpo();
    expect(component.validando.size).toBe(0);
    retirar(); expect(component.montarPedido().freteManualPorUnidade).toBeNull(); expect(component.montarPedido().liberacoes).toEqual([]);
  });

  const sobras: [string, () => void][] = [
    ['frete digitado', () => component.freteManualAtivo = true],
    ['liberacao', () => component.liberacoes.set('FRETE_TROCA', { nonce: 'n' } as any)],
    ['codigo digitado', () => component.codigos = { FRETE_TROCA: 'ab12cd' }],
  ];
  sobras.forEach(([nome, deixar]) => it(`${nome} com os itens desfeitos ainda e rascunho: fechar pergunta e limpa`, async () => {
    const confirm = (component as any).alertService.confirm = jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: true });
    component.codigos = { FRETE_TROCA: ' ' }; expect(component.temRascunho).toBeFalse();
    retirar(); deixar(); component.removerItem(0); expect(component.modo).toBeNull();
    expect(component.temRascunho).toBeTrue();
    expect(await component.descartar()).toBeTrue(); expect(confirm).toHaveBeenCalledTimes(1); expect(component.temRascunho).toBeFalse();
  }));

  it('manter a troca ao fechar mantem o frete digitado e as liberacoes', async () => {
    (component as any).alertService.confirm = () => Promise.resolve({ isConfirmed: false });
    retirar(); component.freteManualAtivo = true; component.freteManualPorUnidade = 5; component.liberacoes.set('FRETE_TROCA', { nonce: 'n' } as any);
    expect(await component.descartar()).toBeFalse();
    expect([component.freteManualAtivo, component.freteManualPorUnidade, component.liberacoes.size]).toEqual([true, 5, 1]);
  });

  it('frete digitado e depois remocao liquida: o campo continua na tela ate ser desligado', async () => {
    TestBed.configureTestingModule({ declarations: [TrocaComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: TrocaContratoService, useValue: troca }, ...[AlertService, VendaFuturaService, CondicaoPagamentoService].map(provide => ({ provide, useValue: {} }))] });
    const f = TestBed.createComponent(TrocaComponent); const c = f.componentInstance; const tela: HTMLElement = f.nativeElement;
    const ver = async () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); await f.whenStable(); f.detectChanges(); return tela.querySelector<HTMLInputElement>('#freteManual'); };
    const remocao = { quantidadeAdicionada: 0, quantidadeRemovida: 10 };
    c.vendaFutura = Object.assign(new VendaFutura(), { DocEntry: 658, AR_CF_LINHACollection: [] });
    c.itensRetirados = [{ itemCode: 'A', quantidade: 10, descricao: 'A', lineId: 0, precoNegociado: 53 } as any];
    c.freteManualAtivo = true; c.freteManualPorUnidade = 5;
    troca.previa.and.returnValue(of(previaOk({ ...remocao, erros: ['Frete digitado só vale quando a troca adiciona quantidade ao contrato.'], podeConfirmar: false })));
    c.carregarPrevia().subscribe();
    const campo = await ver(); expect(campo?.checked).toBeTrue();
    campo.click();
    expect(c.montarPedido().freteManualPorUnidade).toBeNull(); expect(c.previaDesatualizada).toBeTrue();
    troca.previa.and.returnValue(of(previaOk(remocao))); c.carregarPrevia().subscribe();
    expect(await ver()).toBeNull(); expect(c.podeConfirmar).toBeTrue();
    f.destroy();
  });

  it('com erro na previa mostra o motivo uma vez e so oferece codigo para trocar uma liberacao ja usada', () => {
    troca.previa.and.returnValue(of(previaOk({ erros: ['Existem entregas programadas'], podeConfirmar: false,
      liberacoesNecessarias: ['INADIMPLENCIA_CONTRATO'], liberacoesFaltantes: ['INADIMPLENCIA_CONTRATO'] })));
    retirar(); component.carregarPrevia().subscribe();
    expect(component.regrasVisiveis).toEqual([]);
    expect(component.motivoAoLadoDoBotao).toBeNull(); expect(component.podeConfirmar).toBeFalse();
    component.liberacoes.set('INADIMPLENCIA_CONTRATO', { nonce: 'n' } as any);
    expect(component.regrasVisiveis).toEqual(['INADIMPLENCIA_CONTRATO']);
    component.previa.erros = [];
    expect(component.motivoAoLadoDoBotao).toContain('Falta liberação');
  });

  it('codigo vira nonce, vai na previa e libera o confirmar', () => {
    troca.previa.and.returnValue(of(previaOk({ liberacoesNecessarias: ['FRETE_TROCA'], liberacoesFaltantes: ['FRETE_TROCA'], podeConfirmar: false })));
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.motivoBloqueio).toContain('Frete digitado');

    component.codigos.FRETE_TROCA = ' ab12cd ';
    component.validarCodigo('FRETE_TROCA');
    expect(troca.trocarCodigo).toHaveBeenCalledWith(658, 'FRETE_TROCA', 'AB12CD');
    expect(component.montarPedido().liberacoes).toEqual(['n-FRETE_TROCA']);

    troca.previa.and.returnValue(of(previaOk({ liberacoesNecessarias: ['FRETE_TROCA'] })));
    component.carregarPrevia().subscribe();
    expect(component.liberado('FRETE_TROCA')).toBeTrue();
    expect(component.podeConfirmar).toBeTrue();
  });

  it('codigo de frete preenche o frete digitado com o valor aprovado', () => {
    troca.trocarCodigo.and.returnValue(of({ nonce: 'n-f', regra: 'FRETE_TROCA', contrato: 658, expiraEm: '', frete: 30 }));
    retirar();
    component.codigos['FRETE_TROCA'] = '123456';
    component.validarCodigo('FRETE_TROCA');
    expect(component.freteManualAtivo).toBeTrue();
    expect(component.freteManualPorUnidade).toEqual(30);
  });

  it('codigo vazio nao chama o back', () => {
    component.validarCodigo('INADIMPLENCIA_CONTRATO');
    expect(troca.trocarCodigo).not.toHaveBeenCalled();
    expect(alertas.length).toEqual(1);
  });

  it('solicitar codigo manda so quantidades e valores', () => {
    retirar();
    component.itensNovos = [Object.assign(new Item(), { ItemCode: 'B', PriceList: '3', UnitPrice: 53, quantidade: 17 })];
    component.carregarPrevia().subscribe();
    component.solicitarCodigo('INADIMPLENCIA_CONTRATO');
    const detalhe: string = troca.solicitarLiberacao.calls.mostRecent().args[2];
    expect(detalhe).toContain('troca de 1 por 17');
    expect(detalhe).not.toContain('Cliente');
  });

  it('confirmar grava pela previa e limpa os nonces usados', () => {
    retirar();
    component.liberacoes.set('FRETE_TROCA', { nonce: 'n1', regra: 'FRETE_TROCA', contrato: 658, expiraEm: '' });
    component.carregarPrevia().subscribe();
    component.salvarPedido();
    expect(troca.trocar).toHaveBeenCalled();
    expect(troca.trocar.calls.mostRecent().args[0].liberacoes).toEqual(['n1']);
    expect(component.liberacoes.size).toEqual(0);
  });

  it('nao confirma sem previa', () => {
    retirar();
    component.salvarPedido();
    expect(troca.trocar).not.toHaveBeenCalled();
  });

  function incluir() {
    component.itensNovos = [Object.assign(new Item(), { ItemCode: 'B', PriceList: '3', UnitPrice: 53, quantidade: 10 })];
  }

  it('sem item dos dois lados nao ha resultado nem confirmar', () => {
    expect(component.modo).toBeNull();
    expect(component.temAlteracao).toBeFalse();
    expect(component.podeConfirmar).toBeFalse();
    expect(component.motivoBloqueio).toContain('produtos a remover e/ou');
    component.carregarPrevia().subscribe();
    expect(troca.previa).not.toHaveBeenCalled();
  });

  it('so remover pode ser confirmado e mostra o credito do cliente', () => {
    troca.previa.and.returnValue(of(previaOk({ quantidadeAdicionada: 0, quantidadeRemovida: 10, diferencaProdutos: -529.1,
      diferencaFrete: -60, freteAdicionado: null, diferencaTotal: -589.1 })));
    retirar(10);
    component.carregarPrevia().subscribe();
    expect(component.modo).toEqual('REMOCAO');
    expect(component.podeConfirmar).toBeTrue();
    expect(component.textos.confirmar).toEqual('Confirmar remoção dos produtos');
    expect(component.textos.resultado).toEqual('Resultado da remoção');
    expect(component.resultadoFinanceiro).toEqual({ rotulo: 'Crédito do cliente (reduz o contrato)', valor: 589.1, classe: 'text-danger' });
    expect(component.montarPedido().itemRecebido).toEqual([]);
  });

  it('so incluir pode ser confirmado e mostra o complemento', () => {
    incluir();
    component.carregarPrevia().subscribe();
    expect(component.modo).toEqual('INCLUSAO');
    expect(component.podeConfirmar).toBeTrue();
    expect(component.textos.confirmar).toEqual('Confirmar inclusão dos produtos');
    expect(component.resultadoFinanceiro).toEqual({ rotulo: 'Complemento a cobrar do cliente', valor: 1191.15, classe: 'text-success' });
    expect(component.montarPedido().itemSaida).toEqual([]);
  });

  it('os dois lados e troca, e diferenca zero nao e credito nem complemento', () => {
    troca.previa.and.returnValue(of(previaOk({ diferencaTotal: 0 })));
    retirar();
    incluir();
    component.carregarPrevia().subscribe();
    expect(component.modo).toEqual('TROCA');
    expect(component.textos.confirmar).toEqual('Confirmar troca dos produtos');
    expect(component.resultadoFinanceiro).toEqual({ rotulo: 'Sem diferença de valor', valor: 0, classe: '' });
  });

  it('so remover recusado pelo back desliga o confirmar com o motivo', () => {
    troca.previa.and.returnValue(of(previaOk({ diferencaTotal: -589.1, podeConfirmar: false,
      erros: ['Valor insuficiente nos adiantamentos em aberto e sem pagamento para abater R$ 589.10'] })));
    retirar(10);
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeFalse();
    expect(component.motivoBloqueio).toContain('Valor insuficiente');
    expect(component.resultadoFinanceiro?.rotulo).toContain('Crédito');
  });

  it('desfazer a unica remocao limpa a previa', () => {
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.previa).not.toBeNull();
    component.removerItem(0);
    expect(component.modo).toBeNull();
    expect(component.previa).toBeNull();
    expect(component.podeConfirmar).toBeFalse();
  });

  it('resposta de uma previa pedida antes da ultima mudanca e descartada', () => {
    const resposta = new Subject<any>();
    troca.previa.and.returnValue(resposta);
    retirar();
    component.carregarPrevia().subscribe();
    incluir();
    component.agendarPrevia();
    resposta.next(previaOk());
    expect(component.previa).toBeNull();
    expect(component.previaDesatualizada).toBeTrue();
    expect(component.podeConfirmar).toBeFalse();
  });

  it('quantidade zero ou negativa nao entra na remocao', () => {
    component.selectedItem = linha(0, 400, 10);
    component.quantity = 0;
    component.validateEhAdiciona();
    component.quantity = -3;
    component.validateEhAdiciona();
    expect(component.itensRetirados.length).toEqual(0);
    expect(alertas.every(a => a.includes('maior que zero'))).toBeTrue();
  });

  it('mensagem de sucesso segue o modo', () => {
    retirar();
    component.carregarPrevia().subscribe();
    component.salvarPedido();
    expect(alertas[0]).toContain('Produtos removidos do contrato.');
  });

  it('sucesso com avisos do back pede atencao; sem avisos, ou na resposta antiga, so a mensagem de sempre', () => {
    const gravar = (resposta: any) => {
      troca.trocar.and.returnValue(of(resposta)); retirar(); component.carregarPrevia().subscribe(); component.salvarPedido();
    };
    const padrao = 'Produtos removidos do contrato. Os adiantamentos foram ajustados conforme a prévia.';
    gravar({ respostas: [{}], avisos: ['O adiantamento 77 foi criado sem boleto.', 'O adiantamento 78 foi criado sem boleto.'] });
    expect(avisos).toHaveBeenCalledOnceWith(`${padrao}\n• O adiantamento 77 foi criado sem boleto.\n• O adiantamento 78 foi criado sem boleto.`); expect(alertas).toEqual([]);
    const semAvisos = [{ respostas: [{}], avisos: [] }, [{}], [], null];
    semAvisos.forEach(gravar); expect(alertas).toEqual(semAvisos.map(() => padrao)); expect(avisos).toHaveBeenCalledTimes(1);
  });

  it('mostra a regiao e a localidade usadas na tabela de frete', () => {
    troca.previa.and.returnValue(of(previaOk({ localFrete: { regiao: 'R1', regiaoNome: 'Norte', localidade: 36, localidadeNome: 'Porto Velho', usadoNaTabela: true } })));
    incluir();
    component.carregarPrevia().subscribe();
    expect(component.descricaoLocalFrete).toEqual('Região R1 - Norte, localidade 36 - Porto Velho (usadas na tabela de frete da quantidade adicionada).');
  });

  it('na remocao a localidade e a regiao sao so referencia, e cadastro faltando nao quebra', () => {
    troca.previa.and.returnValue(of(previaOk({ localFrete: { regiao: null, regiaoNome: null, localidade: 36, localidadeNome: null, usadoNaTabela: false } })));
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.descricaoLocalFrete).toEqual('Localidade do contrato 36, região vigente não identificada (referência: este frete não consulta a tabela).');
  });

  it('sem local do frete (retirada ou back antigo) nao mostra nada', () => {
    retirar();
    component.carregarPrevia().subscribe();
    expect(component.descricaoLocalFrete).toBeNull();
  });

  it('confirmar manda a impressao digital da previa', () => {
    troca.previa.and.returnValue(of(previaOk({ assinatura: 'abc123' })));
    retirar();
    component.carregarPrevia().subscribe();
    component.salvarPedido();
    expect(troca.trocar.calls.mostRecent().args[0].previaEsperada).toEqual({ diferencaTotal: 1191.15, freteNovo: 3223.15, assinatura: 'abc123' });
  });

  it('previa divergente na gravacao vira a previa da tela e pede nova confirmacao', () => {
    troca.previa.and.returnValue(of(previaOk({ assinatura: 'a1' })));
    retirar();
    component.liberacoes.set('FRETE_TROCA', { nonce: 'n1', regra: 'FRETE_TROCA', contrato: 658, expiraEm: '' });
    component.carregarPrevia().subscribe();
    const nova = previaOk({ diferencaTotal: 1300, freteNovo: 3300, assinatura: 'a2' });
    troca.trocar.and.returnValue(throwError(() => ({ status: 409, error: { codigo: 'PREVIA_DIVERGENTE', mensagem: 'mudou', previa: nova } })));

    component.salvarPedido();

    expect(component.previa).toBe(nova);
    expect(component.previaMudouNaConfirmacao).toBeTrue();
    expect(component.loadingSalvar).toBeFalse();
    expect(component.podeConfirmar).toBeTrue();
    expect(component.liberacoes.size).toEqual(1, 'o back nao consumiu: o nonce continua valendo');

    troca.trocar.and.returnValue(of([]));
    component.salvarPedido();
    expect(troca.trocar.calls.mostRecent().args[0].previaEsperada).toEqual({ diferencaTotal: 1300, freteNovo: 3300, assinatura: 'a2' });
  });

  it('previa divergente sem previa no corpo pede outra ao back', () => {
    retirar();
    component.carregarPrevia().subscribe();
    troca.trocar.and.returnValue(throwError(() => ({ status: 409, error: { codigo: 'PREVIA_DIVERGENTE', mensagem: 'mudou' } })));
    component.salvarPedido();
    expect(component.previaDesatualizada).toBeTrue();
    expect(component.podeConfirmar).toBeFalse();
    expect(component.previaMudouNaConfirmacao).toBeTrue();
  });

  it('qualquer mudanca depois da previa divergente apaga o aviso', () => {
    retirar();
    component.carregarPrevia().subscribe();
    troca.trocar.and.returnValue(throwError(() => ({ status: 409, error: { codigo: 'PREVIA_DIVERGENTE', previa: previaOk() } })));
    component.salvarPedido();
    component.agendarPrevia();
    expect(component.previaMudouNaConfirmacao).toBeFalse();
  });

  function abaixoDoMinimo(extra: any = {}) {
    return previaOk(Object.assign({
      quantidadeNova: 30, avisos: ['Depois da troca o contrato fica abaixo do minimo de entrega da regiao (50 unidades). Mantido o frete por unidade do contrato.', 'Outro aviso'],
      freteAdicionado: { quantidade: 10, porUnidade: 6, total: 60, base: 'CONTRATO_ABAIXO_MINIMO',
        tabela: { regiao: 'R1', localidade: 36, distanciaKm: 300, faixaQuantidade: null, valorKm: null, custoTransporte: 1, quantidadeReferencia: 30, minimoEntrega: 50, porUnidade: null } },
    }, extra));
  }

  function comConfirmacao(resposta: boolean) {
    const confirm = jasmine.createSpy('confirm').and.returnValue(Promise.resolve({ isConfirmed: resposta }));
    (component as any).alertService.confirm = confirm;
    return confirm;
  }

  it('abaixo do minimo mostra o aviso em destaque e tira o repetido da lista geral', () => {
    troca.previa.and.returnValue(of(abaixoDoMinimo()));
    incluir();
    component.carregarPrevia().subscribe();
    expect(component.avisoAbaixoMinimo).toContain('fica com 30 un, abaixo do mínimo de 50 un da região');
    expect(component.avisoAbaixoMinimo).toContain('frete por unidade do contrato (R$');
    expect(component.avisosGerais).toEqual(['Outro aviso']);
    component.previa.avisos = ['Depois da troca o contrato fica abaixo do mínimo de entrega da região.', 'Outro aviso'];
    expect(component.avisosGerais).toEqual(['Outro aviso']);
    expect(component.podeConfirmar).toBeTrue();
  });

  it('acima do minimo nao tem aviso e confirma sem dialogo', () => {
    const confirm = comConfirmacao(true);
    incluir();
    component.carregarPrevia().subscribe();
    expect(component.avisoAbaixoMinimo).toBeNull();
    component.salvarPedido();
    expect(confirm).not.toHaveBeenCalled();
    expect(troca.trocar).toHaveBeenCalled();
  });

  it('abaixo do minimo o dialogo repete o aviso e so grava se confirmado', async () => {
    troca.previa.and.returnValue(of(abaixoDoMinimo()));
    const confirm = comConfirmacao(false);
    incluir();
    component.carregarPrevia().subscribe();

    component.salvarPedido();
    await confirm.calls.mostRecent().returnValue;
    expect(confirm.calls.mostRecent().args[0]).toContain(component.avisoAbaixoMinimo!);
    expect(troca.trocar).not.toHaveBeenCalled();

    comConfirmacao(true);
    component.salvarPedido();
    await Promise.resolve(); await Promise.resolve();
    expect(troca.trocar).toHaveBeenCalled();
  });

  it('previa mudou enquanto o dialogo estava aberto: nao grava e pede nova confirmacao', async () => {
    troca.previa.and.returnValue(of(abaixoDoMinimo()));
    const confirm = comConfirmacao(true);
    incluir();
    component.carregarPrevia().subscribe();
    component.salvarPedido();
    component.agendarPrevia();
    await confirm.calls.mostRecent().returnValue;
    await Promise.resolve();
    expect(troca.trocar).not.toHaveBeenCalled();
    expect(component.previaMudouNaConfirmacao).toBeTrue();
    expect(alertas.some(a => a.includes('mudou enquanto a confirmação estava aberta'))).toBeTrue();
  });

  it('mudanca e previa nova ja calculada com o dialogo aberto: o aceite nao grava a previa nova', async () => {
    troca.previa.and.returnValue(of(abaixoDoMinimo({ assinatura: 'velha', diferencaTotal: 100 })));
    let aceitar!: (r: any) => void;
    const confirm = jasmine.createSpy('confirm').and.returnValue(new Promise(r => aceitar = r));
    (component as any).alertService.confirm = confirm;
    incluir();
    component.carregarPrevia().subscribe();
    component.salvarPedido();

    // com o dialogo aberto: o vendedor muda o pedido e a previa nova chega e fica valida
    troca.previa.and.returnValue(of(abaixoDoMinimo({ assinatura: 'nova', diferencaTotal: 900 })));
    component.agendarPrevia();
    component.carregarPrevia().subscribe();
    expect(component.podeConfirmar).toBeTrue();
    expect(component.previa?.assinatura).toEqual('nova');

    aceitar({ isConfirmed: true });
    await confirm.calls.mostRecent().returnValue;
    await Promise.resolve();

    expect(troca.trocar).not.toHaveBeenCalled();
    expect(component.previaMudouNaConfirmacao).toBeTrue();

    // nova confirmacao, agora da previa nova
    comConfirmacao(true);
    component.salvarPedido();
    await Promise.resolve(); await Promise.resolve();
    expect(troca.trocar.calls.mostRecent().args[0].previaEsperada.assinatura).toEqual('nova');
  });

  it('aceite da mesma previa grava com a impressao digital dela', async () => {
    troca.previa.and.returnValue(of(abaixoDoMinimo({ assinatura: 'mostrada' })));
    const confirm = comConfirmacao(true);
    incluir();
    component.carregarPrevia().subscribe();
    component.salvarPedido();
    await confirm.calls.mostRecent().returnValue;
    await Promise.resolve();
    expect(troca.trocar.calls.mostRecent().args[0].previaEsperada.assinatura).toEqual('mostrada');
  });

  it('treats no answer from the server as an unknown troca result', () => {
    expect(TrocaComponent.resultadoDesconhecido({ status: 0 })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 504 })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido(undefined)).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 409 })).toBeFalse();
    expect(TrocaComponent.resultadoDesconhecido({ status: 500 })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 502 })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 503 })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 503, error: { message: 'Service Unavailable' } })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 503, error: { mensagem: 'Nada gravado' } })).toBeFalse();
    expect(TrocaComponent.resultadoDesconhecido({ status: 409, error: { codigo: 'RESULTADO_INCERTO' } })).toBeTrue();
    expect(TrocaComponent.resultadoDesconhecido({ status: 500, error: { codigo: 'NADA_GRAVADO' } })).toBeFalse();
  });

  it('keeps the form and refreshes the preview when SAP refuses the batch', () => {
    retirar();
    component.carregarPrevia().subscribe();
    const fechou = spyOn(component.closeModal, 'emit');
    troca.trocar.and.returnValue(throwError(() => ({ status: 409, error: { codigo: 'NADA_GRAVADO', mensagem: 'O SAP recusou: período fechado.' } })));
    component.salvarPedido();
    expect(fechou).not.toHaveBeenCalled();
    expect(component.itensRetirados.length).toBe(1);
    expect(component.previaDesatualizada).toBeTrue();
    expect(component.previaMudouNaConfirmacao).toBeFalse();
    expect(component.loadingSalvar).toBeFalse();
    expect(avisos).toHaveBeenCalledOnceWith('O SAP recusou: período fechado.', 'Troca não gravada');
  });

  it('shows the refusal whichever key it comes in, or a text of its own', () => {
    retirar();
    for (const [erro, texto] of [[{ status: 400, error: { message: 'Item inválido.' } }, 'Item inválido.'],
      [{ status: 503, error: { mensagem: 'Liberação indisponível.' } }, 'Liberação indisponível.'],
      [{ status: 403, error: {} }, 'Você não tem permissão'],
      [{ status: 409, error: null }, 'nada foi gravado']] as [any, string][]) {
      component.carregarPrevia().subscribe();
      troca.trocar.and.returnValue(throwError(() => erro));
      component.salvarPedido();
      expect(avisos.calls.mostRecent().args[0]).toContain(texto);
    }
    avisos.calls.reset(); component.carregarPrevia().subscribe();
    troca.trocar.and.returnValue(throwError(() => ({ status: 401, error: { mensagem: 'x' } })));
    component.salvarPedido();
    expect(avisos).not.toHaveBeenCalled(); expect(component.loadingSalvar).toBeFalse();
  });

  for (const erro of [{ status: 504, error: { codigo: 'RESULTADO_INCERTO', mensagem: 'x' } }, { status: 409, error: { codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'java.net.X' } },
    { status: 500, error: { mensagem: 'java.net.X' } }, { status: 0 }]) {
    it(`unknown result ${JSON.stringify(erro)}: one warning to check, then closes and reloads the contract`, async () => {
      retirar(); component.carregarPrevia().subscribe();
      const recarregou = spyOn(component.eventoTrocou, 'emit');
      troca.trocar.and.returnValue(throwError(() => erro));
      component.salvarPedido(); await Promise.resolve(); await Promise.resolve();
      expect(avisos).toHaveBeenCalledTimes(1); expect(avisos.calls.mostRecent().args[0]).toContain('confira os itens');
      expect(avisos.calls.mostRecent().args[0]).not.toContain('java'); expect(recarregou).toHaveBeenCalledTimes(1);
    });
  }

  for (const [nome, resposta] of [['success', () => of([])], ['unknown result', () => throwError(() => ({ status: 504 }))]] as [string, () => any][]) {
    it(`${nome}: nothing is left to submit again when the form is reopened`, () => {
      retirar(); component.changeItensNovos([]); component.freteManualAtivo = true; component.freteManualPorUnidade = 5;
      component.codigos = { FRETE_TROCA: 'X' }; component.carregarPrevia().subscribe();
      troca.trocar.and.returnValue(resposta());
      component.salvarPedido();
      expect(component.temRascunho).toBeFalse(); expect(component.modo).toBeNull(); expect(component.previa).toBeNull();
      expect([component.freteManualAtivo, component.freteManualPorUnidade, component.codigos, component.liberacoes.size]).toEqual([false, null, {}, 0]);
      component.salvarPedido(); expect(troca.trocar).toHaveBeenCalledTimes(1);
    });
  }

  it('the list of new products is emptied too: it keeps its own copy', () => {
    TestBed.configureTestingModule({ declarations: [TrocaComponent, ItensComponent, SelectComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: AlertService, useValue: { info: () => Promise.resolve(), atencao: () => Promise.resolve() } }, { provide: VendaFuturaService, useValue: {} },
        { provide: CondicaoPagamentoService, useValue: { getByTabelaParaContrato: () => of([{ GroupNum: '15', PymntGroup: '30 dias', ListNum: '3', U_desconto: 0, U_juros: 0 }]) } },
        { provide: TrocaContratoService, useValue: troca }, { provide: ComissaoService, useValue: { getByIdTabela: () => of({ Code: '1', U_desconto: 12 }) } }] })
      .overrideComponent(ItensComponent, { set: { template: '' } });
    const f = TestBed.createComponent(TrocaComponent); const c = f.componentInstance;
    c.vendaFutura = Object.assign(new VendaFutura(), { DocEntry: 658, U_condicaoPagamento: 15, AR_CF_LINHACollection: [] }); f.detectChanges();
    const lista: ItensComponent = f.debugElement.query(By.directive(ItensComponent)).componentInstance;
    lista.addItem(Object.assign(new Item(), { ItemCode: 'B', ItemDescription: 'B', PriceList: '3', UnitPrice: 53 })); f.detectChanges();
    expect(c.itensNovos.length).toBe(1); expect(lista.itens.length).toBe(1);
    c.carregarPrevia().subscribe(); c.salvarPedido(); f.detectChanges();
    expect(troca.trocar).toHaveBeenCalledTimes(1); expect(c.itensNovos).toEqual([]); expect(lista.itens).toEqual([]);
  });

  it('the exchange request does not raise the global alert over the one of the screen', () => {
    const http = { post: jasmine.createSpy('post').and.returnValue(of([])) };
    new TrocaContratoService({ getHost: () => '' } as any, http as any).trocar({} as any);
    expect(http.post.calls.mostRecent().args[2].context.get(SCREEN_SHOWS_ERRORS)).toBeTrue();
    expect(http.post.calls.mostRecent().args[2].context.get(SILENT_ERRORS)).toBeFalse();
  });
});

describe('TrocaComponent - retirada pendente no contrato', () => {
  it('avisa ao abrir, por qualquer item, que a troca será recusada; sem pendência conhecida, não', () => {
    TestBed.configureTestingModule({ declarations: [TrocaComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [AlertService, VendaFuturaService, CondicaoPagamentoService, TrocaContratoService].map(provide => ({ provide, useValue: {} })) });
    const aviso = (reservado: number, aguardandoAutorizacao: number | null) => {
      const item = (nome: string, extra = {}) => ({ item: nome, contratado: 10, entregue: 0, reservado: 0, aEntregar: 10, aguardandoAutorizacao: 0, ...extra });
      const f = TestBed.createComponent(TrocaComponent);
      f.componentInstance.vendaFutura = new VendaFutura();
      f.componentInstance.vendaFutura.definirSaldo([item('A'), item('B', { reservado, aguardandoAutorizacao })]);
      f.detectChanges();
      return f.nativeElement.querySelector('.retirada-pendente')?.textContent;
    };
    expect(aviso(3, 0)).toContain('A troca será recusada'); expect(aviso(0, 2)).toContain('A troca será recusada');
    expect(aviso(0, 0)).toBeUndefined(); expect(aviso(0, null)).toBeUndefined();
  });
  it('enquanto lê o saldo avisa; se falhar, mostra o erro e deixa tentar de novo', () => {
    TestBed.configureTestingModule({ declarations: [TrocaComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [AlertService, VendaFuturaService, CondicaoPagamentoService, TrocaContratoService].map(provide => ({ provide, useValue: {} })) });
    const abrir = (carregando: boolean, erro: boolean) => {
      const f = TestBed.createComponent(TrocaComponent);
      f.componentRef.setInput('carregandoSaldo', carregando); f.componentRef.setInput('erroSaldo', erro); f.detectChanges();
      return { c: f.componentInstance, tela: f.nativeElement as HTMLElement };
    };
    expect(abrir(true, false).tela.textContent).toContain('Conferindo o saldo');
    const { c, tela } = abrir(false, true); const recarregar = spyOn(c.recarregarSaldo, 'emit');
    expect(tela.textContent).not.toContain('Conferindo o saldo');
    tela.querySelector<HTMLButtonElement>('.erro-saldo button').click(); expect(recarregar).toHaveBeenCalledTimes(1);
    expect(abrir(false, false).tela.querySelector('.erro-saldo')).toBeNull();
  });
});

describe('TrocaComponent - item em mais de uma linha', () => {
  it('escolher uma linha mantém as outras, até o que sobra do item e o contratado em cada uma', () => {
    const c = new TrocaComponent({ info: jasmine.createSpy('info') } as any, {} as any, {} as any, {} as any);
    c.vendaFutura = new VendaFutura();
    const [l1, l2, l3] = [linha(0, 10, 0, 65), linha(1, 4, 0, 66), linha(2, 6, 0, 67)];
    c.vendaFutura.definirItens([l1, l2, l3]);
    c.vendaFutura.definirSaldo([{ item: 'A', contratado: 20, entregue: 8, reservado: 5, aEntregar: 12, aguardandoAutorizacao: 0 }]);
    const maximos = () => c.filteredItems.map(o => [(o.value as unknown as LinhaItem).LineId, Number(o.description.split(': ').pop())]);
    const escolher = (l: LinhaItem, q: number) => { c.selectedItem = l; c.quantity = q; c.validateEhAdiciona(); };
    expect(maximos()).toEqual([[0, 10], [1, 4], [2, 6]]);
    escolher(l1, 9); expect(maximos()).toEqual([[1, 3], [2, 3]]);
    escolher(l2, 4); expect(c.itensRetirados.length).toBe(1);
    escolher(l2, 2); expect(maximos()).toEqual([[2, 1]]);
    escolher(l3, 1); expect(maximos()).toEqual([]);
    expect(c.itensRetirados.map(i => [i.itemCode, i.LineId, i.quantidade])).toEqual([['A', 0, 9], ['A', 1, 2], ['A', 2, 1]]);
    expect(c.totalItensRetirada()).toBe(9 * 65 + 2 * 66 + 67);
    c.removerItem(0); expect(maximos()).toEqual([[0, 9]]);
  });
  it('a recusa diz se quem limita é a linha ou o item', () => {
    const info = jasmine.createSpy('info');
    const c = new TrocaComponent({ info } as any, {} as any, {} as any, {} as any);
    c.vendaFutura = new VendaFutura();
    const [l1, l2] = [linha(0, 15, 0), linha(1, 10, 0)];
    c.vendaFutura.definirItens([l1, l2]);
    c.vendaFutura.definirSaldo([{ item: 'A', contratado: 25, entregue: 8, reservado: 0, aEntregar: 17, aguardandoAutorizacao: 0 }]);
    const recusa = (l: LinhaItem, q: number) => { info.calls.reset(); c.selectedItem = l; c.quantity = q; c.validateEhAdiciona(); return info.calls.mostRecent()?.args[0]; };
    expect(recusa(l1, 16)).toBe('A quantidade supera o máximo desta linha (15).');
    expect(recusa(l1, 15)).toBeUndefined();
    expect(recusa(l2, 3)).toContain('supera o saldo disponível do item'); // sobram 2 do item
  });
});

describe('TrocaComponent - valores do resultado', () => {
  it('em tela estreita o sinal negativo não se separa do valor', () => {
    registerLocaleData(localePt);
    TestBed.configureTestingModule({ declarations: [TrocaComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: LOCALE_ID, useValue: 'pt' }, { provide: DEFAULT_CURRENCY_CODE, useValue: 'BRL' },
        ...[AlertService, VendaFuturaService, CondicaoPagamentoService, TrocaContratoService].map(provide => ({ provide, useValue: {} }))] });
    const f = TestBed.createComponent(TrocaComponent);
    spyOnProperty(f.componentInstance, 'temAlteracao').and.returnValue(true);
    f.componentInstance.previa = previaOk({ diferencaProdutos: -60.5, diferencaFrete: -8.01, diferencaTotal: -68.51 });
    f.detectChanges();
    const tabela: HTMLElement = f.nativeElement.querySelector('.table-responsive');
    tabela.style.width = '100px';
    const valores = Array.from(tabela.querySelectorAll('td:last-child'));
    expect(valores.map(v => v.textContent.trim().replace(/\s/g, ' '))).toEqual(['-R$ 60,50', '-R$ 8,01', '-R$ 68,51']);
    for (const valor of valores) {
      const texto = document.createRange();
      texto.selectNodeContents(valor);
      const linhas = new Set(Array.from(texto.getClientRects()).filter(r => r.width > 0).map(r => Math.round(r.top)));
      expect(linhas.size).withContext(valor.textContent.trim()).toBe(1);
    }
  });
});
