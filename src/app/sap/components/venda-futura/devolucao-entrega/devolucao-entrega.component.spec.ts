import { of, throwError } from 'rxjs';
import { DevolucaoEntregaComponent } from './devolucao-entrega.component';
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
  const storageKey = 'devolucao-entrega:658:270040';
  let enviado: any;
  function criar(overrides: any = {}) {
    const service = {
      itens: () => of(itens), previaSelecao: () => of(previa),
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

  it('requires server preview and invalidates it after a selection change', () => {
    const c = criar(); c.abrir(658, 270040); c.quantidades[0] = 25;
    expect(c.podeConfirmar).toBeFalse();
    c.consultarPrevia(); expect(c.podeConfirmar).toBeTrue();
    c.alterar(); expect(c.podeConfirmar).toBeFalse();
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
    const m = (message: any) => DevolucaoEntregaComponent.mensagemErro({ error: { message } }, 'padrao');
    expect(m('A nota já foi devolvida pelo portal.')).toBe('A nota já foi devolvida pelo portal.');
    expect(m('java.lang.IllegalStateException: x')).toBe('padrao');
    expect(m('No endpoint GET /back/x')).toBe('padrao');
    expect(m(undefined)).toBe('padrao');
    expect(DevolucaoEntregaComponent.mensagemErro({ status: 0 }, 'padrao')).toBe('padrao');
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

  it('allows discard only for an explicit pre-write HTTP refusal', async () => {
    const c = criar({ devolverV2: () => throwError(() => ({ status: 409, error: { codigo: 'NADA_GRAVADO' } })) });
    c.abrir(658, 270040); c.quantidades[0] = 25; c.consultarPrevia(); c.confirmar(); await Promise.resolve();
    expect(c.erroPendente).toBeTrue();
    c.descartarConfirmacao(); await Promise.resolve();
    expect(c.pendente).toBeNull();
  });

});
