import { of, throwError } from 'rxjs';
import { DevolucaoEntregaComponent } from './devolucao-entrega.component';
import { DocumentLines } from '../../../model/markting/future-delivery-sales';

describe('DevolucaoEntregaComponent', () => {
  const itens = { contrato: 658, nota: 270040, notaNum: '88001', versao: 'v1', bloqueios: [], linhas: [
    { linha: 0, item: 'RACAO', descricao: 'Racao', unidade: 'SC', entregue: 100, devolvido: 40, disponivel: 60, precoUnitario: 50, gerenciadoPorLote: false, lotes: [] },
  ] };
  const previa = { contrato: 658, nota: 270040, notaNum: '88001', cliente: 'C1', clienteNome: 'Cliente', filial: '2',
    selecao: { valorMercadoria: 1250, valorFrete: 0, valorDevolucao: 1250, estimado: true },
    apropriacao: { valorLiberado: 1250 }, bloqueios: [], avisos: [], assinatura: 'hash' };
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
});
