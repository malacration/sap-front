import { HttpContext } from '@angular/common/http';
import { chaveGuardada } from '../../../../core/guardados-por-usuario';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { BsModalService } from 'ngx-bootstrap/modal';
import { of, Subject, throwError } from 'rxjs';
import { SILENT_ERRORS } from '../../../../interceptors/error.interceptor';
import { BatchStockService } from '../../../../modulos/sap-shared/_services/BatchStockService';
import { SelecaoLoteComponent } from '../../../../modulos/sap-shared/componentes/selecao-lote/selecao-lote.component';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { TableComponent } from '../../../../shared/components/table/table.component';
import { SafeHtmlDirective } from '../../../../shared/directives/safe-html/safe-html.directive';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { DevolucaoEntregaService } from '../../../service/devolucao-entrega.service';
import { DevolucaoEntregaComponent } from './devolucao-entrega.component';
import { mensagemErroVendaFutura } from '../mensagem-erro';
import { DocumentLines } from '../../../model/markting/future-delivery-sales';

describe('DevolucaoEntregaComponent', () => {
  const itens = { contrato: 658, nota: 270040, notaNum: '88001', versao: 'v1', bloqueios: [], linhas: [
    { linha: 0, item: 'RACAO', descricao: 'Racao', unidade: 'SC', entregue: 100, devolvido: 40, disponivel: 60, precoUnitario: 50, gerenciadoPorLote: false, lotes: [] },
  ] };
  const previa = { contrato: 658, nota: 270040, notaNum: '88001', cliente: 'C1', clienteNome: 'Cliente', filial: '2',
    selecao: { valorMercadoria: 1250, valorFrete: 0, valorDevolucao: 1250, estimado: true },
    apropriacao: { situacao: 'APROPRIADA', documento: { docEntry: 275000, docNum: '9001', data: '2026-11-10', valor: 5200 },
      adiantamentos: [{ docEntry: 10807, docNum: '501', valorSacado: 5200 }], extras: [],
      valorLiberado: 1250, valorReapropriado: 3950, valorDisponivelOutrasNotas: 1250, dataLancamentoCancelamento: '2026-12-18' },
    bloqueios: [], avisos: [], assinatura: 'hash' };
  const storageKey = chaveGuardada(null, 'devolucao-entrega:658:270040');
  let enviado: any;
  function criar(overrides: any = {}) {
    const service = {
      pendente: () => of(null), itens: () => of(itens), previaSelecao: () => of(previa),
      devolverV2: (_c: number, _n: number, p: any) => { enviado = p; return of({ id: 'op', situacao: 'CONCLUIDO', documentos: [] }); },
      ...overrides,
    };
    const alert = { confirm: () => Promise.resolve({ isConfirmed: true }), error: () => Promise.resolve() };
    const c = new DevolucaoEntregaComponent(service as any, alert as any, { hasRole: () => true } as any, { markForCheck: () => {} } as any);
    c.modal = { openModal: () => {}, closeModal: () => {} } as any;
    return c;
  }
  beforeEach(() => { localStorage.removeItem(storageKey); enviado = null; });
  afterEach(() => { localStorage.removeItem(storageKey); DocumentLines.podeEmitirDevolucao = false; });

  it('enables the delivery action for authorized users', () => {
    const c = criar(); c.ngOnInit();
    const linha = Object.assign(new DocumentLines(), { DocObjectCode: 'oInvoices', DocumentStatus: 'bost_Close', U_vf_estornada: 0 });
    expect(linha.getActions().map(a => a.retorno.type)).toEqual(['emitirDevolucao']);
  });

  it('a slow preview does not lock the dialog: changing, closing or leaving cancels it, and confirming waits for the new one', () => {
    const respostas: Subject<any>[] = []; const c = criar({ previaSelecao: () => { const r = new Subject<any>(); respostas.push(r); return r; } });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia();
    expect([c.calculando, c.executando, c.podeConsultar]).toEqual([true, false, false]);
    c.alterar(); expect(respostas[0].observed).toBeFalse(); expect(c.calculando).toBeFalse();
    c.consultarPrevia(); respostas[1].next(previa); expect(c.podeConfirmar).toBeTrue();
    c.consultarPrevia(); expect(c.podeConfirmar).toBeFalse(); c.cancelarLeituras(); expect(respostas[2].observed).toBeFalse();
    c.consultarPrevia(); c.ngOnDestroy(); expect(respostas[3].observed).toBeFalse();
  });

  it('a preview that SAP does not answer in time offers another try, without an error alert', () => {
    const c = criar({ previaSelecao: jasmine.createSpy().and.returnValues(throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO', mensagem: 'x' } })), of(previa)) });
    const erro = spyOn((c as any).alertService, 'error'); c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia();
    expect([c.previaDemorou, c.calculando]).toEqual([true, false]); expect(erro).not.toHaveBeenCalled();
    c.consultarPrevia(); expect(c.previaDemorou).toBeFalse(); expect(c.podeConfirmar).toBeTrue();
  });

  it('opening another note while the first one still loads reads the new note only', () => {
    const notas: Record<number, Subject<any>> = { 1: new Subject(), 2: new Subject() }; const c = criar({ itens: (_: number, nota: number) => notas[nota] });
    c.abrir(658, 1); c.abrir(658, 2); expect(notas[1].observed).toBeFalse(); expect(c.nota).toBe(2); expect(c.carregando).toBeTrue();
    notas[2].next(itens); expect(c.itens).toBe(itens as any); expect(c.carregando).toBeFalse();
  });

  it('requires server preview and invalidates it after a selection change', () => {
    const c = criar(); c.abrir(658, 270040); c.quantidades[0] = 25;
    expect(c.podeConfirmar).toBeFalse();
    c.consultarPrevia(); expect(c.podeConfirmar).toBeTrue();
    c.alterar(); expect(c.podeConfirmar).toBeFalse();
  });

  it('an old kept confirmation does not expire: with nothing to finish in SAP it can be resumed or discarded', async () => {
    const em = Date.now() - 40 * 24 * 3600 * 1000; const salva = JSON.stringify({ chave: 'velha', linhas: [], em, incerto: true });
    localStorage.setItem(storageKey, salva);
    const c = criar(); expect(c.temPendente(658, 270040)).toBeTrue();
    c.abrir(658, 270040); expect(c.pendente).toEqual({ chave: 'velha', linhas: [] }); expect(c.pendenteEm).toBe(em); expect(c.podeDescartar).toBeTrue();
    c.enviarPendente(); expect(enviado.chave).toBe('velha'); expect(localStorage.getItem(storageKey)).toBeNull();

    localStorage.setItem(storageKey, salva); enviado = null;
    const d = criar(); d.abrir(658, 270040); d.descartarConfirmacao(); await Promise.resolve();
    expect(d.pendente).toBeNull(); expect(enviado).toBeNull(); expect(localStorage.getItem(storageKey)).toBeNull();
    // o que a limpeza antiga deixou, so a data: nao ha o que retomar
    localStorage.setItem(storageKey, JSON.stringify({ em, incerto: true }));
    d.abrir(658, 270040); expect(d.pendente).toBeNull(); expect(localStorage.getItem(storageKey)).toBeNull();
  });

  describe('devolução gravada que parou no meio', () => {
    const parada = { docEntry: 351225, docNum: '4410' }; const concluida = { id: 'op', situacao: 'CONCLUIDO', documentos: [] };
    it('toma o lugar do formulário; ao terminar, a chave guardada sai', () => {
      localStorage.setItem(storageKey, JSON.stringify({ chave: 'k', linhas: [], em: 1 }));
      const itensLidos = jasmine.createSpy('itens'); const concluir = jasmine.createSpy('concluir').and.returnValue(of(concluida));
      const c = criar({ pendente: () => of(parada), itens: itensLidos, concluir }); const fim = jasmine.createSpy('fim'); c.concluida.subscribe(fim);
      c.abrir(658, 270040); expect(c.aConcluir).toEqual(parada); expect(c.itens).toBeNull(); expect(c.carregando).toBeFalse(); expect(itensLidos).not.toHaveBeenCalled();
      c.concluir(); expect(concluir).toHaveBeenCalledOnceWith(658, 270040, jasmine.any(HttpContext)); expect(enviado).toBeNull();
      expect(c.resultado?.situacao).toBe('CONCLUIDO'); expect(fim).toHaveBeenCalledTimes(1); expect(localStorage.getItem(storageKey)).toBeNull();
    });
    it('acompanha a operação até o fim e, se ela falhar, continua oferecendo concluir', () => {
      const c = criar({ pendente: () => of(parada), concluir: () => of({ id: 'op', situacao: 'PENDENTE' }), aguardar: () => of({ id: 'op', situacao: 'ERRO', codigo: 'GRAVADO_PARCIAL', mensagem: 'Período fechado.' }) });
      const erro = spyOn((c as any).alertService, 'error'); c.abrir(658, 270040); c.concluir();
      expect(erro).toHaveBeenCalledOnceWith('Período fechado.'); expect([c.executando, c.resultado, c.aConcluir]).toEqual([false, null, parada] as any);
    });
    it('409 ao concluir relê o SAP: se já terminou, volta o formulário', () => {
      const pendente = jasmine.createSpy('pendente').and.returnValues(of(parada), of(null));
      const c = criar({ pendente, concluir: () => throwError(() => ({ status: 409, error: { message: 'Esta nota não tem devolução do portal pendente; atualize a tela.' } })) });
      const erro = spyOn((c as any).alertService, 'error'); c.abrir(658, 270040); c.concluir();
      expect(erro.calls.mostRecent().args[0] as any).toContain('não tem devolução do portal pendente'); expect(c.aConcluir).toBeNull(); expect(c.itens).toEqual(itens as any);
    });
    it('falha depois de gravar leva a concluir; recusa sem gravar, não', async () => {
      for (const [codigo, leva] of [['GRAVADO_PARCIAL', true], ['NADA_GRAVADO', false]] as const) {
        const pendente = jasmine.createSpy('pendente').and.returnValues(of(null), of(parada));
        const c = criar({ pendente, devolverV2: () => of({ id: 'op', situacao: 'ERRO', codigo, mensagem: 'x', documentos: [] }) });
        c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
        expect(!!c.aConcluir).withContext(codigo).toBe(leva); expect(localStorage.getItem(storageKey)).not.toBeNull(); localStorage.removeItem(storageKey);
      }
    });
    it('a prévia barrada por outra devolução do portal leva a concluir; a feita no SAP fica só com o motivo', () => {
      for (const codigo of ['DEVOLUCAO_PENDENTE', 'RECUPERACAO_PENDENTE']) for (const achada of [parada, null]) {
        const c = criar({ pendente: jasmine.createSpy().and.returnValues(of(null), of(achada)), previaSelecao: () => of({ ...previa, bloqueios: [{ codigo, mensagem: 'x' }] }) });
        c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia();
        expect(c.aConcluir).toEqual(achada); expect(!!c.previa).toBe(!achada); expect(c.podeConfirmar).toBeFalse();
      }
    });
    it('sem conseguir conferir o SAP não mostra o formulário, e tentar novamente confere outra vez', () => {
      const pendente = jasmine.createSpy('pendente').and.returnValues(throwError(() => ({ status: 409, error: { message: 'Esta nota tem mais de uma devolução do portal pendente (Nº 1, Nº 2); procure o financeiro.' } })), of(null));
      const c = criar({ pendente }); c.abrir(658, 270040);
      expect(c.erroPrevia).toContain('mais de uma devolução'); expect(c.erroItens).toBeTrue(); expect(c.itens).toBeNull(); expect(c.podeDescartar).toBeFalse();
      c.conferir(); expect(c.erroPrevia).toBeNull(); expect(c.itens).toEqual(itens as any);
    });
  });

  it('a pending return of another user is not seen nor resumed', () => {
    const token = (jti: string) => localStorage.setItem('token', `x.${btoa(JSON.stringify({ jti }))}.y`);
    try {
      token('1'); const a = criar(); localStorage.setItem(chaveGuardada('1', 'devolucao-entrega:658:270040'), JSON.stringify({ chave: 'k', linhas: [] }));
      token('2'); const b = criar(); expect(a.temPendente(658, 270040)).toBeTrue(); expect(b.temPendente(658, 270040)).toBeFalse();
      b.abrir(658, 270040); expect(b.pendente).toBeNull();
    } finally { localStorage.removeItem('token'); localStorage.removeItem(chaveGuardada('1', 'devolucao-entrega:658:270040')); }
  });

  it('leaving with a question open closes it, and a late confirmation sends or discards nothing', async () => {
    let responder: (r: any) => void;
    const abrirPergunta = (c: DevolucaoEntregaComponent) => {
      const alerta = (c as any).alertService; alerta.fechar = jasmine.createSpy('fechar');
      alerta.confirm = () => new Promise(r => responder = r); return alerta;
    };
    const c = criar(); c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); const alerta = abrirPergunta(c); c.confirmar();
    c.ngOnDestroy(); expect(alerta.fechar).toHaveBeenCalledTimes(1);
    responder!({ isConfirmed: true }); await Promise.resolve();
    expect(enviado).toBeNull(); expect(localStorage.getItem(storageKey)).toBeNull();

    const salvo = JSON.stringify({ chave: 'k', linhas: [] }); localStorage.setItem(storageKey, salvo);
    const d = criar(); d.abrir(658, 270040); d.erroPendente = true; abrirPergunta(d); d.descartarConfirmacao();
    d.ngOnDestroy(); responder!({ isConfirmed: true }); await Promise.resolve();
    expect(localStorage.getItem(storageKey)).toBe(salvo);
  });

  it('sends the confirmed preview and clears the saved operation only on success', async () => {
    const c = criar(); c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar();
    await Promise.resolve();
    expect(enviado.linhas).toEqual([{ linha: 0, item: 'RACAO', quantidade: 25, lotes: [] }]);
    expect(enviado.previaEsperada.assinatura).toBe('hash');
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect(c.resultado?.situacao).toBe('CONCLUIDO');
  });

  it('retains the exact body after an ambiguous failure and reuses it after reopening', async () => {
    const c = criar({ devolverV2: (_c: number, _n: number, p: any) => { enviado = p; return throwError(() => ({ status: 0 })); } });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    const original = enviado;
    const reopened = criar({ devolverV2: (_c: number, _n: number, p: any) => { enviado = p; return of({ id: 'op', situacao: 'CONCLUIDO', documentos: [] }); } });
    expect(Date.now() - JSON.parse(localStorage.getItem(storageKey)).em).toBeLessThan(5000);
    reopened.abrir(658, 270040);
    expect(reopened.podeConsultar).toBeFalse();
    reopened.enviarPendente();
    expect(enviado).toEqual(original);
    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it('clears a confirmed stale preview and reloads availability after a divergence', async () => {
    let loads = 0;
    const c = criar({ itens: () => { loads++; return of(itens); }, devolverV2: () => throwError(() => ({
      status: 409, error: { codigo: 'PREVIA_DIVERGENTE', message: 'A prévia mudou.' },
    })) });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(loads).toBe(2);
    expect(c.previa).toBeNull();
    expect(c.pendente).toBeNull();
    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it('invalidates the preview and selected batch when a batch is edited', () => {
    const c = criar(); c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia();
    c.lotesSelecionados[0] = [{ DistNumber: 'A', Quantity: 25 } as any];
    c.editarLotes(0);
    expect(c.previa).toBeNull();
    expect(c.lotesSelecionados[0]).toBeUndefined();
    expect(c.quantidades[0]).toBe(0);
  });
  it('tells the user the appropriation is cancelled today before confirming', async () => {
    let pergunta = '';
    const c = criar();
    (c as any).alertService = { confirm: (texto: string) => { pergunta = texto; return Promise.resolve({ isConfirmed: false }); }, error: () => Promise.resolve() };
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(pergunta).toContain('apropriação nº 9001 será cancelada com data de 18/12/2026');
  });

  it('restarts with a new confirmation when the operation reports a divergent preview', async () => {
    let loads = 0;
    const c = criar({ itens: () => { loads++; return of(itens); }, devolverV2: () => of({
      id: 'op', situacao: 'ERRO', codigo: 'PREVIA_DIVERGENTE', mensagem: 'A prévia mudou.', documentos: [],
    }) });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(loads).toBe(2);
    expect(c.pendente).toBeNull();
    expect(localStorage.getItem(storageKey)).toBeNull();
  });

  it('keeps the warnings and the documents of a completed return', async () => {
    const c = criar({ devolverV2: () => of({ id: 'op', situacao: 'CONCLUIDO', avisos: ['Saldo aguarda baixa manual'], documentos: [
      { tipo: 'DEVOLUCAO', docEntry: 351225, docNum: 4410 }, { tipo: 'APROPRIACAO_CANCELADA', docEntry: 275000, docNum: 9001 },
    ] }) });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(c.resultado?.avisos).toEqual(['Saldo aguarda baixa manual']);
    expect(c.resultado!.documentos.map(d => c.rotuloDocumento(d.tipo))).toEqual(['Devolução (nota de crédito)', 'Apropriação cancelada']);
    expect(c.data('2026-12-18')).toBe('18/12/2026');
  });

  it('shows one friendly load error with a retry, never the endpoint text', () => {
    let chamadas = 0;
    const c = criar({ itens: () => ++chamadas === 1
      ? throwError(() => ({ status: 404, error: { message: 'No endpoint GET /back/contrato-venda-futura/658/entregas/270040/devolucao/itens.' } }))
      : of(itens) });
    c.contrato = 658; c.nota = 270040;
    c.carregar();
    expect(c.erroPrevia).toBe('Não foi possível carregar os itens da nota.');
    expect(c.erroItens).toBeTrue();
    c.carregar();
    expect(chamadas).toBe(2);
    expect(c.erroPrevia).toBeNull();
    expect(c.erroItens).toBeFalse();
    expect(c.itens).toEqual(itens as any);
  });

  it('keeps business messages and hides technical ones', () => {
    const m = (message: any) => mensagemErroVendaFutura({ error: { message } }, 'padrao');
    expect(m('A nota já foi devolvida pelo portal.')).toBe('A nota já foi devolvida pelo portal.');
    expect(m('java.lang.IllegalStateException: x')).toBe('padrao');
    expect(m('No endpoint GET /back/x')).toBe('padrao');
    expect(m(undefined)).toBe('padrao');
    expect(mensagemErroVendaFutura({ status: 0 }, 'padrao')).toBe('padrao');
  });

  it('offers to discard a pending return whose operation failed, with a new key', async () => {
    let loads = 0;
    const c = criar({ itens: () => { loads++; return of(itens); }, devolverV2: () => of({
      id: 'op', situacao: 'ERRO', codigo: 'NADA_GRAVADO', mensagem: 'Período fechado.', documentos: [],
    }) });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(c.pendente).not.toBeNull();
    expect(c.erroPendente).toBeTrue();
    const chaveAntiga = c.pendente!.chave;
    c.descartarConfirmacao(); await Promise.resolve();
    expect(c.pendente).toBeNull();
    expect(c.erroPendente).toBeFalse();
    expect(localStorage.getItem(storageKey)).toBeNull();
    expect((c as any).chave).not.toBe(chaveAntiga);
    expect(loads).toBe(2);
  });
  it('preserves the retry key for partial or unknown outcomes and resets discard on reopen', async () => {
    for (const codigo of ['GRAVADO_PARCIAL', undefined]) {
      const c = criar({ devolverV2: () => of({ id: 'op', situacao: 'ERRO', codigo, mensagem: 'Retome.', documentos: [] }) });
      c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
      const chave = c.pendente!.chave;
      expect(c.erroPendente).toBeFalse();
      c.descartarConfirmacao();
      expect(c.pendente!.chave).toBe(chave);
      c.erroPendente = true; c.abrir(658, 270040);
      expect(c.erroPendente).toBeFalse();
      localStorage.removeItem(storageKey);
    }
  });

  it('401 fica com o interceptor: sem outro alerta, e a confirmação continua para retomar', async () => {
    const semSessao = () => throwError(() => ({ status: 401, error: { mensagem: 'x' } }));
    for (const extra of [{ previaSelecao: semSessao }, { devolverV2: semSessao }, { devolverV2: () => of({ id: 'op', situacao: 'PENDENTE' }), aguardar: semSessao }] as any[]) {
      const c = criar(extra); const erros = jasmine.createSpy('error'); Object.assign((c as any).alertService, { error: erros, atencao: erros });
      c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
      expect(erros).not.toHaveBeenCalled(); expect(c.executando).toBeFalse(); expect(!!c.pendente).toBe(!extra.previaSelecao);
      localStorage.removeItem(storageKey);
    }
  });

  it('resultado desconhecido avisa para retomar, sem oferecer descarte', async () => {
    const c = criar({ devolverV2: () => of({ id: 'op', situacao: 'ERRO', codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Falhou (java.net.X)', documentos: [] }) });
    const avisos = jasmine.createSpy('atencao'); const erros = jasmine.createSpy('error');
    Object.assign((c as any).alertService, { atencao: avisos, error: erros });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(avisos.calls.mostRecent().args[0]).toContain('Retomar confirmação'); expect(erros).not.toHaveBeenCalled();
    expect(c.pendente).not.toBeNull(); expect(c.erroPendente).toBeFalse();
  });

  it('limita cada linha ao disponível do servidor e mostra a recusa de quantidade', () => {
    const erros: string[] = [];
    const c = criar({ previaSelecao: () => throwError(() => ({ status: 400, error: { message: 'Quantidade maior que a disponível' } })) });
    (c as any).alertService.error = (m: string) => { erros.push(m); return Promise.resolve(); };
    c.abrir(658, 270040);
    c.quantidades[0] = 61; expect(c.quantidadeInvalida(0)).toBeTrue(); expect(c.podeConsultar).toBeFalse();
    c.quantidades[0] = 60; c.consultarPrevia(); expect(erros).toEqual(['Quantidade maior que a disponível']);
  });

  it('sabe se há uma devolução a retomar para a nota', () => {
    const c = criar(); expect(c.temPendente(658, 270040)).toBeFalse();
    localStorage.setItem(storageKey, '{}');
    expect(c.temPendente(658, 270040)).toBeTrue(); expect(c.temPendente(658, 1)).toBeFalse();
  });

  describe('tela', () => {
    const naoVerificado = { codigo: 'DEVOLVIDO_NAO_VERIFICADO', mensagem: 'Não foi possível conferir quanto desta nota já foi devolvido.' };
    function tela(service: any, modalReal = false) {
      TestBed.configureTestingModule({ declarations: [DevolucaoEntregaComponent, ...(modalReal ? [ModalComponent] : [])],
        imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA], providers: [BsModalService,
        { provide: DevolucaoEntregaService, useValue: { pendente: () => of(null), ...service } },
        { provide: AlertService, useValue: { confirm: () => Promise.resolve({ isConfirmed: true }), error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') } },
        { provide: AuthService, useValue: { hasRole: () => true } }] });
      const f = TestBed.createComponent(DevolucaoEntregaComponent); const c = f.componentInstance;
      if (modalReal) {
        f.autoDetectChanges();
        f.ngZone.run(() => c.abrir(658, 270040));
      } else {
        c.modal = { openModal: () => {}, closeModal: () => {} } as any; f.detectChanges();
        c.abrir(658, 270040); f.detectChanges();
      }
      return { c, f, el: f.nativeElement as HTMLElement };
    }

    describe('progresso da devolução', () => {
      const aceita = { id: 'op', situacao: 'PENDENTE' };
      const concluida = { id: 'op', situacao: 'CONCLUIDO', documentos: [] };
      const guardarConfirmacao = () => localStorage.setItem(storageKey, JSON.stringify({ chave: 'k', linhas: [] }));
      const progresso = (el: HTMLElement) => el.querySelector('.progresso-devolucao');
      const expectBotaoEmCurso = (botao: HTMLButtonElement, rotulo: string) => {
        expect(botao.disabled).toBeTrue();
        expect(botao.textContent.trim()).toBe(rotulo);
        expect(botao.querySelector('.fa-spin')).not.toBeNull();
      };

      it('renders elapsed time in the mounted modal through polling, and clears on success', fakeAsync(() => {
        const envio = new Subject<any>();
        const consulta = new Subject<any>();
        const { c, f } = tela({ itens: () => of(itens), previaSelecao: () => of(previa),
          devolverV2: () => envio, aguardar: () => consulta }, true);
        try {
          f.ngZone.run(() => { c.quantidades[0] = 25; c.consultarPrevia(); });
          tick(400);
          const modal = document.querySelector<HTMLElement>('modal-container');
          const botao = modal.querySelector<HTMLButtonElement>('.emitir-devolucao');
          expect(progresso(modal)).toBeNull();
          botao.click(); flushMicrotasks();
          expectBotaoEmCurso(botao, 'Emitindo...');
          const status = progresso(modal).querySelector('[role="status"][aria-live="polite"]');
          const relogio = progresso(modal).querySelector('[role="timer"][aria-live="off"]');
          expect(status.textContent).toContain('Emitindo a devolução no SAP.');
          expect(status.querySelector('.fa-spin')).not.toBeNull();
          expect(status.contains(relogio)).toBeFalse();
          expect(relogio.textContent).toContain('Decorrido: 0:00');
          expect(modal.querySelector('.confirmacao-pendente')).toBeNull();
          expect(modal.querySelector<HTMLButtonElement>('button.close').disabled).toBeTrue();
          c.modal.fecharPeloX();
          c.fechar();
          tick(35000);
          expect(modal.isConnected).toBeTrue();
          expect(relogio.textContent).toContain('Decorrido: 0:35');
          f.ngZone.run(() => { envio.next(aceita); envio.complete(); });
          tick(30000);
          expect(relogio.textContent).toContain('Decorrido: 1:05');
          f.ngZone.run(() => { consulta.next(concluida); consulta.complete(); });
          tick(0);
          expect(progresso(modal)).toBeNull();
          expect(modal.querySelector('.confirmacao-pendente')).toBeNull();
          expect(modal.querySelector('.alert-success').textContent).toContain('Devolução emitida.');
          tick(1000);
          expect(c.tempoDecorrido).toBe('1:05');
        } finally {
          f.ngZone.run(() => c.modal.closeModal());
          tick(1000);
        }
      }));

      it('shows progress on resume and brings the pending alert back after an uncertain result', fakeAsync(() => {
        guardarConfirmacao();
        const consulta = new Subject<any>();
        const { c, f, el } = tela({ itens: () => of(itens), devolverV2: () => of(aceita), aguardar: () => consulta });
        expect(el.querySelector('.confirmacao-pendente')).not.toBeNull();
        el.querySelector<HTMLButtonElement>('.retomar-confirmacao').click(); f.detectChanges();
        expect(progresso(el).textContent).toContain('Retomando a devolução no SAP.');
        expectBotaoEmCurso(el.querySelector('.retomar-confirmacao'), 'Retomando...');
        expect(el.querySelector('.emitir-devolucao .fa-spin')).toBeNull();
        expect(el.querySelector('.confirmacao-pendente')).toBeNull();
        tick(1000);
        consulta.next({ id: 'op', situacao: 'ERRO', codigo: 'RESULTADO_DESCONHECIDO' }); f.detectChanges();
        expect(progresso(el)).toBeNull();
        expect(el.querySelector('.confirmacao-pendente').textContent).toContain('Há uma confirmação pendente');
        expect(el.querySelector<HTMLButtonElement>('.retomar-confirmacao').disabled).toBeFalse();
        expect(JSON.parse(localStorage.getItem(storageKey)).chave).toBe('k');
        tick(1000);
        expect(c.tempoDecorrido).toBe('0:01');
      }));

      it('shows progress on conclude and clears it if polling fails', fakeAsync(() => {
        const consulta = new Subject<any>();
        const { c, f, el } = tela({ pendente: () => of({ docEntry: 1 }), concluir: () => of(aceita), aguardar: () => consulta });
        const botao = el.querySelector<HTMLButtonElement>('.concluir-devolucao');
        botao.click(); f.detectChanges();
        expect(progresso(el).textContent).toContain('Concluindo a devolução no SAP.');
        expectBotaoEmCurso(botao, 'Concluindo...');
        tick(1000);
        consulta.error({ status: 0 }); f.detectChanges();
        expect(progresso(el)).toBeNull();
        expect(botao.disabled).toBeFalse();
        expect(botao.textContent.trim()).toBe('Concluir devolução');
        tick(1000);
        expect(c.tempoDecorrido).toBe('0:01');
      }));

      it('keeps progress in view at the bottom of a long item table on a small screen', fakeAsync(() => {
        const linhas = Array.from({ length: 40 }, (_, linha) => ({ ...itens.linhas[0], linha }));
        const envio = new Subject<any>();
        const { c, f, el } = tela({ itens: () => of({ ...itens, linhas }), previaSelecao: () => of(previa), devolverV2: () => envio });
        c.quantidades[0] = 25; c.consultarPrevia(); f.detectChanges();
        el.querySelector<HTMLButtonElement>('.emitir-devolucao').click();
        flushMicrotasks(); f.detectChanges();

        const janela = document.createElement('iframe');
        janela.style.width = '390px'; janela.style.height = '350px';
        document.body.appendChild(janela);
        try {
          const doc = janela.contentDocument;
          const estilo = doc.createElement('style');
          estilo.textContent = Array.from(document.styleSheets).flatMap(folha => Array.from(folha.cssRules).map(regra => regra.cssText)).join('\n');
          doc.head.appendChild(estilo);
          doc.body.className = 'modal-open';
          doc.body.innerHTML = '<div class="modal show d-block"><div class="modal-dialog modal-xl"><div class="modal-content"><div class="modal-body"></div></div></div></div>';
          doc.querySelector('.modal-body').innerHTML = el.querySelector('app-modal').innerHTML;
          const modal = doc.querySelector('.modal');
          modal.scrollTop = modal.scrollHeight;
          expect(modal.scrollTop).toBeGreaterThan(350);
          const bloco = progresso(doc.body).getBoundingClientRect();
          expect(bloco.top).toBeGreaterThanOrEqual(0);
          expect(bloco.bottom).toBeLessThanOrEqual(modal.clientHeight);
        } finally {
          janela.remove();
          f.destroy();
          envio.complete();
        }
      }));

      for (const evento of ['close', 'destroy']) {
        it(`stops polling and the timer on ${evento} and preserves the exact saved confirmation`, fakeAsync(() => {
          guardarConfirmacao();
          const salvo = localStorage.getItem(storageKey);
          const consulta = new Subject<any>();
          const pendente = jasmine.createSpy('pendente').and.returnValue(of(null));
          const { c, f, el } = tela({ pendente, itens: () => of(itens), devolverV2: () => of(aceita), aguardar: () => consulta });
          const alert = TestBed.inject(AlertService);
          const fim = jasmine.createSpy('concluida'); c.concluida.subscribe(fim);
          el.querySelector<HTMLButtonElement>('.retomar-confirmacao').click();
          tick(1000);
          expect(consulta.observed).toBeTrue();
          if (evento === 'close') el.querySelector('app-modal').dispatchEvent(new Event('showChange'));
          else f.destroy();
          expect(consulta.observed).toBeFalse();
          consulta.next(concluida);
          consulta.error({ status: 0 });
          tick(1000);
          expect(c.tempoDecorrido).toBe('0:01');
          expect(c.executando).toBeFalse();
          expect(c.resultado).toBeNull();
          expect(fim).not.toHaveBeenCalled();
          expect(alert.error).not.toHaveBeenCalled();
          expect(pendente).toHaveBeenCalledTimes(1);
          expect(localStorage.getItem(storageKey)).toBe(salvo);
          const reaberta = evento === 'close' ? c : criar();
          reaberta.abrir(658, 270040);
          expect(reaberta.pendente?.chave).toBe('k');
          expect(reaberta.aConcluir).toBeNull();
        }));
      }

      for (const resposta of ['aceite', 'concluída', 'erro']) {
        it(`lets the POST finish after leaving and ignores the late response (${resposta})`, fakeAsync(() => {
          const envio = new Subject<any>();
          const pendente = jasmine.createSpy('pendente').and.returnValue(of(null));
          const devolverV2 = jasmine.createSpy('devolverV2').and.returnValue(envio);
          const aguardar = jasmine.createSpy('aguardar');
          const { c, f, el } = tela({ pendente, itens: () => of(itens), previaSelecao: () => of(previa), devolverV2, aguardar });
          const alert = TestBed.inject(AlertService);
          const fim = jasmine.createSpy('concluida'); c.concluida.subscribe(fim);
          c.quantidades[0] = 25; c.consultarPrevia(); f.detectChanges();
          el.querySelector<HTMLButtonElement>('.emitir-devolucao').click(); flushMicrotasks();
          const contexto: HttpContext = devolverV2.calls.mostRecent().args[3];
          expect(contexto.get(SILENT_ERRORS)).toBeFalse();
          const salvo = localStorage.getItem(storageKey);
          expect(salvo).not.toBeNull();
          f.destroy();
          expect(envio.observed).toBeTrue();
          expect(contexto.get(SILENT_ERRORS)).toBeTrue();
          if (resposta === 'erro') envio.error({ status: 409, error: { codigo: 'PREVIA_DIVERGENTE' } });
          else envio.next(resposta === 'aceite' ? aceita : concluida);
          envio.complete();
          expect(aguardar).not.toHaveBeenCalled();
          expect(pendente).toHaveBeenCalledTimes(1);
          expect(alert.error).not.toHaveBeenCalled();
          expect(alert.atencao).not.toHaveBeenCalled();
          expect(c.resultado).toBeNull();
          expect(fim).not.toHaveBeenCalled();
          expect(localStorage.getItem(storageKey)).toBe(salvo);

          const gravadaNoSap = { docEntry: 1, docNum: '2' };
          const reaberta = criar({ pendente: () => of(gravadaNoSap) });
          reaberta.abrir(658, 270040);
          expect(reaberta.aConcluir).toEqual(gravadaNoSap);
          expect(reaberta.pendente?.chave).toBe(JSON.parse(salvo).chave);
        }));
      }
    });

    it('a quantidade a devolver diz de qual produto é', () => {
      const { el } = tela({ itens: () => of(itens) }); const linha: any = (itens as any).linhas[0];
      expect(el.querySelector('input[type=number]').getAttribute('aria-label')).toContain(`Quantidade a devolver de ${linha.item}`);
    });
    it('sem conferir o que já voltou, mostra o motivo e deixa tentar de novo, nos itens e na prévia', () => {
      const service = { itens: jasmine.createSpy().and.returnValues(of({ ...itens, bloqueios: [naoVerificado] }), of(itens)),
        previaSelecao: jasmine.createSpy().and.returnValues(of({ ...previa, bloqueios: [naoVerificado] }), of(previa)) };
      const { c, f, el } = tela(service);
      const botao = () => el.querySelector<HTMLButtonElement>('.conferir-de-novo');
      expect(el.textContent).toContain(naoVerificado.mensagem);
      botao().click(); f.detectChanges(); expect(service.itens).toHaveBeenCalledTimes(2); expect(botao()).toBeNull();
      c.quantidades[0] = 25; c.consultarPrevia(); f.detectChanges();
      expect(el.textContent).toContain(naoVerificado.mensagem); expect(c.podeConfirmar).toBeFalse();
      botao().click(); f.detectChanges(); expect(botao()).toBeNull(); expect(c.podeConfirmar).toBeTrue();
    });
    it('cabe em 390 px: Devolver à vista, e só a tabela de lotes rola, dentro dela', () => {
      const linhas = [{ ...itens.linhas[0], item: 'PAC0000123', descricao: 'RACAO BOVINOS CONFINAMENTO 40KG' },
        { ...itens.linhas[0], linha: 1, item: 'PAC0000456', gerenciadoPorLote: true, lotes: [{ lote: 'LOTE-2026-000123', entregue: 100, devolvido: 40, disponivel: 60 }] }];
      TestBed.configureTestingModule({ declarations: [SelecaoLoteComponent, TableComponent, SafeHtmlDirective], imports: [ReactiveFormsModule], providers: [{ provide: BatchStockService, useValue: {} }] });
      const { el } = tela({ itens: () => of({ ...itens, linhas }) });
      // o iframe dá a largura de janela que as regras de tela estreita consultam
      const janela = document.createElement('iframe'); janela.style.width = '390px'; janela.style.border = '0'; document.body.appendChild(janela);
      try {
        const doc = janela.contentDocument; const estilo = doc.createElement('style');
        estilo.textContent = Array.from(document.styleSheets).flatMap(f => Array.from(f.cssRules).map(regra => regra.cssText)).join('\n');
        doc.head.appendChild(estilo); doc.body.innerHTML = `<div class="modal-body">${el.innerHTML}</div>`;
        const direita = (e: Element) => e.getBoundingClientRect().right;
        const itensTabela = doc.querySelector('.table-responsive'); const lotes = doc.querySelector('selecao-lote .table-responsive');
        const cabecalhos = Array.from(itensTabela.querySelector('thead').querySelectorAll('th')).filter(th => th.getBoundingClientRect().width > 0);
        expect(cabecalhos.map(th => th.textContent)).toEqual(['Item', 'Disponível', 'Devolver']);
        expect(doc.documentElement.scrollWidth).toBeLessThanOrEqual(390);
        expect(itensTabela.scrollWidth).toBeLessThanOrEqual(itensTabela.clientWidth + 1);
        expect(direita(itensTabela.querySelector('input[type=number]'))).toBeLessThanOrEqual(390);
        expect(direita(lotes)).toBeLessThanOrEqual(390); expect(lotes.scrollWidth).toBeGreaterThan(lotes.clientWidth);
      } finally { janela.remove(); }
    });
    it('devolução parada: mostra o número da nota de crédito e Concluir devolução, sem quantidades nem Retomar', () => {
      localStorage.setItem(storageKey, JSON.stringify({ chave: 'k', linhas: [] }));
      const { f, el } = tela({ pendente: () => of({ docEntry: 351225, docNum: '4410' }), concluir: () => of({ id: 'op', situacao: 'CONCLUIDO', documentos: [{ tipo: 'VFDV', docEntry: 9, docNum: 9 }] }) });
      expect(el.querySelector('.devolucao-a-concluir').textContent).toContain('4410'); expect(el.querySelector('input')).toBeNull(); expect(el.textContent).not.toContain('Retomar confirmação');
      el.querySelector<HTMLButtonElement>('.concluir-devolucao').click(); f.detectChanges();
      expect(el.querySelector('.concluir-devolucao')).toBeNull(); expect(el.querySelector('.alert-success').textContent).toContain('Devolução concluída.');
    });
    it('confirmação guardada sem nada por concluir no SAP: avisa que retomar pode emitir a devolução agora', () => {
      localStorage.setItem(storageKey, JSON.stringify({ chave: 'k', linhas: [] }));
      const { el } = tela({ itens: () => of(itens) });
      expect(el.textContent.replace(/\s+/g, ' ')).toContain('Retome para conferir: se ela não foi gravada, será emitida agora. Ou descarte para começar de novo.');
      expect(el.querySelector('.descartar-pendente')).not.toBeNull();
    });
    it('sem nada disponível, diz que a nota já foi devolvida e não oferece lotes', () => {
      const linha = { ...itens.linhas[0], devolvido: 100, disponivel: 0, gerenciadoPorLote: true, lotes: [{ lote: 'L1', entregue: 100, devolvido: 0, disponivel: 100 }] };
      const { el } = tela({ itens: () => of({ ...itens, linhas: [linha] }) });
      expect(el.querySelector('.nada-a-devolver')).not.toBeNull(); expect(el.querySelector('selecao-lote')).toBeNull();
    });
    it('nota já devolvida: o título é de conferência, a quantidade não se edita e só resta "Fechar"', async () => {
      const { el, c } = tela({ itens: () => of({ ...itens, linhas: [{ ...itens.linhas[0], devolvido: 100, disponivel: 0 }] }) });
      await Promise.resolve(); // o ngModel desliga o campo no microtask seguinte
      expect(c.titulo).toBe('Conferir devolução da entrega'); expect(el.querySelector<HTMLInputElement>('input[type=number]').disabled).toBeTrue();
      expect([...el.querySelectorAll('button')].map(b => b.textContent.trim())).toEqual(['Fechar']);
    });
    it('com quantidade disponível, continua oferecendo calcular e emitir', () => {
      const { el, c } = tela({ itens: () => of(itens) }); expect(c.titulo).toBe('Emitir devolução da entrega');
      expect([...el.querySelectorAll('button')].map(b => b.textContent.trim())).toEqual(['Calcular prévia', 'Emitir devolução', 'Fechar']);
    });
  });

  describe('título', () => {
    it('é o do botão enquanto o SAP não responde, e o que o SAP disser depois', () => {
      const leitura = new Subject<any>(); const c = criar({ itens: () => leitura });
      for (const acao of ['Conferir', 'Retomar', 'Emitir'] as const) { c.abrir(658, 270040, null, acao); expect(c.titulo).toBe(`${acao} devolução da entrega`); }
      c.abrir(658, 270040, null, 'Conferir'); leitura.next(itens); expect(c.titulo).withContext('ainda há o que devolver').toBe('Emitir devolução da entrega');
      const parada = criar({ pendente: () => of({ docEntry: 1, docNum: '1' }) }); parada.abrir(658, 270040, null, 'Conferir'); expect(parada.titulo).toBe('Retomar devolução da entrega');
      const bloqueada = criar({ itens: () => of({ ...itens, bloqueios: [{ codigo: 'X', mensagem: 'x' }] }) }); bloqueada.abrir(658, 270040, null, 'Conferir');
      expect(bloqueada.titulo).toBe('Conferir devolução da entrega');
    });
    it('emitindo continua "Emitir"; se o resultado fica pendente, passa a "Retomar"', async () => {
      const envio = new Subject<any>(); const c = criar({ devolverV2: () => envio }); c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
      expect(c.executando).toBeTrue(); expect(c.titulo).toBe('Emitir devolução da entrega');
      envio.error({ status: 0 }); expect(c.titulo).toBe('Retomar devolução da entrega');
      c.enviarPendente(); expect(c.titulo).toBe('Retomar devolução da entrega');
    });
    it('usa o mesmo verbo do botão da linha', () => {
      DocumentLines.podeEmitirDevolucao = true;
      const linha = (devolvida: boolean, pendente: boolean) => { const l = Object.assign(new DocumentLines(), { DocObjectCode: 'oInvoices', DocumentStatus: 'bost_Close', devolucaoPendente: pendente });
        Object.defineProperty(l, 'notaDevolvida', { value: devolvida }); return l; };
      for (const [l, verbo] of [[linha(false, false), 'Emitir'], [linha(true, true), 'Retomar'], [linha(true, false), 'Conferir']] as const) {
        expect(l.acaoDevolucao).toBe(verbo); expect(l.getActions()[0].label).toBe(`${verbo} devolução`);
      }
    });
  });

  it('allows discard only for an explicit pre-write HTTP refusal', async () => {
    const c = criar({ devolverV2: () => throwError(() => ({ status: 409, error: { codigo: 'NADA_GRAVADO' } })) });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(c.erroPendente).toBeTrue();
    c.descartarConfirmacao(); await Promise.resolve();
    expect(c.pendente).toBeNull();
  });

});
