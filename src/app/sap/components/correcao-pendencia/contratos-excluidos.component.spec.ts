import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { defer, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { OperacaoContrato } from '../../service/adiantamento-contrato.service';
import { ContratoExcluido, CorrecaoPendenciaService } from '../../service/correcao-pendencia.service';
import { ContratosExcluidosComponent } from './contratos-excluidos.component';

describe('ContratosExcluidosComponent', () => {
  let service: jasmine.SpyObj<CorrecaoPendenciaService>;
  let alert: jasmine.SpyObj<AlertService>;
  let fixture: ComponentFixture<ContratosExcluidosComponent>;
  let c: ContratosExcluidosComponent;
  const decisao = (contrato: number) => ({ contrato, motivo: 'Sobra devolvida ao cliente', nome: 'Pessoa Exemplo', data: '2026-12-22', hora: '20:15:30' });
  const excluido = (contrato: number, extra: Partial<ContratoExcluido> = {}): ContratoExcluido => ({
    contrato, motivo: 'Sobra de adiantamento', documentos: [{ tipo: 'NOTA', docEntry: 1, docNum: '3537' }, { tipo: 'ORIN', docEntry: 2, docNum: '40' },
      { tipo: 'ODPI', docEntry: 3, docNum: '5001' }], decisao: null, correcoesPendentes: [], liberado: false,
    correcoesDivergentes: [], documentosPulados: 0, ...extra });
  const operacao = (extra: Partial<OperacaoContrato> = {}) => ({ id: 'DECISAO_CONTRATO:1:ab', tipo: 'DECISAO_CONTRATO', contrato: 1, situacao: 'CONCLUIDO',
    usuario: 'x', mensagem: 'Concluído', documentos: [], avisos: [], codigo: null, ...extra }) as OperacaoContrato;
  /** O registro termina, e a lista passa a trazer esta linha. */
  const gravara = (depois: ContratoExcluido) => {
    service.liberarContrato.and.returnValue(of(operacao({ situacao: 'PENDENTE' }))); service.aguardarDecisao.and.returnValue(of(operacao()));
    service.contratosExcluidos.and.returnValue(of([depois]));
  };
  const linhas = () => { fixture.detectChanges(); return Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody tr')); };
  const linha = (contrato: number) => linhas().find(l => l.querySelector('strong')!.textContent === String(contrato))!;

  beforeEach(() => {
    service = jasmine.createSpyObj('CorrecaoPendenciaService', ['contratosExcluidos', 'liberarContrato', 'aguardarDecisao']);
    alert = jasmine.createSpyObj('AlertService', ['confirmWithInput', 'fechar']);
    TestBed.configureTestingModule({ declarations: [ContratosExcluidosComponent],
      providers: [{ provide: CorrecaoPendenciaService, useValue: service }, { provide: AlertService, useValue: alert }] });
    fixture = TestBed.createComponent(ContratosExcluidosComponent);
    c = fixture.componentInstance; c.intervaloMs = 1;
    service.contratosExcluidos.and.returnValue(of([
      excluido(3, { decisao: decisao(3), liberado: true }),
      excluido(2, { decisao: decisao(2), correcoesPendentes: ['C12-177', 'C3-9'] }),
      excluido(1)]));
    alert.confirmWithInput.and.resolveTo({ isConfirmed: true, value: '  Sobra   devolvida ao cliente ' } as any);
  });

  it('mostra os três estados, com quem espera decisão primeiro e o botão só nele', async () => {
    await c.consultar();
    expect(linhas().map(l => l.querySelector('.badge')!.textContent)).toEqual(['Aguardando decisão', 'Decisão registrada; faltam correções', 'Liberado']);
    expect(linhas().map(l => l.querySelector('button')?.textContent?.trim())).toEqual(['Registrar decisão e liberar contrato', undefined, undefined]);
    expect(linha(1).textContent).toContain('NF 3537, Devolução 40, Adiantamento 5001');
    expect(linha(2).textContent).toContain('Correções que faltam: C12-177, C3-9');
    expect(linha(3).textContent).toContain('Sobra devolvida ao cliente'); expect(linha(3).textContent).toContain('Pessoa Exemplo · 22/12/2026 20:15');
  });

  it('correção concluída no SAP e sem registro: não conta como falta, só informa', async () => {
    const semRegistro = { correcoesSemRegistro: ['C2-7', 'C3-9'] };
    service.contratosExcluidos.and.returnValue(of([
      excluido(4, { decisao: decisao(4), liberado: true, correcoesSemRegistro: [] }),
      excluido(3, { decisao: decisao(3), ...semRegistro }),
      excluido(2, { decisao: decisao(2), correcoesPendentes: ['C12-177'], ...semRegistro }),
      excluido(1, semRegistro)]));
    await c.consultar();
    expect(linhas().map(l => l.querySelector('.badge')!.textContent)).toEqual(
      ['Aguardando decisão', 'Decisão registrada; faltam correções', 'Concluído; aguardando registro', 'Liberado']);
    for (const contrato of [1, 2, 3]) expect(linha(contrato).textContent).toContain('nada a fazer; o sistema ainda vai registrar no histórico: C2-7, C3-9');
    expect(linha(4).textContent).not.toContain('nada a fazer');
    expect(linha(3).textContent).not.toContain('Correções que faltam'); expect(linha(2).textContent).toContain('Correções que faltam: C12-177');
    expect([1, 2, 3, 4].map(n => !!linha(n).querySelector('button'))).toEqual([true, false, false, false]);
  });

  it('contrato que uma correção resolve: diz qual e não oferece decisão; sem o campo (servidor antigo), oferece', async () => {
    const resolvidoPor = 'C13-55295', correcoesPendentes = [resolvidoPor];
    service.contratosExcluidos.and.returnValue(of([
      excluido(22, { resolvidoPor, correcoesPendentes }), excluido(23, { resolvidoPor, liberado: true }),
      excluido(24, { resolvidoPor: null }), excluido(25)]));
    await c.consultar();
    expect(linha(22).querySelector('.badge')!.textContent).toBe('Aguardando correção');
    expect(linha(22).textContent).toContain('Será liberado pela correção C13-55295, na lista de correções; não precisa de decisão.'); expect(linha(22).querySelector('button')).toBeNull();
    expect(linha(23).querySelector('.badge')!.textContent).toBe('Liberado'); expect(linha(23).textContent).not.toContain('Será liberado pela');
    for (const n of [24, 25]) expect(linha(n).querySelector('button')!.textContent).toContain('Registrar decisão e liberar contrato');
    await c.registrar(c.contratos.find(x => x.contrato === 22)!); expect(alert.confirmWithInput).not.toHaveBeenCalled();
  });

  it('correção que resolve o contrato, concluída no SAP e sem registro: a situação não diz que falta correção nem que houve decisão', async () => {
    const resolvidoPor = 'C13-55295', correcoesSemRegistro = [resolvidoPor];
    service.contratosExcluidos.and.returnValue(of([
      excluido(22, { resolvidoPor, correcoesSemRegistro }), excluido(23, { resolvidoPor, correcoesSemRegistro, correcoesPendentes: ['C3-9'] })]));
    await c.consultar();
    expect(linha(22).querySelector('.badge')!.textContent).toBe('Concluído; aguardando registro');
    expect(linha(22).textContent).toContain('nada a fazer; o sistema ainda vai registrar no histórico: C13-55295');
    expect(linha(22).textContent).not.toContain('Decisão registrada'); expect(linha(22).querySelector('button')).toBeNull();
    expect(linha(23).querySelector('.badge')!.textContent).toBe('Aguardando correção');
  });

  it('contrato que uma correção resolve, feita à mão no SAP: só aceita a correção marcada', async () => {
    service.contratosExcluidos.and.returnValue(of([excluido(22, { resolvidoPor: 'C13-55295', correcoesPendentes: ['C13-55295'], correcoesDivergentes: ['C13-55295'] })]));
    await c.consultar();
    expect(linha(22).querySelector('button')!.textContent).toContain('Aceitar correções marcadas');
    await c.registrar(c.contratos[0]); expect(alert.confirmWithInput).not.toHaveBeenCalled();
    expect(linha(22).querySelector('.alert-warning')!.textContent).toContain('não precisa de decisão. Marque as correções');
    linha(22).querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    gravara(excluido(22, { resolvidoPor: 'C13-55295', liberado: true })); await c.registrar(c.contratos[0]);
    expect(alert.confirmWithInput.calls.mostRecent().args[0]).toContain('Aceitar as correções marcadas');
    expect(service.liberarContrato).toHaveBeenCalledOnceWith(22, 'Sobra devolvida ao cliente', ['C13-55295']);
  });

  it('contrato mantido fora por decisão: diz isso e não oferece nada, nem aceitar correção', async () => {
    service.contratosExcluidos.and.returnValue(of([excluido(5, { decisao: decisao(5), liberado: true }), excluido(369, { mantidoFora: true, decisao: decisao(369) }),
      excluido(474, { mantidoFora: true, correcoesPendentes: ['C3-9'], correcoesDivergentes: ['C3-9'] }), excluido(1, { mantidoFora: null })]));
    await c.consultar();
    expect(linhas().map(l => l.querySelector('.badge')!.textContent)).toEqual(['Aguardando decisão', 'Mantido fora por decisão', 'Mantido fora por decisão', 'Liberado']);
    for (const n of [369, 474]) {
      expect(linha(n).querySelector('button, input')).toBeNull();
      // decisão antiga, que o servidor ignora: pareceria o motivo de o contrato ficar fora
      expect(linha(n).textContent).not.toMatch(/Sobra devolvida|Pessoa Exemplo|Correções que faltam/);
      await c.registrar(c.contratos.find(x => x.contrato === n)!);
    }
    expect(alert.confirmWithInput).not.toHaveBeenCalled(); expect(linha(1).querySelector('button')).not.toBeNull();
  });

  it('avisa que não tem volta e quem vê o texto, envia limpo, acompanha o registro e mostra a decisão que está na lista', async () => {
    const deOutro = { ...decisao(1), nome: 'Outra Pessoa', motivo: 'Decidido antes' };
    await c.consultar(); gravara(excluido(1, { decisao: deOutro, liberado: true })); await c.registrar(c.contratos[0]);
    const [texto, tipo] = alert.confirmWithInput.calls.mostRecent().args;
    expect(tipo).toBe('textarea'); expect(texto).toContain('Não há como desfazer');
    expect(texto).toContain('visível também para quem não é admin'); expect(texto).toContain('CPF e CNPJ são mascarados');
    const aoDigitar = alert.confirmWithInput.calls.mostRecent().args[3]!;
    expect(aoDigitar('curto')).toContain('10 a 254 caracteres (agora: 5)'); expect(aoDigitar('Sobra devolvida')).toBeNull();
    expect(service.liberarContrato).toHaveBeenCalledOnceWith(1, 'Sobra devolvida ao cliente', []);
    expect(linhas()[0].textContent).toContain('Outra Pessoa'); expect(linhas()[0].textContent).toContain('Decidido antes');
    expect(linhas()[0].querySelector('button')).toBeNull(); expect(c.ocupado).toBeFalse();
    expect(service.aguardarDecisao.calls.mostRecent().args.slice(0, 2)).toEqual([1, 'DECISAO_CONTRATO:1:ab']);
    expect(service.contratosExcluidos).toHaveBeenCalledTimes(2); expect(linhas().length).toBe(3);
  });

  it('já terminado na resposta não consulta a operação; lista lenta depois de gravar é lida de novo', async () => {
    await c.consultar();
    gravara(excluido(1)); service.liberarContrato.and.returnValue(of(operacao()));
    let leituras = 0;
    service.contratosExcluidos.and.returnValue(defer(() => ++leituras < 3 ? throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }))
      : of([excluido(1, { decisao: decisao(1), liberado: true })])));
    await c.registrar(c.contratos[0]);
    expect(service.aguardarDecisao).not.toHaveBeenCalled(); expect(leituras).toBe(3);
    expect(linha(1).textContent).toContain('Liberado'); expect(linha(1).querySelector('.alert')).toBeNull();
  });

  it('gravou, mas a lista não respondeu: diz que registrou e pede para consultar', async () => {
    await c.consultar(); gravara(excluido(1)); service.contratosExcluidos.and.returnValue(throwError(() => ({ status: 500 })));
    await c.registrar(c.contratos[0]);
    expect(linha(1).querySelector('.alert-success')!.textContent).toBe('Decisão registrada. Consulte de novo para ver a situação atual do contrato.');
    expect(linhas().length).toBe(3); expect(c.ocupado).toBeFalse();
  });

  it('sair da tela durante o registro para de acompanhar', async () => {
    await c.consultar(); gravara(excluido(1));
    const andamento = new Subject<OperacaoContrato>(); service.aguardarDecisao.and.returnValue(andamento);
    const registro = c.registrar(c.contratos[0]); await new Promise(r => setTimeout(r));
    expect(c.registrando).toBe(1); expect(andamento.observed).toBeTrue();
    fixture.destroy(); await registro;
    expect(andamento.observed).toBeFalse(); expect(service.contratosExcluidos).toHaveBeenCalledTimes(1);
  });

  it('desistir não envia nada; contrato já decidido nem abre o diálogo', async () => {
    alert.confirmWithInput.and.resolveTo({ isConfirmed: false } as any);
    await c.consultar(); await c.registrar(c.contratos[0]); await c.registrar(c.contratos[1]);
    expect(alert.confirmWithInput).toHaveBeenCalledTimes(1); expect(service.liberarContrato).not.toHaveBeenCalled(); expect(c.ocupado).toBeFalse();
  });

  it('sair da tela fecha o diálogo, e confirmar depois não envia', async () => {
    let responder: (r: any) => void;
    alert.confirmWithInput.and.returnValue(new Promise(r => responder = r));
    await c.consultar();
    const registro = c.registrar(c.contratos[0]);
    fixture.destroy();
    expect(alert.fechar).toHaveBeenCalledTimes(1);
    responder!({ isConfirmed: true, value: 'Sobra devolvida ao cliente' }); await registro;
    expect(service.liberarContrato).not.toHaveBeenCalled();
  });

  it('sair sem diálogo aberto não fecha o de outra tela', async () => {
    await c.consultar(); fixture.destroy();
    expect(alert.fechar).not.toHaveBeenCalled();
  });

  it('diz antes que faltam correções para o contrato voltar às rotinas', async () => {
    service.contratosExcluidos.and.returnValue(of([excluido(1, { correcoesPendentes: ['C12-177'] })]));
    alert.confirmWithInput.and.resolveTo({ isConfirmed: false } as any);
    await c.consultar(); await c.registrar(c.contratos[0]);
    expect(alert.confirmWithInput.calls.mostRecent().args[0]).toContain('depois destas correções: C12-177');
  });

  it('valida o tamanho como o servidor: sem espaços sobrando, de 10 a 254', () => {
    expect(c.validar('  123456789  ')).toContain('agora: 9'); expect(c.validar('a          b')).toContain('agora: 3');
    expect(c.validar('1234567890')).toBeNull(); expect(c.validar('x'.repeat(254))).toBeNull(); expect(c.validar('x'.repeat(255))).toContain('255');
  });

  describe('correções feitas à mão no SAP', () => {
    const divergente = (extra: Partial<ContratoExcluido> = {}) => excluido(1, { correcoesPendentes: ['C2-1', 'C2-2', 'C3-9'],
      correcoesDivergentes: ['C2-1', 'C2-2'], documentosPulados: 7, ...extra });
    const caixas = () => Array.from(linha(1).querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
    const abrir = async (item: ContratoExcluido) => { service.contratosExcluidos.and.returnValue(of([item])); await c.consultar(); };

    it('uma caixa por correção divergente, nenhuma marcada; mostra quantos documentos estão sendo pulados', async () => {
      await abrir(divergente());
      expect(caixas().map(x => x.checked)).toEqual([false, false]);
      expect(Array.from(linha(1).querySelectorAll('label')).map(l => l.textContent)).toEqual(['C2-1', 'C2-2']);
      expect(linha(1).querySelectorAll('td')[3].textContent).toBe('7');
    });

    it('envia só as marcadas, com limite de 200, e avisa o que ainda falta', async () => {
      const aceitou = jasmine.createSpy('aceitou'); c.aceitou.subscribe(aceitou);
      await abrir(divergente());
      caixas()[1].click();
      gravara(divergente({ decisao: decisao(1), correcoesPendentes: ['C2-1', 'C3-9'], correcoesDivergentes: ['C2-1'] }));
      await c.registrar(c.contratos[0]);
      const [texto, , opcoes] = alert.confirmWithInput.calls.mostRecent().args;
      expect(texto).toContain('feitas à mão no SAP: C2-2.'); expect(texto).toContain('depois destas correções: C2-1, C3-9.');
      expect(texto).toContain('Não há como desfazer'); expect(texto).toContain('CPF e CNPJ são mascarados');
      expect((opcoes!.inputAttributes as any).maxlength).toBe('200');
      expect((opcoes!.inputValidator as any)('x'.repeat(200))).toBeNull(); expect((opcoes!.inputValidator as any)('x'.repeat(201))).toContain('10 a 200');
      expect(service.liberarContrato).toHaveBeenCalledOnceWith(1, 'Sobra devolvida ao cliente', ['C2-2']);
      expect(aceitou).toHaveBeenCalledTimes(1);
      expect(linha(1).querySelector('.alert-success')!.textContent).toContain('C2-2');
      expect(caixas().map(x => x.checked)).toEqual([false]);
    });

    it('com a decisão já gravada o botão continua, mas pede ao menos uma marcada', async () => {
      await abrir(divergente({ decisao: decisao(1) }));
      const botao = linha(1).querySelector<HTMLButtonElement>('button')!;
      expect(botao.textContent).toContain('Aceitar correções marcadas'); expect(botao.disabled).toBeFalse();
      await c.registrar(c.contratos[0]);
      expect(alert.confirmWithInput).not.toHaveBeenCalled(); expect(linha(1).querySelector('.alert-warning')!.textContent).toContain('Marque as correções');
      caixas()[0].click();
      gravara(excluido(1, { decisao: decisao(1), liberado: true }));
      await c.registrar(c.contratos[0]);
      expect(service.liberarContrato).toHaveBeenCalledOnceWith(1, 'Sobra devolvida ao cliente', ['C2-1']);
      expect(linha(1).textContent).toContain('Liberado'); expect(linha(1).querySelector('button')).toBeNull();
    });

    it('sem decisão e sem marcar, quem decide é o servidor; a recusa aparece e o que foi marcado depois não se perde', async () => {
      const aceitou = jasmine.createSpy('aceitou'); c.aceitou.subscribe(aceitou);
      await abrir(divergente());
      service.liberarContrato.and.returnValue(throwError(() => ({ status: 400, error: { message: 'Confirme quais: C2-1, C2-2' } })));
      await c.registrar(c.contratos[0]);
      expect(service.liberarContrato).toHaveBeenCalledOnceWith(1, 'Sobra devolvida ao cliente', []);
      expect(linha(1).querySelector('.alert-danger')!.textContent).toContain('Confirme quais: C2-1, C2-2');
      caixas()[0].click(); await c.registrar(c.contratos[0]);
      expect(caixas().map(x => x.checked)).toEqual([true, false]); expect(aceitou).not.toHaveBeenCalled();
    });

    it('consultar de novo desmarca tudo', async () => {
      await abrir(divergente()); caixas()[0].click();
      expect(caixas().map(x => x.checked)).toEqual([true, false]);
      await c.consultar();
      expect(caixas().map(x => x.checked)).toEqual([false, false]);
    });

    it('liberado sem decisão: não quebra nem oferece o botão', async () => {
      await abrir(excluido(1, { liberado: true }));
      expect(linha(1).querySelector('.badge')!.textContent).toBe('Liberado'); expect(linha(1).querySelector('button')).toBeNull();
      await c.registrar(c.contratos[0]); expect(alert.confirmWithInput).not.toHaveBeenCalled();
    });
  });

  it('mostra que está consultando enquanto o SAP não responde', async () => {
    const resposta = new Subject<ContratoExcluido[]>();
    service.contratosExcluidos.and.returnValue(resposta);
    const consulta = c.consultar(); fixture.detectChanges();
    const botao = fixture.nativeElement.querySelector('button');
    expect(botao.textContent).toContain('Consultando o SAP...'); expect(botao.disabled).toBeTrue();
    resposta.next([]); await consulta; fixture.detectChanges();
    expect(botao.disabled).toBeFalse();
  });

  const erros: [string, any, string, string][] = [
    ['409 sem código (contrato em uso)', { status: 409, error: { message: 'Contrato ocupado' } }, 'alert-warning', 'Contrato ocupado. Aguarde alguns segundos e consulte de novo.'],
    ['400', { status: 400, error: { message: 'Fora da lista' } }, 'alert-danger', 'Fora da lista'],
    ['500 com texto técnico', { status: 500, error: { message: 'java.lang.X' } }, 'alert-warning', 'Não foi possível confirmar'],
    ['sem resposta', { status: 0 }, 'alert-warning', 'Consulte de novo; se ela não aparecer, registre outra vez'],
  ];
  for (const [caso, erro, classe, mensagem] of erros) {
    it(`${caso}: explica, mantém o botão e devolve o texto digitado na nova tentativa`, async () => {
      service.liberarContrato.and.returnValue(throwError(() => erro));
      await c.consultar(); await c.registrar(c.contratos[0]);
      const aviso = linha(1).querySelector('.alert')!;
      expect(aviso.classList).toContain(classe); expect(aviso.textContent).toContain(mensagem);
      expect(linha(1).querySelector<HTMLButtonElement>('button')!.disabled).toBeFalse();
      await c.registrar(c.contratos[0]);
      expect(alert.confirmWithInput.calls.mostRecent().args[2]!.inputValue).toBe('Sobra devolvida ao cliente');
    });
  }

  const falhas: [string, Partial<OperacaoContrato>, string, string][] = [
    ['NADA_GRAVADO', { codigo: 'NADA_GRAVADO', mensagem: 'O SAP recusou o registro' }, 'alert-danger', 'O SAP recusou o registro'],
    ['RESULTADO_INCERTO', { codigo: 'RESULTADO_INCERTO', mensagem: 'Consulte a lista antes' }, 'alert-warning', 'Consulte a lista antes'],
    ['FILA_CHEIA', { codigo: 'FILA_CHEIA', mensagem: 'Fila de operações cheia; tente novamente em instantes' }, 'alert-warning', 'Fila de operações cheia'],
    ['sem código', { mensagem: 'Confirme quais: C2-1' }, 'alert-danger', 'Confirme quais: C2-1'],
    ['RESULTADO_DESCONHECIDO, com qualquer texto', { codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Falhou (java.net.X).' }, 'alert-warning', 'se ela não aparecer, registre outra vez'],
    ['sem código, resultado desconhecido', { mensagem: 'Resultado desconhecido (java.net.X).' }, 'alert-warning', 'se ela não aparecer, registre outra vez'],
  ];
  for (const [caso, extra, classe, mensagem] of falhas) {
    it(`registro terminou em erro, ${caso}: explica, não relê a lista e guarda o texto`, async () => {
      await c.consultar(); gravara(excluido(1)); service.aguardarDecisao.and.returnValue(of(operacao({ situacao: 'ERRO', ...extra })));
      await c.registrar(c.contratos[0]);
      const aviso = linha(1).querySelector('.alert')!;
      expect(aviso.classList).toContain(classe); expect(aviso.textContent).toContain(mensagem); expect(aviso.textContent).not.toContain('java');
      expect(service.contratosExcluidos).toHaveBeenCalledTimes(1);
      expect(linha(1).querySelector<HTMLButtonElement>('button')!.disabled).toBeFalse();
      await c.registrar(c.contratos[0]);
      expect(alert.confirmWithInput.calls.mostRecent().args[2]!.inputValue).toBe('Sobra devolvida ao cliente');
    });
  }

  it('perder o acompanhamento, mesmo com 404, é resultado incerto, não recusa', async () => {
    await c.consultar(); gravara(excluido(1));
    service.aguardarDecisao.and.returnValue(throwError(() => ({ status: 404, error: { message: 'Operação não encontrada' } })));
    await c.registrar(c.contratos[0]);
    expect(linha(1).querySelector('.alert-warning')!.textContent).toContain('Não foi possível confirmar'); expect(c.ocupado).toBeFalse();
  });

  it('lista: erro aparece e a consulta pode ser repetida; vazia diz que não há', async () => {
    service.contratosExcluidos.and.returnValue(throwError(() => ({ status: 500 })));
    await c.consultar(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.alert-danger').textContent).toContain('Não foi possível consultar');
    service.contratosExcluidos.and.returnValue(of([]));
    await c.consultar(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Não há contratos excluídos'); expect(c.erro).toBe('');
  });

  it('SAP lento (EM_ANDAMENTO): avisa sem tratar como falha, mantém a lista anterior e consulta de novo pelo botão', async () => {
    const lento = throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO', message: 'A consulta está demorando' } }));
    const aviso = () => { fixture.detectChanges(); return fixture.nativeElement.querySelector('.alert-warning') as HTMLElement; };
    service.contratosExcluidos.and.returnValue(lento);
    await c.consultar();
    expect(aviso().textContent).toContain('A consulta está demorando'); expect(aviso().textContent).not.toContain('consulta anterior');
    expect(fixture.nativeElement.querySelector('.alert-danger')).toBeNull(); expect(c.ocupado).toBeFalse();
    service.contratosExcluidos.and.returnValue(of([excluido(1)]));
    aviso().querySelector('button')!.click(); await fixture.whenStable();
    expect(aviso()).toBeNull(); expect(linhas().length).toBe(1);
    service.contratosExcluidos.and.returnValue(lento);
    await c.consultar();
    expect(aviso().textContent).toContain('consulta anterior'); expect(linhas().length).toBe(1);
  });

  it('correção aplicada atualiza a lista só se ela já foi consultada', async () => {
    const muda = () => c.ngOnChanges({ atualizacao: new SimpleChange(0, 1, false) });
    muda(); expect(service.contratosExcluidos).not.toHaveBeenCalled();
    await c.consultar(); muda();
    expect(service.contratosExcluidos).toHaveBeenCalledTimes(2);
  });

  it('serviço: usa as rotas e o corpo do contrato', async () => {
    const http = jasmine.createSpyObj<HttpClient>('HttpClient', ['get', 'post']);
    const real = new CorrecaoPendenciaService({ getHost: () => '/back' } as any, http);
    real.contratosExcluidos(); real.liberarContrato(131, 'Texto da decisão');
    expect(http.get.calls.mostRecent().args[0]).toBe('/back/correcao-pendencias/contratos-excluidos');
    expect(http.post.calls.mostRecent().args.slice(0, 2)).toEqual(['/back/correcao-pendencias/contratos-excluidos/131/liberar', { motivo: 'Texto da decisão' }]);
    real.liberarContrato(131, 'Texto da decisão', ['C2-65175']);
    expect(http.post.calls.mostRecent().args[1]).toEqual({ motivo: 'Texto da decisão', resolvidasAMao: ['C2-65175'] });
    http.get.and.returnValues(of(operacao({ situacao: 'EXECUTANDO' })), of(operacao()));
    expect((await firstValueFrom(real.aguardarDecisao(131, 'DECISAO_CONTRATO:131:ab', 1))).situacao).toBe('CONCLUIDO');
    expect(http.get.calls.mostRecent().args[0]).toBe('/back/correcao-pendencias/contratos-excluidos/131/operacoes/DECISAO_CONTRATO%3A131%3Aab');
  });
});
