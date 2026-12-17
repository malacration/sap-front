import { of, throwError } from 'rxjs';
import { DevolucaoEntregaComponent } from './devolucao-entrega.component';
import { DocumentLines } from '../../../model/markting/future-delivery-sales';
import { VendaFuturaService } from '../../../service/venda-futura.service';

describe('DevolucaoEntregaComponent', () => {

  const previa = {
    contrato: 658, nota: 270040, notaNum: '88001', cliente: 'C1', clienteNome: 'Cliente', filial: '2', totalNota: 5200,
    linhas: [
      { linha: 0, item: 'RACAO', descricao: 'Racao', unidade: 'SC', entregue: 100, devolvido: 40, disponivel: 60, precoUnitario: 50, lotes: 0 },
      { linha: 1, item: 'SAL', descricao: 'Sal', unidade: 'SC', entregue: 10, devolvido: 0, disponivel: 10, precoUnitario: 20, lotes: 0 },
    ],
    bloqueios: [] as string[],
  };

  let enviado: any;
  let confirma: boolean;
  let erros: string[];

  function criar(service: any = {}) {
    enviado = null;
    confirma = true;
    erros = [];
    const base = {
      previa: () => of(JSON.parse(JSON.stringify(previa))),
      devolver: (_c: number, _n: number, p: any) => { enviado = p; return of({ id: 'op', situacao: 'PENDENTE', documentos: [] }); },
      aguardar: () => of({ id: 'op', situacao: 'CONCLUIDO', documentos: [{ tipo: 'DEVOLUCAO', docEntry: 1, docNum: 4410 }] }),
    };
    const alert = {
      confirm: () => Promise.resolve({ isConfirmed: confirma }),
      error: (m: string) => { erros.push(m); return Promise.resolve(); },
    };
    const auth = { hasRole: (r: string) => r === 'vf_devolucao_entrega' };
    const c = new DevolucaoEntregaComponent({ ...base, ...service } as any, alert as any, auth as any, { markForCheck: () => {} } as any);
    c.modal = { openModal: () => {}, closeModal: () => {} } as any;
    return c;
  }

  afterEach(() => { DocumentLines.podeEmitirDevolucao = false; });

  it('liga a acao da linha de entrega so para quem tem o papel', () => {
    const c = criar();
    c.ngOnInit();
    expect(DocumentLines.podeEmitirDevolucao).toBeTrue();
  });

  it('nao confirma sem quantidade ou acima do disponivel', () => {
    const c = criar();
    c.abrir(658, 270040);
    expect(c.podeConfirmar).toBeFalse();
    c.quantidades[0] = 61;
    expect(c.quantidadeInvalida(0)).toBeTrue();
    expect(c.podeConfirmar).toBeFalse();
    c.quantidades[0] = 25;
    expect(c.podeConfirmar).toBeTrue();
    expect(c.valorEstimado).toEqual(1250);
  });

  it('bloqueio da previa impede confirmar', () => {
    const c = criar({ previa: () => of({ ...previa, bloqueios: ['A entrega ja teve o adiantamento apropriado'] }) });
    c.abrir(658, 270040);
    c.quantidades[0] = 1;
    expect(c.podeConfirmar).toBeFalse();
  });

  it('envia so as linhas com quantidade e mostra o resultado', async () => {
    const c = criar();
    let concluiu = false;
    c.concluida.subscribe(() => concluiu = true);
    c.abrir(658, 270040);
    c.quantidades[0] = 25;
    c.quantidades[1] = 0;
    c.confirmar();
    await Promise.resolve();
    expect(enviado.linhas).toEqual([{ linha: 0, quantidade: 25 }]);
    expect(enviado.chave.length).toBeGreaterThanOrEqual(8);
    expect(c.resultado?.situacao).toEqual('CONCLUIDO');
    expect(concluiu).toBeTrue();
  });

  it('erro da operacao avisa e reaproveita a chave na nova tentativa', async () => {
    const chaves: string[] = [];
    const c = criar({
      devolver: (_c: number, _n: number, p: any) => { chaves.push(p.chave); return of({ id: 'op', situacao: 'PENDENTE', documentos: [] }); },
      aguardar: () => of({ id: 'op', situacao: 'ERRO', mensagem: 'Resultado desconhecido', documentos: [] }),
    });
    c.abrir(658, 270040);
    c.quantidades[0] = 25;
    c.confirmar();
    await Promise.resolve();
    c.confirmar();
    await Promise.resolve();
    expect(erros).toEqual(['Resultado desconhecido', 'Resultado desconhecido']);
    expect(chaves.length).toEqual(2);
    expect(chaves[0]).toEqual(chaves[1]);
  });

  it('erro ao carregar a previa mostra a mensagem do backend', () => {
    const c = criar({ previa: () => throwError(() => ({ error: { message: 'Voce nao tem acesso a filial 2' } })) });
    c.abrir(658, 270040);
    expect(c.erroPrevia).toEqual('Voce nao tem acesso a filial 2');
  });

  it('acao emitir devolucao aparece na linha de nota de entrega quando permitido', () => {
    const linha = Object.assign(new DocumentLines(), { DocObjectCode: 'oInvoices', DocumentStatus: 'bost_Close', U_vf_estornada: 1 });
    expect(linha.getActions().length).toEqual(0);
    DocumentLines.podeEmitirDevolucao = true;
    expect(linha.getActions().map(a => a.retorno.type)).toContain('emitirDevolucao');
  });

  it('cancelar conciliacao (fluxo antigo) so aparece para quem tem o papel de devolucao', () => {
    const linha = Object.assign(new DocumentLines(), { DocObjectCode: 'oInvoices', DocumentStatus: 'bost_Close', U_vf_estornada: 0 });
    expect(linha.getActions().map(a => a.retorno.type)).not.toContain('devolver');
    DocumentLines.podeEmitirDevolucao = true;
    expect(linha.getActions().map(a => a.retorno.type)).toContain('devolver');
  });
});

describe('VendaFuturaService - cancelar conciliacao', () => {
  it('usa POST no /devolver', () => {
    const http = jasmine.createSpyObj('HttpClient', ['post', 'get']);
    http.post.and.returnValue(of('ok'));
    const service = new VendaFuturaService({ getHost: () => 'http://x' } as any, http);
    service.cancelarConciliacao(270040).subscribe();
    expect(http.post).toHaveBeenCalled();
    expect(http.post.calls.mostRecent().args[0]).toContain('/devolver/270040');
    expect(http.get).not.toHaveBeenCalled();
  });
});
