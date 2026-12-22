import { VendaFuturaSingleComponent } from './single.component';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';
import { BoletoVf } from '../../../service/DownPaymentService';
import { of, throwError, Subject } from 'rxjs';

/**
 * Status do boleto na aba do contrato. Casos reais do HOMOLOG: 172 (pago e devolvido),
 * 391 (devolucao cancelada = aberto), 138 boleto 5532 (adiantamento de reconhecimento de
 * devolucao, fechado por reconciliacao sem recebimento) e 415 (pagamento parcial = aberto).
 */
describe('VendaFuturaSingleComponent - status do boleto', () => {
  // Os metodos nao usam estado do componente: sem DI.
  const c = Object.create(VendaFuturaSingleComponent.prototype) as VendaFuturaSingleComponent;
  const boleto = (b: Partial<BoletoVf>) => b as BoletoVf;

  it('devolvido vence qualquer outro status', () => {
    const b = boleto({ DocStatus: 'C', Devolucao: '302859', Recebimento: '1' });
    expect(c.statusBoletoLabel(b)).toBe('Cancelado (devolvido)');
    expect(c.statusBoletoClass(b)).toBe('badge-danger');
  });

  it('aberto, mesmo com recebimento parcial', () => {
    const b = boleto({ DocStatus: 'O', Recebimento: '89294' });
    expect(c.statusBoletoLabel(b)).toBe('Aberto');
    expect(c.statusBoletoClass(b)).toBe('badge-warning');
  });

  it('fechado com recebimento e pago', () => {
    const b = boleto({ DocStatus: 'C', Recebimento: '80063' });
    expect(c.statusBoletoLabel(b)).toBe('Pago');
    expect(c.statusBoletoClass(b)).toBe('badge-success');
  });

  it('fechado sem recebimento nem devolucao nao e pago', () => {
    const b = boleto({ DocStatus: 'C' });
    expect(c.statusBoletoLabel(b)).toBe('Fechado');
    expect(c.statusBoletoClass(b)).toBe('badge-secondary');
  });

  describe('com StatusPagamento do backend', () => {
    const casos: [BoletoVf['StatusPagamento'], string, string][] = [
      ['DEVOLVIDO', 'Devolvido', 'badge-danger'],
      ['CREDITO_DEVOLUCAO', 'Crédito de devolução', 'badge-primary'],
      ['PAGO', 'Pago', 'badge-success'],
      ['PARCIAL', 'Parcialmente pago', 'badge-info'],
      ['ABERTO', 'Aberto', 'badge-warning'],
    ];
    casos.forEach(([status, label, cls]) => {
      it(status + ' -> ' + label, () => {
        // DocStatus 'O' + Recebimento provam que StatusPagamento tem precedencia sobre o legado
        const b = boleto({ StatusPagamento: status, DocStatus: 'O', Recebimento: '1' });
        expect(c.statusBoletoLabel(b)).toBe(label);
        expect(c.statusBoletoClass(b)).toBe(cls);
      });
    });

    it('CREDITO_DEVOLUCAO (boleto fechado) nao oferece geracao de PIX', () => {
      const cc = Object.create(VendaFuturaSingleComponent.prototype) as VendaFuturaSingleComponent;
      cc.boletos = [boleto({ StatusPagamento: 'CREDITO_DEVOLUCAO', DocStatus: 'C' })];
      expect(cc.podeGerarPix).toBe(false);
    });

    it('CREDITO_DEVOLUCAO esconde PIX antigo; aberto com PIX continua exibindo', () => {
      expect(c.possuiPix(boleto({ StatusPagamento: 'CREDITO_DEVOLUCAO', U_pix_reference: 'ref' }))).toBe(false);
      expect(c.possuiPix(boleto({ StatusPagamento: 'ABERTO', DocStatus: 'O', U_pix_reference: 'ref' }))).toBe(true);
    });

    it('null cai no comportamento legado', () => {
      const b = boleto({ StatusPagamento: null, DocStatus: 'O', Recebimento: '1' });
      expect(c.statusBoletoLabel(b)).toBe('Aberto');
      expect(c.statusBoletoClass(b)).toBe('badge-warning');
    });
  });
});

describe('VendaFuturaSingleComponent - previa de emissao', () => {
  it('mostra o valor considerado dos devolvidos e permite cancelar', async () => {
    const component = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const confirm = jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false });
    const emitir = jasmine.createSpy('emitirBoletos');
    component.alertService = { confirm };
    component.vendaFuturaService = {
      previaAdiantamentos: () => of({ total: 100, saldo: 80, adiantamentos: [
        { docNum: 2, docEntry: 3, classe: 'DEVOLVIDO', valor: 50, valorConsiderado: 20 }
      ] }),
      emitirBoletos: emitir,
    };
    component.selected = { DocEntry: 1 };

    component.confirmEmitirBoletos();
    await Promise.resolve();

    expect(confirm).toHaveBeenCalled();
    expect(confirm.calls.mostRecent().args[0]).toContain('DEVOLVIDO');
    expect(confirm.calls.mostRecent().args[0]).toContain('considerado');
    expect(emitir).not.toHaveBeenCalled();
    expect(component.loadingCriaBoletos).toBeFalse();
  });
});

describe('VendaFuturaSingleComponent - tolerância da emissão', () => {
  for (const saldo of [0.01, 0.05, 0.10]) {
    it(`absorve o saldo de ${saldo} sem emitir`, () => {
      const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
      c.selected = { DocEntry: 1 };
      c.alertService = { info: jasmine.createSpy('info'), confirm: jasmine.createSpy('confirm') };
      c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo, adiantamentos: [] }), emitirBoletos: jasmine.createSpy('emitir') };
      c.confirmEmitirBoletos();
      expect(c.alertService.info.calls.mostRecent().args[0]).toContain('será absorvido');
      expect(c.alertService.confirm).not.toHaveBeenCalled();
      expect(c.vendaFuturaService.emitirBoletos).not.toHaveBeenCalled();
    });
  }
  it('absorve o saldo mesmo quando a prévia também devolve um bloqueio', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 };
    c.alertService = { info: jasmine.createSpy('info'), error: jasmine.createSpy('error'), confirm: jasmine.createSpy('confirm') };
    c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo: 0.05, adiantamentos: [], bloqueio: 'A emissao pode estar incompleta.' }) };
    c.confirmEmitirBoletos();
    expect(c.alertService.info.calls.mostRecent().args[0]).toContain('será absorvido');
    expect(c.alertService.error).not.toHaveBeenCalled();
    expect(c.loadingCriaBoletos).toBeFalse();
  });
  it('oferece confirmação acima da tolerância', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 };
    c.alertService = { info: jasmine.createSpy('info'), confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false }) };
    c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo: 0.11, adiantamentos: [] }) };
    c.confirmEmitirBoletos();
    expect(c.alertService.confirm).toHaveBeenCalled();
    expect(c.alertService.info).not.toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - emissão interrompida', () => {
  const montar = (extra: any) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 };
    c.alertService = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false }), error: jasmine.createSpy('error') };
    c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 300, saldo: 200, bloqueio: null, adiantamentos: [], ...extra }) };
    c.confirmEmitirBoletos();
    return c.alertService.confirm.calls.mostRecent().args;
  };
  it('mostra só as parcelas que faltam e o que será mantido', () => {
    const [texto, botao] = montar({ retomada: true, parcelas: [{ vencimento: '2027-02-10', valor: 100 }, { vencimento: [2027, 3, 10], valor: 100 }] });
    expect(texto).toContain('já gerados serão mantidos');
    expect(texto).toContain('10/02/2027'); expect(texto).toContain('10/03/2027');
    expect(botao).toBe('Gerar parcelas restantes');
  });
  it('API sem os campos novos mantém o texto de hoje', () => {
    const [texto, botao] = montar({});
    expect(texto).not.toContain('interrompida'); expect(texto).not.toContain('undefined');
    expect(botao).toBe('Gerar adiantamentos');
  });
});

describe('VendaFuturaSingleComponent - saldo conferido', () => {
  it('sends the exact balance confirmed in the preview', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const emitir = jasmine.createSpy('emitir').and.returnValue(of({ id: 'op', situacao: 'CONCLUIDO' }));
    c.selected = { DocEntry: 7 }; c.ngOnInit = () => {};
    c.alertService = { confirm: () => Promise.resolve({ isConfirmed: true }), info: () => {} };
    c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo: 73.45, adiantamentos: [] }), iniciarEmissao: emitir };
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(emitir).toHaveBeenCalledWith(7, jasmine.objectContaining({ valorConferido: 73.45, chave: jasmine.any(String) }));
  });
});

describe('VendaFuturaSingleComponent - avisos da prévia', () => {
  for (const saldo of [0, 80]) {
    it(`shows pending boleto warnings when saldo is ${saldo}`, () => {
      const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
      c.selected = { DocEntry: 1 };
      c.alertService = { info: jasmine.createSpy('info'), confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false }) };
      c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo, adiantamentos: [], avisos: ['Boleto pendente 90'] }) };
      c.confirmEmitirBoletos();
      expect((saldo ? c.alertService.confirm : c.alertService.info).calls.mostRecent().args[0]).toContain('Boleto pendente 90');
    });
  }
});

describe('VendaFuturaSingleComponent - bloqueio da prévia', () => {
  it('shows a server refusal without asking for issuance confirmation', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 };
    c.alertService = { error: jasmine.createSpy('error'), confirm: jasmine.createSpy('confirm') };
    c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo: 80, adiantamentos: [], bloqueio: 'Peça ao administrador para equalizar.' }) };
    c.confirmEmitirBoletos();
    expect(c.alertService.error).toHaveBeenCalledWith('Peça ao administrador para equalizar.');
    expect(c.alertService.confirm).not.toHaveBeenCalled();
    expect(c.loadingCriaBoletos).toBeFalse();
  });
});

describe('VendaFuturaSingleComponent - aviso da emissao', () => {
  function montar(resultado: any) {
    const component = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const alertas = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: true }),
      info: jasmine.createSpy('info'), error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') };
    component.alertService = alertas;
    component.vendaFuturaService = {
      previaAdiantamentos: () => of({ total: 100, saldo: 80, adiantamentos: [] }),
      iniciarEmissao: () => of({ id: 'op', situacao: 'CONCLUIDO', ...resultado }),
    };
    component.ngOnInit = () => {};
    component.selected = { DocEntry: 1 };
    return { component, alertas };
  }

  it('mostra a pendencia do BankPlus devolvida pela emissao', async () => {
    const { component, alertas } = montar({ avisos: ['Adiantamento Nº 90 gerado, mas o boleto nao foi registrado'] });
    component.confirmEmitirBoletos();
    await Promise.resolve(); await Promise.resolve();
    expect(alertas.atencao).toHaveBeenCalled();
    expect(alertas.atencao.calls.mostRecent().args[0]).toContain('Nº 90');
    expect(alertas.info).not.toHaveBeenCalled();
  });

  it('sem aviso mostra sucesso', async () => {
    const { component, alertas } = montar({ avisos: [] });
    component.confirmEmitirBoletos();
    await Promise.resolve(); await Promise.resolve();
    expect(alertas.info).toHaveBeenCalledWith('Adiantamentos gerados com sucesso.');
    expect(alertas.error).not.toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - emissão assíncrona', () => {
  const chave = 'emissao-adiantamentos:77';
  let c: any, service: any, alerts: any;
  beforeEach(() => {
    localStorage.removeItem(chave);
    service = { previaAdiantamentos: jasmine.createSpy().and.returnValue(of({ total: 100, saldo: 80, adiantamentos: [] })),
      iniciarEmissao: jasmine.createSpy().and.returnValue(of({ id: 'op', situacao: 'PENDENTE' })),
      aguardarEmissao: jasmine.createSpy().and.returnValue(of({ id: 'op', situacao: 'CONCLUIDO', avisos: [] })),
      emitirBoletos: jasmine.createSpy().and.returnValue(of({ avisos: [] })) };
    alerts = { confirm: jasmine.createSpy().and.resolveTo({ isConfirmed: true }), info: jasmine.createSpy(), error: jasmine.createSpy(),
      atencao: jasmine.createSpy() };
    c = Object.create(VendaFuturaSingleComponent.prototype); c.selected = { DocEntry: 77 };
    c.vendaFuturaService = service; c.alertService = alerts; c.recarregar = jasmine.createSpy();
  });
  afterEach(() => localStorage.removeItem(chave));
  it('posts a fresh key and polls to completion', async () => {
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.iniciarEmissao).toHaveBeenCalledWith(77, jasmine.objectContaining({ valorConferido: 80, chave: jasmine.any(String) }));
    expect(service.aguardarEmissao).toHaveBeenCalled();
    expect(localStorage.getItem(chave)).toBeNull(); expect(c.recarregar).toHaveBeenCalled();
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.iniciarEmissao.calls.argsFor(0)[1].chave).not.toBe(service.iniciarEmissao.calls.argsFor(1)[1].chave);
  });
  it('reuses the saved key and balance after an unknown response and reopening', async () => {
    service.iniciarEmissao.and.returnValues(throwError(() => ({ status: 0 })), of({ id: 'op', situacao: 'CONCLUIDO' }));
    c.confirmEmitirBoletos(); await Promise.resolve();
    const saved = JSON.parse(localStorage.getItem(chave)!);
    expect(c.temEmissaoPendente).toBeTrue();
    const reopened: any = Object.create(VendaFuturaSingleComponent.prototype);
    reopened.selected = { DocEntry: 77, U_status: 'concluido' }; reopened.vendaFuturaService = service;
    reopened.alertService = alerts; reopened.recarregar = jasmine.createSpy();
    reopened.confirmEmitirBoletos();
    expect(service.iniciarEmissao.calls.mostRecent().args[1]).toEqual({ chave: saved.chave, valorConferido: 80 });
    expect(service.previaAdiantamentos).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(chave)).toBeNull();
  });
  it('retries an earlier saved alias with exactly the same request body', () => {
    localStorage.setItem(chave, JSON.stringify({ chave: 'legacy-key', saldoConfirmado: 80, tentativas: 1 }));
    c.confirmEmitirBoletos();
    expect(service.iniciarEmissao).toHaveBeenCalledWith(77, { chave: 'legacy-key', saldoConfirmado: 80 });
  });
  it('keeps pending on null result, error operation and polling failure', async () => {
    service.iniciarEmissao.and.returnValues(of(null), of({ id: 'op', situacao: 'ERRO', mensagem: 'Retome' }), of({ id: 'op', situacao: 'PENDENTE' }));
    service.aguardarEmissao.and.returnValue(throwError(() => new Error('timeout')));
    c.confirmEmitirBoletos(); await Promise.resolve();
    const saved = JSON.parse(localStorage.getItem(chave)!);
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(JSON.parse(localStorage.getItem(chave)!).chave).toBe(saved.chave);
    expect(service.emitirBoletos).not.toHaveBeenCalled(); expect(c.temEmissaoPendente).toBeTrue();
  });
  it('falls back to GET only after the first POST returns 404', async () => {
    service.iniciarEmissao.and.returnValue(throwError(() => ({ status: 404 })));
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.emitirBoletos).toHaveBeenCalledWith(77, 80);
    expect(localStorage.getItem(chave)).toBeNull();
  });
  it('never repeats an ambiguous legacy GET or falls back after a prior unknown POST', async () => {
    service.iniciarEmissao.and.returnValue(throwError(() => ({ status: 404 })));
    service.emitirBoletos.and.returnValue(of(null));
    c.confirmEmitirBoletos(); await Promise.resolve();
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.emitirBoletos).toHaveBeenCalledTimes(1); expect(c.temEmissaoPendente).toBeTrue();
    alerts.confirm.and.resolveTo({ isConfirmed: true });
    localStorage.removeItem(chave); service.iniciarEmissao.calls.reset(); service.emitirBoletos.calls.reset();
    service.iniciarEmissao.and.returnValues(throwError(() => ({ status: 0 })), throwError(() => ({ status: 404 })));
    c.confirmEmitirBoletos(); await Promise.resolve();
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.emitirBoletos).not.toHaveBeenCalled(); expect(c.temEmissaoPendente).toBeTrue();
  });
  it('fails closed when saved state is malformed, unless the user discards it', async () => {
    localStorage.setItem(chave, '');
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.previaAdiantamentos).not.toHaveBeenCalled();
    expect(service.iniciarEmissao).not.toHaveBeenCalled();
    expect(alerts.confirm.calls.mostRecent().args[1]).toBe('Já conferi, descartar');
    expect(c.temEmissaoPendente).toBeTrue();
    alerts.confirm.and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false }));
    c.confirmEmitirBoletos(); await Promise.resolve(); await Promise.resolve();
    expect(service.previaAdiantamentos).toHaveBeenCalledTimes(1);
    expect(c.temEmissaoPendente).toBeFalse();
  });
  for (const codigo of ['NADA_GRAVADO', 'PREVIA_DIVERGENTE']) {
    it(`${codigo}: drops the saved key and opens a fresh preview`, async () => {
      service.aguardarEmissao.and.returnValue(of({ id: 'op', situacao: 'ERRO', codigo, mensagem: 'O saldo do contrato mudou.', documentos: [] }));
      alerts.confirm.and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false }));
      service.previaAdiantamentos.and.returnValues(of({ total: 100, saldo: 80, adiantamentos: [] }), of({ total: 100, saldo: 60, adiantamentos: [] }));
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(alerts.error).toHaveBeenCalledWith('O saldo do contrato mudou.');
      expect(c.temEmissaoPendente).toBeFalse();
      await Promise.resolve(); await Promise.resolve();
      expect(service.previaAdiantamentos).toHaveBeenCalledTimes(2);
      expect(alerts.confirm.calls.mostRecent().args[0]).toContain('60,00');
      expect(service.iniciarEmissao).toHaveBeenCalledTimes(1);
      expect(c.recarregar).toHaveBeenCalled(); expect(c.loadingCriaBoletos).toBeFalse();
    });
  }
  it('GRAVADO_PARCIAL: drops the key, reloads and lists what was created, without issuing again', async () => {
    service.aguardarEmissao.and.returnValue(of({ id: 'op', situacao: 'ERRO', codigo: 'GRAVADO_PARCIAL', mensagem: 'Parcela 2 falhou.',
      documentos: [{ tipo: 'ADIANTAMENTO', docEntry: 9, docNum: 90 }] }));
    c.confirmEmitirBoletos(); await Promise.resolve();
    const texto = alerts.atencao.calls.mostRecent().args[0];
    expect(texto).toContain('Parcela 2 falhou.'); expect(texto).toContain('Nº 90 (DocEntry 9)');
    expect(c.temEmissaoPendente).toBeFalse(); expect(c.recarregar).toHaveBeenCalled();
    expect(service.iniciarEmissao).toHaveBeenCalledTimes(1); expect(service.previaAdiantamentos).toHaveBeenCalledTimes(1);
  });
  it('error without a code: keeps the key first and only offers to discard after a failed retry', async () => {
    service.aguardarEmissao.and.returnValue(of({ id: 'op', situacao: 'ERRO', mensagem: 'Resultado desconhecido.', documentos: [] }));
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(c.temEmissaoPendente).toBeTrue(); expect(alerts.confirm).toHaveBeenCalledTimes(1);
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.iniciarEmissao.calls.argsFor(0)).toEqual(service.iniciarEmissao.calls.argsFor(1));
    expect(alerts.confirm.calls.mostRecent().args[0]).toContain('Resultado desconhecido.');
    expect(c.temEmissaoPendente).toBeTrue();
  });
  for (const status of [400, 409]) {
    it(`HTTP ${status} on the first POST: nothing started, so a fresh preview opens`, async () => {
      service.iniciarEmissao.and.returnValue(throwError(() => ({ status, error: { mensagem: 'Contrato em uso.' } })));
      alerts.confirm.and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false }));
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(alerts.error).toHaveBeenCalledWith('Contrato em uso.');
      expect(c.temEmissaoPendente).toBeFalse();
      await Promise.resolve(); await Promise.resolve();
      expect(service.previaAdiantamentos).toHaveBeenCalledTimes(2);
    });
  }
  it('HTTP 403 on the first POST: releases the key without reopening the preview', async () => {
    service.iniciarEmissao.and.returnValue(throwError(() => ({ status: 403, error: { mensagem: 'Sem acesso à filial.' } })));
    c.confirmEmitirBoletos(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(alerts.error).toHaveBeenCalledWith('Sem acesso à filial.');
    expect(c.temEmissaoPendente).toBeFalse(); expect(service.previaAdiantamentos).toHaveBeenCalledTimes(1);
  });
  for (const err of [{ status: 0 }, { status: 500 }, { status: 503, error: { mensagem: 'Indisponível' } }, { status: 409, error: { codigo: 'RESULTADO_INCERTO' } }]) {
    it(`uncertain answer ${JSON.stringify(err)} keeps the key`, async () => {
      service.iniciarEmissao.and.returnValue(throwError(() => err));
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(c.temEmissaoPendente).toBeTrue(); expect(alerts.confirm).toHaveBeenCalledTimes(1);
    });
  }
  it('a refused retry says nothing about the earlier attempt: 409 keeps the key, 403 only offers to discard', async () => {
    localStorage.setItem(chave, JSON.stringify({ chave: 'saved-key', valorConferido: 80, tentativas: 1 }));
    service.iniciarEmissao.and.returnValues(throwError(() => ({ status: 409 })), throwError(() => ({ status: 403 })));
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(alerts.confirm).not.toHaveBeenCalled(); expect(c.temEmissaoPendente).toBeTrue();
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(alerts.confirm).toHaveBeenCalledTimes(1); expect(c.temEmissaoPendente).toBeTrue();
  });
  it('legacy issuance without a known result can be discarded after checking', async () => {
    localStorage.setItem(chave, JSON.stringify({ chave: 'legacy-key', valorConferido: 80, tentativas: 1, legado: true }));
    alerts.confirm.and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false }));
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.iniciarEmissao).not.toHaveBeenCalled();
    expect(service.previaAdiantamentos).toHaveBeenCalledTimes(1);
    expect(c.temEmissaoPendente).toBeFalse();
  });
  it('does not call the server if persistence fails', async () => {
    spyOn(localStorage, 'setItem').and.throwError('storage full');
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.iniciarEmissao).not.toHaveBeenCalled(); expect(alerts.error).toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - vincular adiantamento', () => {
  it('menu so aparece para admin ou vf_adiantamento', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const comPapeis = (papeis: string[]) => ({ hasRole: (r: string) => papeis.includes(r) });
    c.authService = comPapeis(['vendedor']);
    expect(c.podeGerirAdiantamentos).toBe(false);
    c.authService = comPapeis(['vf_adiantamento']);
    expect(c.podeGerirAdiantamentos).toBe(true);
    c.authService = comPapeis(['admin']);
    expect(c.podeGerirAdiantamentos).toBe(true);
  });
});

describe('VendaFuturaSingleComponent - devolver adiantamento', () => {
  const boleto = (b: Partial<BoletoVf>) => ({ DocEntry: 3, DocNum: 30, DocStatus: 'O', StatusPagamento: 'ABERTO', PaidToDate: 0, ...b }) as BoletoVf;

  const montar = () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 };
    c.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'info', 'error']);
    c.alertService.info.and.resolveTo({});
    c.alertService.error.and.resolveTo({});
    c.adiantamentoContratoService = jasmine.createSpyObj('AdiantamentoContratoService', ['devolver', 'aguardar']);
    c.carregarBoletos = jasmine.createSpy('carregarBoletos');
    return c;
  };

  it('so oferece em adiantamento aberto sem recebimento, uma vez por DocEntry', () => {
    const c = montar();
    c.boletos = [boleto({}), boleto({}), boleto({ DocEntry: 4 })];
    expect(c.podeDevolverAdiantamento(c.boletos[0], 0)).toBe(true);
    expect(c.podeDevolverAdiantamento(c.boletos[1], 1)).toBe(false);
    expect(c.podeDevolverAdiantamento(c.boletos[2], 2)).toBe(true);
    expect(c.podeDevolverAdiantamento(boleto({ StatusPagamento: 'PARCIAL' }), 0)).toBe(false);
    expect(c.podeDevolverAdiantamento(boleto({ PaidToDate: 10 }), 0)).toBe(false);
    expect(c.podeDevolverAdiantamento(boleto({ DocStatus: 'C' }), 0)).toBe(false);
  });

  it('confirma, acompanha a operacao e recarrega', async () => {
    const c = montar();
    c.alertService.confirm.and.resolveTo({ isConfirmed: true });
    c.adiantamentoContratoService.devolver.and.returnValue(of({ id: 'd', situacao: 'PENDENTE', documentos: [] }));
    c.adiantamentoContratoService.aguardar.and.returnValue(of({ id: 'd', situacao: 'CONCLUIDO',
      documentos: [{ tipo: 'DEVOLUCAO', docEntry: 90, docNum: 900 }] }));
    c.devolverAdiantamento(boleto({}));
    await Promise.resolve(); await Promise.resolve();
    expect(c.adiantamentoContratoService.devolver).toHaveBeenCalledWith(1, 3);
    expect(c.alertService.info.calls.mostRecent().args[0]).toContain('Nº 900 (DocEntry 90)');
    expect(c.carregarBoletos).toHaveBeenCalled();
    expect(c.devolvendoAdiantamento).toBeNull();
  });

  it('erro mostra a mensagem do backend; cancelar nao envia', async () => {
    const c = montar();
    c.alertService.confirm.and.resolveTo({ isConfirmed: true });
    c.adiantamentoContratoService.devolver.and.returnValue(of({ id: 'd', situacao: 'ERRO', mensagem: 'PIX ainda valido', documentos: [] }));
    c.devolverAdiantamento(boleto({}));
    await Promise.resolve(); await Promise.resolve();
    expect(c.alertService.error).toHaveBeenCalledWith('PIX ainda valido');

    const d = montar();
    d.alertService.confirm.and.resolveTo({ isConfirmed: false });
    d.devolverAdiantamento(boleto({}));
    await Promise.resolve(); await Promise.resolve();
    expect(d.adiantamentoContratoService.devolver).not.toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - acoes conforme o status do contrato', () => {
  const novo = (status: string) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = Object.assign(new VendaFutura(), { DocEntry: 627, U_status: status });
    c.loadingEntregas = false;
    c.alertService = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false }) };
    c.vendaFuturaService = { previaAdiantamentos: jasmine.createSpy('previa').and.returnValue(of({ total: 0, saldo: 0, adiantamentos: [] })) };
    return c;
  };

  ['concluido', 'cancelado'].forEach(status => {
    it(`${status}: cancelar e gerar adiantamentos ficam bloqueados, com motivo`, () => {
      const c = novo(status);
      expect(c.contratoEncerrado).toBe(true);
      expect(c.motivoBloqueioEncerrado).not.toBe('');
      c.encerrarContrato();
      c.confirmEmitirBoletos();
      expect(c.alertService.confirm).not.toHaveBeenCalled();
      expect(c.vendaFuturaService.previaAdiantamentos).not.toHaveBeenCalled();
    });
  });

  ['aberto', 'entregue'].forEach(status => {
    it(`${status}: acoes liberadas`, () => {
      const c = novo(status);
      expect(c.contratoEncerrado).toBe(false);
      expect(c.motivoBloqueioEncerrado).toBe('');
      c.encerrarContrato();
      expect(c.alertService.confirm).toHaveBeenCalled();
    });
  });
});

describe('VendaFuturaSingleComponent - saldo devolvido em contrato concluido', () => {
  const novo = (status: string, contratado: number, entregue: number, loading = false) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const item = Object.assign(new LinhaItem(), { U_quantity: contratado, entregue });
    c.selected = Object.assign(new VendaFutura(), { U_status: status, AR_CF_LINHACollection: [item] });
    c.loadingEntregas = loading;
    return c;
  };

  it('concluido com quantidade disponivel explica o saldo', () => {
    const c = novo('concluido', 10, 7);
    expect(c.saldoDevolvido).toBe(3);
    expect(c.saldoDevolvidoLabel).toBe('3');
  });

  it('nao mostra nada para contrato aberto, entregue por completo ou enquanto carrega', () => {
    expect(novo('aberto', 10, 7).saldoDevolvido).toBe(0);
    expect(novo('concluido', 10, 10).saldoDevolvido).toBe(0);
    expect(novo('concluido', 10, 7, true).saldoDevolvido).toBe(0);
  });

describe('VendaFuturaSingleComponent - recarregar depois de uma operacao', () => {
  it('rele o contrato e as linhas antes de recarregar as abas', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 5, U_status: 'concluido', AR_CF_LINHACollection: [] };
    const linhas = [{ ItemCode: 'A', qtdDisponivel: 3 }];
    c.vendaFuturaService = { get: jasmine.createSpy('get').and.returnValue(of({ DocEntry: 5, U_status: 'aberto' })),
      getAllItens: jasmine.createSpy('itens').and.returnValue(of(linhas)) };
    const original = c.selected;
    c.ngOnInit = jasmine.createSpy('ngOnInit');
    c.recarregar();
    expect(c.vendaFuturaService.get).toHaveBeenCalledWith('5');
    expect(c.selected).toBe(original);
    expect(c.selected.U_status).toBe('aberto');
    expect(c.selected.AR_CF_LINHACollection).toEqual(linhas as any);
    expect(c.ngOnInit).toHaveBeenCalled();
  });
});
});

describe('Equalização - formatos de data', () => {
  it('apresenta a data em array e libera ao cancelar', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 }; c.alertService = { confirm: jasmine.createSpy().and.resolveTo({ isConfirmed: false }) };
    c.adiantamentoContratoService = { previaEqualizacao: () => of({ total: 10, bloqueios: [], mantidos: [], cancelar: [], novos: [{ vencimento: [2026, 12, 22], valor: 10 }] }) };
    c.equalizarTitulos(); await Promise.resolve();
    expect(c.alertService.confirm.calls.mostRecent().args[0]).toContain('22/12/2026');
    expect(c.equalizando).toBeFalse();
  });
});

describe('Equalização - resultado do servidor', () => {
  const previa = { total: 10, bloqueios: [], mantidos: [], cancelar: [], novos: [{ vencimento: '2026-12-22', valor: 10 }] };
  const montar = (extra: any, op: any) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 }; c.carregarBoletos = jasmine.createSpy('carregarBoletos');
    c.alertService = { confirm: jasmine.createSpy().and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false })),
      error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') };
    c.adiantamentoContratoService = { previaEqualizacao: jasmine.createSpy('previa').and.returnValue(of({ ...previa, ...extra })),
      equalizar: jasmine.createSpy('equalizar').and.returnValue(of({ id: 'e', situacao: 'ERRO', documentos: [], ...op })) };
    c.equalizarTitulos();
    return c;
  };
  it('envia a assinatura da prévia e, se divergiu, abre outra prévia', async () => {
    const c = montar({ assinatura: 'abc' }, { codigo: 'PREVIA_DIVERGENTE', mensagem: 'Os títulos mudaram.' });
    await new Promise(r => setTimeout(r));
    expect(c.adiantamentoContratoService.equalizar).toHaveBeenCalledOnceWith(1, 'abc');
    expect(c.alertService.error).toHaveBeenCalledWith('Os títulos mudaram.');
    expect(c.adiantamentoContratoService.previaEqualizacao).toHaveBeenCalledTimes(2);
    expect(c.equalizando).toBeFalse();
  });
  it('gravação parcial lista o que foi feito e orienta a executar de novo', async () => {
    const c = montar({}, { codigo: 'GRAVADO_PARCIAL', mensagem: 'Emissão falhou.', documentos: [{ tipo: 'DEVOLUCAO', docEntry: 5, docNum: 50 }] });
    await new Promise(r => setTimeout(r));
    const texto = c.alertService.atencao.calls.mostRecent().args[0];
    expect(texto).toContain('Devolução Nº 50 (DocEntry 5)'); expect(texto).toContain('de novo');
    expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.carregarBoletos).toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - falhas por aba', () => {
  it('encerra carregamento, mostra erro e permite tentar novamente', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1, AR_CF_LINHACollection: [] };
    c.vendaFuturaService = { getEntregas: jasmine.createSpy().and.returnValues(throwError(() => new Error('falha')), of([])),
      listarPendentesBaixa: () => throwError(() => new Error('falha')) };
    c.futureDeliverySalesService = { getPedidosByContrato: () => throwError(() => new Error('falha')) };
    c.downPaymentService = { getByContrato: () => throwError(() => new Error('falha')) };
    c.carregarEntregas(); c.carregarPedidos(); c.carregarBoletos(); c.carregarPendentesBaixa();
    expect([c.loadingEntregas, c.loadingPedidos, c.loadingBoletos, c.loadingPendentes]).toEqual([false, false, false, false]);
    expect([c.erroEntregas, c.erroPedidos, c.erroBoletos, c.erroPendentes]).toEqual([true, true, true, true]);
    c.carregarEntregas(); expect(c.erroEntregas).toBeFalse();
  });
});

describe('VendaFuturaSingleComponent - cancelar contrato', () => {
  const montar = (loading: Promise<any>) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1, U_status: 'aberto' };
    c.alertService = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: true }), info: jasmine.createSpy('info'), loading: () => loading };
    c.vendaFuturaService = { encerrarContrato: jasmine.createSpy('encerrar') };
    c.recarregar = jasmine.createSpy('recarregar');
    return c;
  };
  it('não promete encerrar os documentos vinculados e recarrega depois', async () => {
    const c = montar(Promise.resolve());
    c.encerrarContrato(); await Promise.resolve(); await Promise.resolve();
    expect(c.alertService.confirm.calls.mostRecent().args[0]).not.toContain('encerrará todos os documentos');
    expect(c.recarregar).toHaveBeenCalled();
  });
  it('recusa do servidor não recarrega nem anuncia sucesso', async () => {
    const c = montar(Promise.reject({ status: 409 }));
    c.encerrarContrato(); await new Promise(r => setTimeout(r));
    expect(c.alertService.info).not.toHaveBeenCalled(); expect(c.recarregar).not.toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - contrato encerrado', () => {
  it('não abre ações financeiras ou de produtos em contrato cancelado ou concluído', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    for (const status of ['cancelado', 'concluido']) {
      c.selected = { U_status: status }; c.adiantamentoContratoService = { previaEqualizacao: jasmine.createSpy() };
      c.retiradaModal = { openModal: jasmine.createSpy() }; c.trocaModal = { openModal: jasmine.createSpy() };
      c.openModalRetirada(); c.openModalTroca(); c.equalizarTitulos();
      expect(c.retiradaModal.openModal).not.toHaveBeenCalled();
      expect(c.trocaModal.openModal).not.toHaveBeenCalled();
      expect(c.adiantamentoContratoService.previaEqualizacao).not.toHaveBeenCalled();
    }
  });
});
