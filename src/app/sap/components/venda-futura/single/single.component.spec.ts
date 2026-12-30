import { EntregaPendenteBaixa } from '../../../model/venda/entrega-pendente-baixa';
import { RascunhosAbertosService } from '../../../../core/nova-versao/rascunhos-abertos.service';
import { apagarGuardadosVencidos, chaveGuardada, usuarioDoToken } from '../../../../core/guardados-por-usuario';
import { StatusPagamentoPixComponent } from '../../status-pagamento-pix/status-pagamento-pix.component';
import { VendaFuturaSingleComponent } from './single.component';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';
import { BoletoVf, DownPaymentService } from '../../../service/DownPaymentService';
import { FutureDeliverySalesService } from '../../../service/FutureDeliverySales.service';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { PixService } from '../../../service/pix.service';
import { AdiantamentoContratoService } from '../../../service/adiantamento-contrato.service';
import { UsuarioAtualService } from '../../../../modulos/sap-shared/_services/usuario-atual.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { defer, of, switchMap, throwError, Subject } from 'rxjs';
import { SCREEN_SHOWS_ERRORS } from '../../../../interceptors/error.interceptor';
import { CommonModule } from '@angular/common';
import { GerarPdfComponent } from '../gerar-pdf/gerar-pdf.component';
import { PdfService } from '../../../service/pdf.service';
import { VincularAdiantamentoComponent } from '../vincular-adiantamento/vincular-adiantamento.component';
import { DocumentLines } from '../../../model/markting/future-delivery-sales';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BsModalService } from 'ngx-bootstrap/modal';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { RetiradaComponent } from '../retirada/retirada.component';
import { TrocaComponent } from '../troca/troca.component';
import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { SafeHtmlDirective } from '../../../../shared/directives/safe-html/safe-html.directive';
import { TableComponent } from '../../../../shared/components/table/table.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { TabsComponent } from '../../../../shared/components/tabs/tabs.component';
import { TabComponent } from '../../../../shared/components/tabs/tab/tab.component';
import { HistoricoContratoComponent } from '../historico-contrato/historico-contrato.component';
import { HistoricoContratoService } from '../../../service/historico-contrato.service';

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

    it('o link do PIX não leva o nome do cliente', () => {
      const abrir = spyOn(window, 'open'); const cc = Object.create(VendaFuturaSingleComponent.prototype) as VendaFuturaSingleComponent;
      cc.selected = { U_cardName: 'CLIENTE DE TESTE' } as any;
      cc.abrirLinkPix(boleto({ U_pix_textContent: 'copia-e-cola', DocTotal: '10.5', ValorCobradoPix: 7.25, U_pix_due_date: '2026-12-30' } as any));
      const dados = JSON.parse(atob(String(abrir.calls.mostRecent().args[0]).split('?d=')[1]));
      expect(dados).toEqual({ qrCode: 'copia-e-cola', valor: 7.25, vencimento: '2026-12-30' });
      cc.abrirLinkPix(boleto({ U_pix_textContent: 'copia-e-cola', DocTotal: '10.5', U_pix_due_date: '2026-12-30' } as any));
      expect(JSON.parse(atob(String(abrir.calls.mostRecent().args[0]).split('?d=')[1])).valor).withContext('sem o valor cobrado, nenhum valor').toBeUndefined();
    });

    it('null cai no comportamento legado', () => {
      const b = boleto({ StatusPagamento: null, DocStatus: 'O', Recebimento: '1' });
      expect(c.statusBoletoLabel(b)).toBe('Aberto');
      expect(c.statusBoletoClass(b)).toBe('badge-warning');
    });
  });
});

describe('VendaFuturaSingleComponent - uso do adiantamento', () => {
  it('mostra uma vez por adiantamento e só quando o backend informa os dois valores', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as VendaFuturaSingleComponent;
    c.boletos = [
      { DocEntry: 1, ValorUsado: 30, ValorDisponivel: 70 }, { DocEntry: 1, ValorUsado: 30, ValorDisponivel: 70 },
      { DocEntry: 2, ValorUsado: 0, ValorDisponivel: 50 }, { DocEntry: 3, ValorUsado: 100, ValorDisponivel: 0 },
      { DocEntry: 4, ValorUsado: 0, ValorDisponivel: 0 }, { DocEntry: 5 }, { DocEntry: 6, ValorUsado: 10, ValorDisponivel: null },
    ] as BoletoVf[];
    expect(c.boletos.map((b, i) => c.mostraUso(b, i))).toEqual([true, false, true, true, false, false, false]);
  });
});

describe('VendaFuturaSingleComponent - previa de emissao', () => {
  it('mostra o valor considerado dos devolvidos e permite cancelar', async () => {
    const component = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const confirm = jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false });
    const emitir = jasmine.createSpy('iniciarEmissao');
    component.alertService = { confirm };
    component.vendaFuturaService = {
      previaAdiantamentos: () => of({ total: 100, saldo: 80, adiantamentos: [
        { docNum: 2, docEntry: 3, classe: 'DEVOLVIDO', valor: 50, valorConsiderado: 20 }
      ] }),
      iniciarEmissao: emitir,
    };
    component.selected = { DocEntry: 1 };

    component.confirmEmitirBoletos();
    await Promise.resolve();

    expect(confirm).toHaveBeenCalled();
    expect(confirm.calls.mostRecent().args[0]).toContain('Devolvido');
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
      c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo, adiantamentos: [] }), iniciarEmissao: jasmine.createSpy('emitir') };
      c.confirmEmitirBoletos();
      expect(c.alertService.info.calls.mostRecent().args[0]).toContain('será absorvido');
      expect(c.alertService.confirm).not.toHaveBeenCalled();
      expect(c.vendaFuturaService.iniciarEmissao).not.toHaveBeenCalled();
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
    const [texto, botao] = montar({ parcelas: [{ parcela: 2, vencimento: '2027-02-10', valor: 100 }, { parcela: 3, vencimento: '2027-03-10', valor: 100 }] });
    expect(texto).toContain('Parcelas a gerar:');
    expect(texto).toContain('Parcela 2 · venc. 10/02/2027'); expect(texto).toContain('Parcela 3 · venc. 10/03/2027');
    expect(botao).toBe('Gerar adiantamentos');
  });
  it('lista os adiantamentos um por linha, com o status traduzido', () => {
    const [texto] = montar({ parcelas: [{ parcela: 1, vencimento: '2027-02-10', valor: 100 }], adiantamentos: [
      { docEntry: 9, docNum: 90, classe: 'APROPRIADO', valor: 50, valorConsiderado: 50 },
      { docEntry: 8, docNum: 80, classe: 'DEVOLVIDO', valor: 70, valorConsiderado: 0 }] });
    expect(texto).toMatch(/• Nº 90 · Usado em entrega · R\$\s50,00\n• Nº 80 · Devolvido · R\$\s70,00 \(considerado R\$\s0,00\)\n/);
    expect(texto).not.toContain('DocEntry');
    expect(texto).not.toContain('interrompida');
  });
  it('avisa que é continuação só quando o servidor diz que é retomada', () => {
    const parcelas = [{ parcela: 2, vencimento: '2027-02-10', valor: 100 }];
    expect(montar({ parcelas, retomada: true })[0]).toContain('Uma emissão anterior foi interrompida');
    expect(montar({ parcelas, retomada: false })[0]).not.toContain('interrompida');
  });
  it('devolver avisa do PIX que o cliente ainda pode pagar, em qualquer parcela do adiantamento', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.selected = { DocEntry: 1, U_status: 'aberto' };
    c.perguntar = jasmine.createSpy('perguntar').and.returnValue(new Promise(() => undefined));
    const data = (dias: number) => new Date(Date.now() + dias * 86400000).toISOString();
    const avisa = (...parcelas: any[]) => {
      c.boletos = parcelas.map(p => ({ DocEntry: 5, DocNum: '50', ...p })); c.devolverAdiantamento(c.boletos[0]);
      return c.perguntar.calls.mostRecent().args[0].includes('o PIX do adiantamento Nº 50 ainda está válido');
    };
    const pix = (validade?: string) => ({ U_pix_reference: 'ref', U_pix_consultar_ate: validade });
    expect(avisa(pix(data(1)))).toBeTrue(); expect(avisa(pix(data(-1)))).toBeFalse(); expect(avisa({})).toBeFalse();
    expect(avisa(pix())).toBeTrue(); expect(avisa(pix('sem data'))).toBeTrue();
    expect(avisa(pix(data(-1)), pix(data(1)))).toBeTrue(); expect(avisa({}, { ...pix(data(1)), DocEntry: 6 })).toBeFalse();
  });
  it('PIX ainda válido só avisa na confirmação de equalizar e de cancelar', () => {
    const AVISO = 'O PIX do adiantamento Nº 5 ainda está válido';
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.selected = { DocEntry: 1, U_status: 'aberto' };
    c.perguntar = jasmine.createSpy('perguntar').and.returnValue(new Promise(() => undefined));
    c.adiantamentoContratoService = { previaEqualizacao: () => of({ total: 1, mantidos: [], cancelar: [], novos: [], retomada: true, bloqueios: [], avisos: [AVISO] }) };
    c.equalizarTitulos(); expect(c.perguntar.calls.mostRecent().args[0]).toContain(`Atenção:\n• ${AVISO}`);
    c.vendaFuturaService = { previaEncerramento: () => of({ devolver: [], bloqueios: [], avisos: [AVISO] }) };
    c.encerrarContrato(); expect(c.perguntar).toHaveBeenCalledTimes(2); expect(c.perguntar.calls.mostRecent().args[0]).toContain(`Atenção:\n• ${AVISO}`);
  });
  it('recusa da equalização é aviso, não erro', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1 }; c.alertService = jasmine.createSpyObj('AlertService', ['atencao', 'error', 'confirm']);
    c.adiantamentoContratoService = { previaEqualizacao: () => of({ bloqueios: ['Regra A', 'Regra B'] }) };
    c.equalizarTitulos();
    expect(c.alertService.atencao).toHaveBeenCalledWith('• Regra A\n• Regra B', 'Não é possível equalizar os títulos');
    expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.equalizando).toBeFalse();
  });
  it('sem lista de parcelas mantém o texto de hoje', () => {
    const [texto, botao] = montar({ parcelas: [] });
    expect(texto).not.toContain('Parcelas a gerar'); expect(texto).not.toContain('undefined');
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
    c.alertService = { atencao: jasmine.createSpy('atencao'), confirm: jasmine.createSpy('confirm') };
    c.vendaFuturaService = { previaAdiantamentos: () => of({ total: 100, saldo: 80, adiantamentos: [], bloqueio: 'Peça ao administrador para equalizar.' }) };
    c.confirmEmitirBoletos();
    expect(c.alertService.atencao).toHaveBeenCalledWith('Peça ao administrador para equalizar.', 'Não é possível gerar adiantamentos');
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
  const chave = chaveGuardada(null, 'emissao-adiantamentos:77:');
  let c: any, service: any, alerts: any;
  beforeEach(() => {
    localStorage.removeItem(chave);
    service = { previaAdiantamentos: jasmine.createSpy().and.returnValue(of({ total: 100, saldo: 80, adiantamentos: [] })),
      iniciarEmissao: jasmine.createSpy().and.returnValue(of({ id: 'op', situacao: 'PENDENTE' })),
      aguardarEmissao: jasmine.createSpy().and.returnValue(of({ id: 'op', situacao: 'CONCLUIDO', avisos: [] })) };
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
  it('does not retry a confirmation the server already forgot: tells the user what to check and starts over next time', async () => {
    const em = Date.now() - 24 * 3600 * 1000;
    for (const salvo of [{ chave: 'velha', valorConferido: 80, tentativas: 1, em, incerto: true }, { em, incerto: true }]) {
      localStorage.setItem(chave, JSON.stringify(salvo)); expect(c.temEmissaoPendente).toBeFalse();
      let ok: () => void; alerts.atencao.and.returnValue(new Promise<void>(r => ok = r)); c.confirmEmitirBoletos();
      expect(alerts.atencao.calls.mostRecent().args[0]).toContain('Verifique os adiantamentos deste contrato antes de gerar de novo');
      expect(localStorage.getItem(chave)).not.toBeNull(); expect(c.vencidos.length).toBe(1);
      ok!(); await Promise.resolve(); await Promise.resolve(); expect(localStorage.getItem(chave)).toBeNull(); expect(c.vencidos).toEqual([]);
    }
    expect(service.iniciarEmissao).not.toHaveBeenCalled(); expect(alerts.confirm).not.toHaveBeenCalled();
    c.confirmEmitirBoletos(); await Promise.resolve(); expect(service.iniciarEmissao.calls.mostRecent().args[1].chave).not.toBe('velha');
  });
  it('says it is generating only after the confirmation', async () => {
    const previa = new Subject<any>(); const envio = new Subject<any>(); let responder: (r: any) => void;
    service.previaAdiantamentos.and.returnValue(previa); service.iniciarEmissao.and.returnValue(envio);
    alerts.confirm.and.returnValue(new Promise(r => responder = r));
    const estado = () => [c.loadingCriaBoletos, c.faseEmissao];
    c.confirmEmitirBoletos(); expect(estado()).toEqual([true, 'PREVIA']);
    previa.next({ total: 100, saldo: 80, adiantamentos: [] }); expect(estado()).toEqual([true, 'CONFIRMANDO']);
    responder!({ isConfirmed: true }); await Promise.resolve();
    expect(estado()).toEqual([true, 'GERANDO']); expect(service.iniciarEmissao).toHaveBeenCalledTimes(1);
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
  it('keeps pending on null result, error operation and polling failure', async () => {
    service.iniciarEmissao.and.returnValues(of(null), of({ id: 'op', situacao: 'ERRO', mensagem: 'Retome' }), of({ id: 'op', situacao: 'PENDENTE' }));
    service.aguardarEmissao.and.returnValue(throwError(() => new Error('timeout')));
    c.confirmEmitirBoletos(); await Promise.resolve();
    const saved = JSON.parse(localStorage.getItem(chave)!);
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    c.confirmEmitirBoletos(); await Promise.resolve();
    const agora = JSON.parse(localStorage.getItem(chave)!); expect(agora.chave).toBe(saved.chave);
    expect(agora.em).toBe(saved.em); expect(Date.now() - saved.em).toBeLessThan(5000); // repetir nao renova o prazo da chave
    expect(service.iniciarEmissao).toHaveBeenCalledTimes(3); expect(c.temEmissaoPendente).toBeTrue();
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
      expect(alerts.atencao).toHaveBeenCalledWith('O saldo do contrato mudou.', 'Adiantamentos não gerados');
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
  const op = (extra: any) => of({ id: 'op', situacao: 'ERRO', documentos: [], ...extra });
  const filaCheia: [string, any][] = [
    ['by codigo, whatever the text', op({ codigo: 'FILA_CHEIA', mensagem: 'Aguarde.' })],
    ['by text without accents', op({ mensagem: 'Fila de operacoes cheia; tente novamente em instantes' })],
    ['by text with accents', op({ mensagem: 'Fila de operações cheia; tente novamente em instantes' })],
    ['as an HTTP error', throwError(() => ({ status: 503, error: { codigo: 'FILA_CHEIA' } }))],
  ];
  for (const [caso, resposta] of filaCheia) {
    it(`queue full keeps the key on every attempt and never offers to discard: ${caso}`, async () => {
      service.iniciarEmissao.and.returnValue(resposta);
      c.confirmEmitirBoletos(); await Promise.resolve();
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(service.iniciarEmissao).toHaveBeenCalledTimes(2);
      expect(service.iniciarEmissao.calls.argsFor(0)).toEqual(service.iniciarEmissao.calls.argsFor(1));
      expect(alerts.confirm).toHaveBeenCalledTimes(1); expect(alerts.atencao).toHaveBeenCalledTimes(2);
      expect(c.temEmissaoPendente).toBeTrue(); expect(c.loadingCriaBoletos).toBeFalse();
    });
  }
  it('another codigo is not taken as queue full because of its text', async () => {
    service.iniciarEmissao.and.returnValue(op({ codigo: 'NADA_GRAVADO', mensagem: 'Fila de operações cheia' }));
    alerts.confirm.and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false }));
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(c.temEmissaoPendente).toBeFalse();
  });
  it('error without a code: keeps the key first and only offers to discard after a failed retry', async () => {
    service.aguardarEmissao.and.returnValue(of({ id: 'op', situacao: 'ERRO', mensagem: 'O SAP recusou.', documentos: [] }));
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(c.temEmissaoPendente).toBeTrue(); expect(alerts.confirm).toHaveBeenCalledTimes(1);
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(service.iniciarEmissao.calls.argsFor(0)).toEqual(service.iniciarEmissao.calls.argsFor(1));
    expect(alerts.confirm.calls.mostRecent().args[0]).toContain('O SAP recusou.');
    expect(c.temEmissaoPendente).toBeTrue();
  });
  for (const extra of [{ codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Falhou (java.net.X)' }, { mensagem: 'Resultado desconhecido (java.net.X).' }]) {
    it(`unknown result (${extra.codigo ?? 'text only'}): warns, keeps the key and hides the technical text`, async () => {
      service.aguardarEmissao.and.returnValue(of({ id: 'op', situacao: 'ERRO', documentos: [], ...extra }));
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(alerts.error).not.toHaveBeenCalled(); expect(alerts.atencao.calls.mostRecent().args[0]).toContain('Retomar emissão');
      expect(c.temEmissaoPendente).toBeTrue();
      alerts.confirm.and.resolveTo({ isConfirmed: false });
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(alerts.confirm.calls.mostRecent().args[0]).toContain('Não foi possível confirmar'); expect(alerts.confirm.calls.mostRecent().args[0]).not.toContain('java');
    });
  }
  describe('slow preview (409 EM_ANDAMENTO)', () => {
    const demora = { status: 409, error: { message: 'A consulta está demorando.', codigo: 'EM_ANDAMENTO' } };
    /** Answers EM_ANDAMENTO to the first `vezes` requests, then `fim`. */
    const lenta = (vezes: number, fim: () => any = () => of({ total: 100, saldo: 80, adiantamentos: [] })) => {
      const consultas = jasmine.createSpy('GET');
      service.previaAdiantamentos.and.returnValue(defer(() => { consultas(); return consultas.calls.count() <= vezes ? throwError(() => demora) : fim(); }));
      return consultas;
    };
    beforeEach(() => alerts.confirm.and.resolveTo({ isConfirmed: false }));
    it('repeats after 0.5 s and then every 2 s, five times at most, and then asks once', fakeAsync(() => {
      const consultas = lenta(5);
      c.confirmEmitirBoletos(); expect(consultas).toHaveBeenCalledTimes(1); expect([c.loadingCriaBoletos, c.faseEmissao]).toEqual([true, 'PREVIA']);
      tick(499); c.confirmEmitirBoletos(); expect(consultas).toHaveBeenCalledTimes(1);
      tick(1); expect(consultas).toHaveBeenCalledTimes(2);
      tick(8000); expect(consultas).toHaveBeenCalledTimes(6);
      expect(alerts.confirm).toHaveBeenCalledTimes(1); expect(c.emissaoDemorou).toBeFalse(); expect(alerts.error).not.toHaveBeenCalled();
      flushMicrotasks(); expect(c.loadingCriaBoletos).toBeFalse(); expect(service.iniciarEmissao).not.toHaveBeenCalled();
    }));
    it('gives up without an error alert and offers another try', fakeAsync(() => {
      const consultas = lenta(6);
      c.confirmEmitirBoletos(); tick(60000);
      expect(consultas).toHaveBeenCalledTimes(6); expect([c.emissaoDemorou, c.loadingCriaBoletos]).toEqual([true, false]);
      expect(alerts.error).not.toHaveBeenCalled(); expect(alerts.confirm).not.toHaveBeenCalled(); expect(c.temEmissaoPendente).toBeFalse();
      c.confirmEmitirBoletos(); expect(c.emissaoDemorou).toBeFalse(); expect(alerts.confirm).toHaveBeenCalledTimes(1); flushMicrotasks();
    }));
    it('a 409 without the code is not repeated and shows the server text', fakeAsync(() => {
      const consultas = lenta(0, () => throwError(() => ({ status: 409, error: { message: 'Contrato ocupado.' } })));
      c.confirmEmitirBoletos(); tick(60000);
      expect(consultas).toHaveBeenCalledTimes(1); expect(alerts.error).toHaveBeenCalledOnceWith('Contrato ocupado.');
      expect([c.emissaoDemorou, c.loadingCriaBoletos]).toEqual([false, false]);
    }));
    it('another contract drops the answer; leaving stops the wait and opens no new preview', fakeAsync(() => {
      lenta(1); c.confirmEmitirBoletos(); c.selected = { DocEntry: 78 }; tick(60000);
      expect(alerts.confirm).not.toHaveBeenCalled(); expect(c.loadingCriaBoletos).toBeFalse();
      c.selected = { DocEntry: 77 }; const consultas = lenta(1);
      c.confirmEmitirBoletos(); c.ngOnDestroy(); tick(60000);
      expect(consultas).toHaveBeenCalledTimes(1); expect(alerts.confirm).not.toHaveBeenCalled();
      c.loadingCriaBoletos = false; c.reabrirPrevia(77); expect(consultas).toHaveBeenCalledTimes(1);
    }));
  });
  it('401 is left to the interceptor: no alert of its own; the key is dropped only if nothing had started', async () => {
    const semSessao = () => throwError(() => ({ status: 401, error: { mensagem: 'x' } }));
    const semAlerta = () => { expect(alerts.error).not.toHaveBeenCalled(); expect(alerts.atencao).not.toHaveBeenCalled(); expect(c.loadingCriaBoletos).toBeFalse(); };
    service.iniciarEmissao.and.callFake(semSessao);
    c.confirmEmitirBoletos(); await Promise.resolve(); semAlerta(); expect(c.temEmissaoPendente).toBeFalse();
    service.iniciarEmissao.and.returnValue(of({ id: 'op', situacao: 'PENDENTE' })); service.aguardarEmissao.and.callFake(semSessao);
    c.confirmEmitirBoletos(); await Promise.resolve(); semAlerta(); expect(c.temEmissaoPendente).toBeTrue();
    const perguntas = alerts.confirm.calls.count(); service.iniciarEmissao.and.callFake(semSessao);
    c.confirmEmitirBoletos(); await Promise.resolve(); semAlerta(); expect(c.temEmissaoPendente).toBeTrue();
    expect(alerts.confirm).toHaveBeenCalledTimes(perguntas);
    localStorage.removeItem(chave); service.previaAdiantamentos.and.callFake(semSessao);
    c.confirmEmitirBoletos(); semAlerta();
  });
  for (const status of [400, 404, 409]) {
    it(`HTTP ${status} on the first POST: nothing started, so a fresh preview opens`, async () => {
      service.iniciarEmissao.and.returnValue(throwError(() => ({ status, error: { mensagem: 'Contrato em uso.' } })));
      alerts.confirm.and.returnValues(Promise.resolve({ isConfirmed: true }), Promise.resolve({ isConfirmed: false }));
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(alerts.atencao).toHaveBeenCalledWith('Contrato em uso.', 'Adiantamentos não gerados');
      expect(c.temEmissaoPendente).toBeFalse();
      await Promise.resolve(); await Promise.resolve();
      expect(service.previaAdiantamentos).toHaveBeenCalledTimes(2);
    });
  }
  it('HTTP 403 on the first POST: releases the key without reopening the preview', async () => {
    service.iniciarEmissao.and.returnValue(throwError(() => ({ status: 403, error: { mensagem: 'Sem acesso à filial.' } })));
    c.confirmEmitirBoletos(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(alerts.atencao).toHaveBeenCalledWith('Sem acesso à filial.', 'Adiantamentos não gerados');
    expect(c.temEmissaoPendente).toBeFalse(); expect(service.previaAdiantamentos).toHaveBeenCalledTimes(1);
  });
  for (const err of [{ status: 0 }, { status: 500 }, { status: 503, error: { mensagem: 'Indisponível' } }, { status: 409, error: { codigo: 'RESULTADO_INCERTO' } }]) {
    it(`uncertain answer ${JSON.stringify(err)} keeps the key`, async () => {
      service.iniciarEmissao.and.returnValue(throwError(() => err));
      c.confirmEmitirBoletos(); await Promise.resolve();
      expect(c.temEmissaoPendente).toBeTrue(); expect(alerts.confirm).toHaveBeenCalledTimes(1);
    });
  }
  it('a refused retry says nothing about the earlier attempt: 409 keeps the key, 403 and 404 only offer to discard', async () => {
    localStorage.setItem(chave, JSON.stringify({ chave: 'saved-key', valorConferido: 80, tentativas: 1 }));
    service.iniciarEmissao.and.returnValues(throwError(() => ({ status: 409 })), throwError(() => ({ status: 403 })), throwError(() => ({ status: 404 })));
    alerts.confirm.and.resolveTo({ isConfirmed: false });
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(alerts.confirm).not.toHaveBeenCalled(); expect(c.temEmissaoPendente).toBeTrue();
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(alerts.confirm).toHaveBeenCalledTimes(1); expect(c.temEmissaoPendente).toBeTrue();
    c.confirmEmitirBoletos(); await Promise.resolve();
    expect(alerts.confirm).toHaveBeenCalledTimes(2); expect(c.temEmissaoPendente).toBeTrue();
  });
  it('leaving during the generation: the notice names the contract, and nothing is asked or read again', async () => {
    const http = (status: number, error?: any) => throwError(() => ({ status, error }));
    const casos: [any, 'info' | 'error' | 'atencao', string, boolean][] = [
      [of({ situacao: 'CONCLUIDO' }), 'info', 'Adiantamentos gerados com sucesso.', false],
      [of({ situacao: 'CONCLUIDO', avisos: ['Sem boleto.'] }), 'atencao', 'Adiantamentos gerados, mas com pendência:\nSem boleto.', false],
      [op({ codigo: 'NADA_GRAVADO', mensagem: 'O saldo mudou.' }), 'atencao', 'O saldo mudou.', false],
      [op({ codigo: 'GRAVADO_PARCIAL', mensagem: 'Parcela 2 falhou.' }), 'atencao', 'Parcela 2 falhou.', false],
      [op({ codigo: 'FILA_CHEIA' }), 'atencao', 'Há muitas operações em andamento.', true],
      [op({ codigo: 'RESULTADO_DESCONHECIDO' }), 'atencao', 'Não foi possível confirmar o resultado da emissão.', true],
      [op({ mensagem: 'O SAP recusou.' }), 'error', 'O SAP recusou.', true],
      [http(504), 'atencao', 'Não foi possível confirmar o resultado da emissão.', true],
    ];
    const sairAntesDaResposta = async ([resposta, tipo, texto, pendente]: typeof casos[number]) => {
      const chegou = new Subject<void>(); const tela: any = Object.create(VendaFuturaSingleComponent.prototype);
      Object.assign(tela, { selected: { DocEntry: 77 }, vendaFuturaService: service, alertService: alerts, recarregar: c.recarregar });
      Object.defineProperty(tela, 'dialogosBloqueados', { value: [] });
      for (const alerta of ['info', 'error', 'atencao', 'confirm']) alerts[alerta].calls.reset();
      service.previaAdiantamentos.calls.reset(); service.aguardarEmissao.and.returnValue(chegou.pipe(switchMap(() => resposta)));
      const perguntas = localStorage.getItem(chave) ? 0 : 1;
      tela.confirmEmitirBoletos(); await Promise.resolve(); tela.ngOnDestroy(); chegou.next();
      await new Promise(r => setTimeout(r));
      expect(alerts.info.calls.count() + alerts.error.calls.count() + alerts.atencao.calls.count()).withContext(texto).toBe(1);
      expect(alerts[tipo].calls.mostRecent()?.args[0]).toMatch(new RegExp('^Contrato 77: ' + texto.replace('.', '\\.')));
      expect(alerts.confirm).withContext(texto).toHaveBeenCalledTimes(perguntas); expect(service.previaAdiantamentos).toHaveBeenCalledTimes(perguntas);
      expect(c.recarregar).withContext(texto).not.toHaveBeenCalled(); expect(tela.loadingCriaBoletos).toBeFalse(); expect(tela.temEmissaoPendente).withContext(texto).toBe(pendente);
    };
    for (const caso of casos) { localStorage.removeItem(chave); await sairAntesDaResposta(caso); }
    // a repeticao que falha ofereceria o descarte: fora do contrato so avisa, e a confirmacao continua salva
    localStorage.setItem(chave, JSON.stringify({ chave: 'saved-key', valorConferido: 80, tentativas: 1 }));
    await sairAntesDaResposta([op({ mensagem: 'O SAP recusou.' }), 'atencao', 'O SAP recusou.', true]);
    expect(alerts.atencao.calls.mostRecent().args[0]).toContain('Retomar emissão');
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
    c.selected = { U_filial: 2 }; c.usuario = { id: '9', origin: 'EmployeesInfo', bussinesPlace: [2] };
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
    c.boletos = []; c.selected = { DocEntry: 1 };
    c.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'info', 'error']);
    c.alertService.info.and.resolveTo({});
    c.alertService.error.and.resolveTo({});
    c.adiantamentoContratoService = jasmine.createSpyObj('AdiantamentoContratoService', ['devolver', 'aguardar']);
    c.carregarBoletos = jasmine.createSpy('carregarBoletos');
    c.recarregarBoletosBackground = jasmine.createSpy('recarregarBoletosBackground');
    c.carregarBoletosBanco = jasmine.createSpy('carregarBoletosBanco');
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
    expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(1);
    expect(c.devolvendoAdiantamento).toBeNull();
  });

  it('sair do contrato durante a devolução não perde o resultado: o aviso cita o contrato e nada é relido', async () => {
    const casos: [any, 'info' | 'error' | 'atencao', string][] = [
      [{ situacao: 'CONCLUIDO', documentos: [{ tipo: 'DEVOLUCAO', docEntry: 90, docNum: 900 }] }, 'info', 'Contrato 1: Adiantamento devolvido. Nota de crédito: Nº 900 (DocEntry 90).'],
      [{ situacao: 'ERRO', mensagem: 'PIX ainda valido', documentos: [] }, 'error', 'Contrato 1: PIX ainda valido'],
      [{ situacao: 'ERRO', codigo: 'RESULTADO_DESCONHECIDO', documentos: [] }, 'atencao', 'Contrato 1: Não foi possível confirmar o resultado'],
    ];
    for (const [op, tipo, texto] of casos) {
      const c = montar(); const fim = new Subject<any>();
      c.alertService = { ...c.alertService, confirm: () => Promise.resolve({ isConfirmed: true }), info: jasmine.createSpy('info'), error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') };
      c.adiantamentoContratoService.devolver.and.returnValue(of({ id: 'd', situacao: 'PENDENTE', documentos: [] }));
      c.adiantamentoContratoService.aguardar.and.returnValue(fim);
      c.devolverAdiantamento(boleto({})); await Promise.resolve(); await Promise.resolve();
      Object.defineProperty(c, 'dialogosBloqueados', { value: [] }); c.ngOnDestroy(); fim.next(op);
      expect(c.alertService[tipo]).withContext(texto).toHaveBeenCalledTimes(1);
      expect(c.alertService[tipo].calls.mostRecent().args[0]).toContain(texto);
      for (const leitura of ['carregarBoletos', 'recarregarBoletosBackground', 'carregarBoletosBanco']) expect(c[leitura]).withContext(leitura).not.toHaveBeenCalled();
    }
  });

  it('falha no envio ou na espera: fora do contrato o aviso cita qual é; 401 é do interceptor', async () => {
    const casos: [string, any, 'info' | 'atencao', string][] = [
      ['devolver', { status: 504 }, 'atencao', 'A operação pode ter sido enfileirada'], ['devolver', { status: 409, error: { mensagem: 'Contrato ocupado' } }, 'atencao', 'Contrato ocupado'],
      ['aguardar', { status: 504 }, 'info', 'A devolução continua em andamento'], ['aguardar', { status: 401 }, 'info', '']];
    for (const [passo, erro, tipo, texto] of casos) for (const sair of [false, true]) {
      const c = montar(); const resposta = new Subject<any>();
      c.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'info', 'error', 'atencao']); c.alertService.confirm.and.resolveTo({ isConfirmed: true });
      c.adiantamentoContratoService.devolver.and.returnValue(of({ id: 'd', situacao: 'PENDENTE', documentos: [] }));
      c.adiantamentoContratoService[passo].and.returnValue(resposta);
      c.devolverAdiantamento(boleto({})); await Promise.resolve(); await Promise.resolve();
      if (sair) { Object.defineProperty(c, 'dialogosBloqueados', { value: [] }); c.ngOnDestroy(); }
      resposta.error(erro);
      const avisos = ['info', 'error', 'atencao'].flatMap(t => c.alertService[t].calls.allArgs().map(([dito]: string[]) => [t, dito]));
      expect(avisos.length).withContext(texto).toBe(texto ? 1 : 0);
      if (texto) { expect(avisos[0][0]).toBe(tipo); expect(avisos[0][1].startsWith((sair ? 'Contrato 1: ' : '') + texto)).withContext(avisos[0][1]).toBeTrue(); }
      expect(c.devolvendoAdiantamento).toBeNull();
    }
  });

  it('erro mostra a mensagem do backend; cancelar nao envia', async () => {
    const c = montar();
    c.alertService.confirm.and.resolveTo({ isConfirmed: true });
    c.adiantamentoContratoService.devolver.and.returnValue(of({ id: 'd', situacao: 'ERRO', mensagem: 'PIX ainda valido', documentos: [] }));
    c.devolverAdiantamento(boleto({}));
    await Promise.resolve(); await Promise.resolve();
    expect(c.alertService.error).toHaveBeenCalledWith('PIX ainda valido');
    expect(c.carregarBoletos).not.toHaveBeenCalled();
    expect(c.recarregarBoletosBackground).toHaveBeenCalledTimes(1);
    expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(1);
    c.alertService.error.calls.reset(); c.alertService.atencao = jasmine.createSpy('atencao');
    c.adiantamentoContratoService.devolver.and.returnValue(of({ id: 'd', situacao: 'ERRO', codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'x', documentos: [] }));
    c.devolverAdiantamento(boleto({}));
    await Promise.resolve(); await Promise.resolve();
    expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.alertService.atencao.calls.mostRecent().args[0]).toContain('antes de repetir');
    c.adiantamentoContratoService.devolver.and.returnValue(throwError(() => ({ status: 504 })));
    c.recarregarBoletosBackground.calls.reset(); c.carregarBoletosBanco.calls.reset();
    c.devolverAdiantamento(boleto({}));
    await Promise.resolve(); await Promise.resolve();
    expect(c.alertService.atencao.calls.mostRecent().args[0]).toContain('pode ter sido enfileirada'); expect(c.alertService.error).not.toHaveBeenCalled();
    expect(c.carregarBoletos).not.toHaveBeenCalled();
    expect(c.recarregarBoletosBackground).toHaveBeenCalledTimes(1);
    expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(1);
    expect(c.devolvendoAdiantamento).toBeNull();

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
    c.loadingSaldo = false;
    c.alertService = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false }) };
    c.vendaFuturaService = { previaAdiantamentos: jasmine.createSpy('previa').and.returnValue(of({ total: 0, saldo: 0, adiantamentos: [] })),
      previaEncerramento: jasmine.createSpy('previaEncerramento').and.returnValue(of({ devolver: [], bloqueios: [] })) };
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
      expect(c.vendaFuturaService.previaEncerramento).not.toHaveBeenCalled();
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
  const saldoDe = (contratado: number, entregue: number) => ({ item: 'A', contratado, entregue, reservado: 0, aEntregar: contratado - entregue });
  const novo = (status: string, contratado: number, entregue: number, loading = false) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const item = Object.assign(new LinhaItem(), { U_itemCode: 'A', U_quantity: contratado });
    c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: status, AR_CF_LINHACollection: [item] });
    c.selected.definirSaldo(loading ? null : [saldoDe(contratado, entregue)]);
    c.loadingSaldo = loading;
    return c;
  };

  it('concluido com quantidade disponivel explica o saldo', () => {
    const c = novo('concluido', 10, 7);
    expect(c.saldoDevolvido).toBe(3);
    expect(c.saldoDevolvidoLabel).toBe('3');
  });

  it('concluido com saldo aceita as acoes; sem saldo, conferindo ou com erro no saldo fica bloqueado', () => {
    expect(novo('concluido', 10, 7).contratoEncerrado).toBeFalse();
    expect(novo('concluido', 10, 7).motivoBloqueioEncerrado).toBe('');
    expect(novo('concluido', 10, 10).contratoEncerrado).toBeTrue();
    expect(novo('cancelado', 10, 7).contratoEncerrado).toBeTrue();
    const carregando = novo('concluido', 10, 7, true);
    expect(carregando.contratoEncerrado).toBeTrue(); expect(carregando.motivoBloqueioEncerrado).toContain('Conferindo');
    const comErro = Object.assign(novo('concluido', 10, 0, true), { loadingSaldo: false, erroSaldo: true });
    expect(comErro.saldoDevolvido).toBe(0); expect(comErro.contratoEncerrado).toBeTrue();
    expect(comErro.motivoBloqueioEncerrado).toContain('Tente novamente');
  });
  it('libera as acoes das linhas depois de ler o saldo, em qualquer ordem de carga', () => {
    for (const [entregue, bloqueada] of [[7, false], [10, true]] as const) for (const entregasAntes of [true, false]) {
      const c = novo('concluido', 10, 0, true);
      const pendente = { acoesBloqueadas: false };
      c.vendaFuturaService = {
        listarPendentesBaixa: () => of([pendente]), getSaldo: () => of([saldoDe(10, entregue)]),
        getEntregas: () => of([{ DocumentLines: [{ ItemCode: 'A', Quantity: 1 }], DocObjectCode: 'oInvoices' }]),
      };
      c.carregarPendentesBaixa();
      if (entregasAntes) { c.carregarEntregas(); expect(c.entregas[0].acoesBloqueadas).toBeTrue(); }
      expect(pendente.acoesBloqueadas).toBeTrue();
      c.carregarSaldo();
      if (!entregasAntes) c.carregarEntregas();
      expect(c.entregas[0].acoesBloqueadas).toBe(bloqueada); expect(pendente.acoesBloqueadas).toBe(bloqueada);
    }
  });

  it('o saldo e o do servidor, nao a soma das notas: concluido 159 segue bloqueado, com 311 de 311', () => {
    const c = novo('concluido', 311, 0);
    const doc = (DocObjectCode: string, DocEntry: number) => ({ DocObjectCode, DocEntry, DocumentLines: [{ ItemCode: 'A', Quantity: '311.0' }] });
    c.vendaFuturaService = { getSaldo: () => of([saldoDe(311, 311)]),
      getEntregas: () => of([doc('oInvoices', 1), doc('oCreditNotes', 2), doc('oCreditNotes', 3), doc('oInvoices', 4)]) };
    c.carregarSaldo(); c.carregarEntregas();
    expect(c.selected.AR_CF_LINHACollection[0].quantidadeEntregue).toBe('311');
    expect(c.saldoDevolvido).toBe(0); expect(c.contratoEncerrado).toBeTrue();
  });

  it('falha, 404 (contrato desconhecido), 204 e lista vazia sao erro, nunca saldo zero; tentar de novo recupera', () => {
    for (const resposta of [throwError(() => ({ status: 502 })), throwError(() => ({ status: 404, error: { mensagem: 'O contrato não foi encontrado' } })), of(null), of([])]) {
      const c = novo('concluido', 10, 7);
      c.vendaFuturaService = { getSaldo: () => resposta };
      c.carregarSaldo();
      expect(c.erroSaldo).toBeTrue(); expect(c.loadingSaldo).toBeFalse();
      expect(c.selected.AR_CF_LINHACollection[0].quantidadeDisponivel).toBe('—');
      expect(c.motivoBloqueioEncerrado).toContain('aba Produtos');
      c.vendaFuturaService = { getSaldo: () => of([saldoDe(10, 7)]) };
      c.carregarSaldo();
      expect(c.erroSaldo).toBeFalse(); expect(c.saldoDevolvido).toBe(3);
    }
  });

  it('uma leitura nova descarta a anterior que ainda nao respondeu', () => {
    const c = novo('concluido', 10, 0); const [antiga, nova] = [new Subject<any>(), new Subject<any>()];
    c.vendaFuturaService = { getSaldo: jasmine.createSpy().and.returnValues(antiga, nova) };
    c.carregarSaldo(); c.carregarSaldo();
    antiga.next([saldoDe(10, 0)]); expect(c.loadingSaldo).toBeTrue(); expect(c.saldoDevolvido).toBe(0);
    nova.next([saldoDe(10, 7)]); nova.complete(); expect(c.saldoDevolvido).toBe(3); expect(c.loadingSaldo).toBeFalse();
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
  it('enquanto relê, as abas ficam carregando; se não consegue, avisa e tenta de novo', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; const contrato = new Subject<any>(); const itens = of([]);
    c.selected = { DocEntry: 5, U_status: 'concluido' }; c.ngOnInit = jasmine.createSpy('ngOnInit');
    c.vendaFuturaService = { get: jasmine.createSpy().and.returnValues(contrato, of({ U_status: 'aberto' })), getAllItens: () => itens };
    c.recarregar();
    expect([c.loadingSaldo, c.loadingBoletos, c.loadingEntregas, c.loadingPedidos, c.loadingPendentes]).toEqual([true, true, true, true, true]); expect(c.ngOnInit).not.toHaveBeenCalled();
    contrato.error({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }); expect(c.erroContrato).toBeTrue(); expect(c.ngOnInit).toHaveBeenCalledTimes(1);
    c.recarregar(); expect(c.erroContrato).toBeFalse(); expect(c.selected.U_status).toBe('aberto');
  });
  it('a leitura antiga não responde por cima da nova, e sair cancela todas', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; const [velha, nova, contrato] = [new Subject<any>(), new Subject<any>(), new Subject<any>()];
    c.selected = { DocEntry: 5 }; c.downPaymentService = { getByContrato: jasmine.createSpy().and.returnValues(velha, nova, throwError(() => ({ status: 504 }))) };
    c.carregarBoletos(); c.carregarBoletos(); expect(velha.observed).toBeFalse(); expect(c.loadingBoletos).toBeTrue();
    nova.next([{ DocEntry: 1 }]); nova.complete(); expect(c.boletos.length).toBe(1); expect(c.loadingBoletos).toBeFalse();
    c.recarregarBoletosBackground(); expect(c.erroBoletos).toBeTrue(); // depois de consultar o PIX, a lista antiga nao passa por atual
    c.vendaFuturaService = { get: () => contrato, getAllItens: () => of([]) }; c.recarregar(); expect(contrato.observed).toBeTrue();
    Object.defineProperty(c, 'dialogosBloqueados', { value: [] }); c.ngOnDestroy(); expect(contrato.observed).toBeFalse();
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
    c.recarregarBoletosBackground = jasmine.createSpy('recarregarBoletosBackground');
    c.carregarBoletosBanco = jasmine.createSpy('carregarBoletosBanco');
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
    expect(c.alertService.atencao).toHaveBeenCalledWith('Os títulos mudaram.');
    expect(c.adiantamentoContratoService.previaEqualizacao).toHaveBeenCalledTimes(2);
    expect(c.equalizando).toBeFalse();
  });
  it('sair do contrato durante a equalização não perde o resultado, nem reabre a prévia ou relê a tela', async () => {
    const casos: [any, 'info' | 'error' | 'atencao', string[]][] = [
      [{ codigo: 'GRAVADO_PARCIAL', mensagem: 'Parou no meio.', documentos: [{ tipo: 'DEVOLUCAO', docNum: 50, docEntry: 5 }] }, 'atencao', ['Contrato 1: Parou no meio.', 'Devolução Nº 50 (DocEntry 5)', 'de novo para concluir']],
      [{ codigo: 'RESULTADO_DESCONHECIDO' }, 'atencao', ['Contrato 1: Não foi possível confirmar o resultado']],
      [{ codigo: 'PREVIA_DIVERGENTE', mensagem: 'Os títulos mudaram.' }, 'atencao', ['Contrato 1: Os títulos mudaram.']],
      [{ mensagem: 'Recusado.' }, 'error', ['Contrato 1: Recusado.']],
      [{ situacao: 'CONCLUIDO' }, 'info', ['Contrato 1: Títulos equalizados.']],
    ];
    for (const [op, tipo, textos] of casos) {
      const c = montar({}, {}); const fim = new Subject<any>(); c.alertService.info = jasmine.createSpy('info');
      c.adiantamentoContratoService.equalizar.and.returnValue(of({ id: 'e', situacao: 'PENDENTE', documentos: [] })); c.adiantamentoContratoService.aguardar = () => fim;
      await new Promise(r => setTimeout(r));
      Object.defineProperty(c, 'dialogosBloqueados', { value: [] }); c.ngOnDestroy(); fim.next({ id: 'e', situacao: 'ERRO', documentos: [], ...op });
      await new Promise(r => setTimeout(r));
      expect(c.alertService[tipo]).withContext(textos[0]).toHaveBeenCalledTimes(1);
      for (const texto of textos) expect(c.alertService[tipo].calls.mostRecent().args[0]).toContain(texto);
      expect(c.adiantamentoContratoService.previaEqualizacao).withContext(textos[0]).toHaveBeenCalledTimes(1);
      for (const leitura of ['carregarBoletos', 'recarregarBoletosBackground', 'carregarBoletosBanco']) expect(c[leitura]).withContext(leitura).not.toHaveBeenCalled();
      expect(c.equalizando).toBeFalse();
    }
  });
  it('falha no envio ou na espera: fora do contrato o aviso cita qual é; 401 é do interceptor', async () => {
    const casos: [string, any, 'info' | 'atencao', string][] = [
      ['equalizar', { status: 504 }, 'atencao', 'A operação pode ter sido enfileirada'], ['equalizar', { status: 409, error: { mensagem: 'Contrato ocupado' } }, 'atencao', 'Contrato ocupado'],
      ['aguardar', { status: 504 }, 'info', 'A equalização continua em andamento'], ['aguardar', { status: 401 }, 'info', '']];
    for (const [passo, erro, tipo, texto] of casos) for (const sair of [false, true]) {
      const c = montar({}, { situacao: 'PENDENTE' }); const resposta = new Subject<any>(); c.alertService.info = jasmine.createSpy('info');
      c.adiantamentoContratoService[passo] = () => resposta;
      await new Promise(r => setTimeout(r));
      if (sair) { Object.defineProperty(c, 'dialogosBloqueados', { value: [] }); c.ngOnDestroy(); }
      resposta.error(erro);
      const avisos = ['info', 'error', 'atencao'].flatMap(t => c.alertService[t].calls.allArgs().map(([dito]: string[]) => [t, dito]));
      expect(avisos.length).withContext(texto).toBe(texto ? 1 : 0);
      if (texto) { expect(avisos[0][0]).toBe(tipo); expect(avisos[0][1].startsWith((sair ? 'Contrato 1: ' : '') + texto)).withContext(avisos[0][1]).toBeTrue(); }
      expect(c.equalizando).toBeFalse();
    }
  });
  it('sem resposta ao pedido: pode ter entrado na fila, avisa e relê os adiantamentos; recusa mostra o motivo', async () => {
    for (const [erro, texto, releituras] of [[{ status: 0 }, 'pode ter sido enfileirada', 1], [{ status: 503, error: { mensagem: 'x' } }, 'antes de repetir', 1],
      [{ status: 409, error: { message: 'Contrato ocupado' } }, 'Contrato ocupado', 0]] as [any, string, number][]) {
      const c = montar({}, {}); c.adiantamentoContratoService.equalizar.and.returnValue(throwError(() => erro));
      await new Promise(r => setTimeout(r));
      expect(c.alertService.atencao.calls.mostRecent().args[0]).toContain(texto); expect(c.alertService.error).not.toHaveBeenCalled();
      expect(c.carregarBoletos).not.toHaveBeenCalled();
      expect(c.recarregarBoletosBackground).toHaveBeenCalledTimes(releituras);
      expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(releituras);
      expect(c.equalizando).toBeFalse();
    }
  });
  it('sair do contrato: a prévia atrasada não pergunta; a pergunta aberta fecha e, mesmo confirmada, nada é enviado', async () => {
    const chegando = new Subject<any>(); const c = montar({}, {}); await new Promise(r => setTimeout(r));
    c.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'fechar', 'error', 'atencao']); c.adiantamentoContratoService.equalizar.calls.reset();
    c.adiantamentoContratoService.previaEqualizacao.and.returnValue(chegando); c.equalizando = false;
    c.equalizarTitulos(); c.ngOnDestroy(); expect(chegando.observed).toBeFalse();
    chegando.next(previa); expect(c.alertService.confirm).not.toHaveBeenCalled(); expect(c.alertService.fechar).not.toHaveBeenCalled();

    for (const sair of [(d: any) => d.ngOnDestroy(), (d: any) => d.selected = { DocEntry: 2 }]) {
      let responder: (r: any) => void;
      const d = Object.create(VendaFuturaSingleComponent.prototype) as any; d.selected = { DocEntry: 1 };
      d.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'fechar']); d.alertService.confirm.and.returnValue(new Promise(r => responder = r));
      d.adiantamentoContratoService = { previaEqualizacao: () => of(previa), equalizar: jasmine.createSpy('equalizar') };
      d.equalizarTitulos(); expect(d.alertService.confirm.calls.mostRecent().args[0]).toContain('Total do contrato 1:');
      sair(d); responder!({ isConfirmed: true }); await Promise.resolve();
      expect(d.adiantamentoContratoService.equalizar).not.toHaveBeenCalled(); expect(d.equalizando).toBeFalse();
      expect(d.alertService.fechar).toHaveBeenCalledTimes(d.saiu ? 1 : 0);
    }
  });
  it('prévia que falha fica escrita na tela, com o motivo quando ele vem; 401 é do interceptor', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.selected = { DocEntry: 1 };
    c.alertService = jasmine.createSpyObj('AlertService', ['error', 'atencao', 'info']);
    c.adiantamentoContratoService = { previaEqualizacao: jasmine.createSpy('previa') };
    const falhar = (erro: any) => { c.adiantamentoContratoService.previaEqualizacao.and.returnValue(throwError(() => erro)); c.equalizarTitulos(); expect(c.equalizando).toBeFalse(); return c.erroEqualizacao; };
    expect(falhar({ status: 504, error: null })).toBe('Não foi possível consultar a prévia da equalização.');
    expect(falhar({ status: 409, error: { message: 'Contrato ocupado.' } })).toBe('Contrato ocupado.');
    expect(falhar({ status: 401 })).toBeNull();
    falhar({ status: 504 }); const lenta = new Subject(); c.adiantamentoContratoService.previaEqualizacao.and.returnValue(lenta); c.equalizarTitulos(); expect(c.erroEqualizacao).toBeNull();
    expect(c.consultandoEqualizacao).toBeTrue(); lenta.error({ status: 504 }); expect(c.consultandoEqualizacao).toBeFalse();
    for (const alerta of ['error', 'atencao', 'info']) expect(c.alertService[alerta]).not.toHaveBeenCalled();
  });
  it('retomada avisa e permite concluir mesmo sem títulos novos ou a cancelar', async () => {
    const c = montar({ retomada: true, novos: [], assinatura: 'r' }, { situacao: 'CONCLUIDO' });
    c.alertService.info = jasmine.createSpy('info');
    expect(c.alertService.confirm.calls.mostRecent().args[0]).toContain('foi interrompida');
    await new Promise(r => setTimeout(r));
    expect(c.adiantamentoContratoService.equalizar).toHaveBeenCalledOnceWith(1, 'r');
    expect(c.carregarBoletos).toHaveBeenCalledTimes(1);
    expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(1);
  });
  it('sucesso separa adiantamentos do plano de devoluções desta tentativa e aponta o histórico; sem documentos, não', async () => {
    const texto = async (documentos: any[]) => {
      const c = montar({}, { situacao: 'CONCLUIDO', documentos }); c.alertService.info = jasmine.createSpy('info');
      await new Promise(r => setTimeout(r));
      return c.alertService.info.calls.mostRecent().args[0];
    };
    expect(await texto([{ tipo: 'DEVOLUCAO', docEntry: 5, docNum: 50 }, { tipo: 'ADIANTAMENTO', docEntry: 6, docNum: 60 }])).toBe(
      'Títulos equalizados.\nDevoluções: Nº 50 (DocEntry 5).\nAdiantamentos novos: Nº 60 (DocEntry 6).\n' +
      'Adiantamentos do plano e devoluções feitas nesta tentativa. Todos os documentos estão na aba Histórico.');
    expect(await texto([])).toBe('Títulos equalizados.');
  });
  it('resultado desconhecido é aviso para conferir, não recusa', async () => {
    const c = montar({}, { codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Resultado desconhecido (java.net.X).' });
    await new Promise(r => setTimeout(r));
    const texto = c.alertService.atencao.calls.mostRecent().args[0];
    expect(texto).toContain('pode ter sido gravada. Confira os adiantamentos antes de repetir'); expect(texto).not.toContain('java');
    expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.recarregarBoletosBackground).toHaveBeenCalledTimes(1);
    expect(c.carregarBoletos).not.toHaveBeenCalled(); expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(1);
  });
  it('gravação parcial lista o que foi feito e orienta a executar de novo', async () => {
    const c = montar({}, { codigo: 'GRAVADO_PARCIAL', mensagem: 'Emissão falhou.', documentos: [{ tipo: 'DEVOLUCAO', docEntry: 5, docNum: 50 }] });
    await new Promise(r => setTimeout(r));
    const texto = c.alertService.atencao.calls.mostRecent().args[0];
    expect(texto).toContain('Documentos já gravados (devoluções, só as desta tentativa):\n• Devolução Nº 50 (DocEntry 5)'); expect(texto).toContain('de novo');
    expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.recarregarBoletosBackground).toHaveBeenCalledTimes(1);
    expect(c.carregarBoletos).not.toHaveBeenCalled(); expect(c.carregarBoletosBanco).toHaveBeenCalledTimes(1);
  });
});

describe('VendaFuturaSingleComponent - recusa ao baixar nota e vincular devolução', () => {
  for (const chave of ['mensagem', 'message']) {
    it(`mostra o texto que vem em "${chave}"`, async () => {
      const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
      const erro = { status: 400, error: { [chave]: 'A nota não é deste contrato' } };
      c.selected = { DocEntry: 1, U_status: 'aberto' }; c.vincularDevolucaoDocNum = 40; c.vincularNotaSaidaDocEntry = 50;
      c.alertService = { confirm: () => Promise.resolve({ isConfirmed: true }), confirmWithInput: () => Promise.resolve({ isConfirmed: true, value: '1' }),
        loading: () => Promise.reject(erro), info: jasmine.createSpy('info'), error: jasmine.createSpy('error') };
      c.vendaFuturaService = { baixarComSpread: () => of(null), vincularDevolucao: () => of(null) };
      c.baixarComSpread(9, 90, 0.72); await new Promise(r => setTimeout(r));
      c.confirmarVincularDevolucao(); await new Promise(r => setTimeout(r));
      expect(c.alertService.error.calls.allArgs()).toEqual([['A nota não é deste contrato'], ['A nota não é deste contrato']]);
      expect(c.vinculandoDevolucao).toBeFalse();
    });
  }
  it('boleto em PDF: faz o download; a recusa mostra o texto que veio como Blob', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; const clicar = spyOn(HTMLAnchorElement.prototype, 'click');
    let resposta: any = of(new Blob(['%PDF'])); const get = jasmine.createSpy('get').and.callFake(() => resposta);
    c.vendaFuturaService = new VendaFuturaService({ getHost: () => 'http://back' } as any, { get } as any);
    c.selected = { DocEntry: 7 }; c.alertService = { atencao: jasmine.createSpy('atencao') };
    const parcela = { DocEntry: 5, DocNum: '50', InstallmentId: 2, DocStatus: 'O' };
    c.downloadBoletoPdf(parcela);
    expect(get.calls.mostRecent().args[0]).toBe('http://back/contrato-venda-futura/7/adiantamentos/5/parcelas/2/boleto');
    expect(clicar).toHaveBeenCalledTimes(1); expect(c.pdfEmDownload).toBeNull(); expect(c.alertService.atencao).not.toHaveBeenCalled();
    resposta = throwError(() => ({ status: 404, error: new Blob(['{"mensagem":"Não há boleto ativo para esta parcela."}']) }));
    c.downloadBoletoPdf(parcela); await new Promise(r => setTimeout(r, 20));
    expect(c.alertService.atencao).toHaveBeenCalledOnceWith('Não há boleto ativo para esta parcela.'); expect(c.pdfEmDownload).toBeNull();
    resposta = throwError(() => ({ status: 504, error: new Blob(['<html>']) }));
    c.downloadBoletoPdf(parcela); await new Promise(r => setTimeout(r, 20));
    expect(c.alertService.atencao).toHaveBeenCalledWith('Não foi possível fazer o download do boleto em PDF. Tente de novo.');
  });
  it('o spread sugerido é a diferença real, aceito com vírgula; valor inválido ou acima de R$ 1,00 não vai ao servidor', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; let digitado = '0,25';
    c.selected = { DocEntry: 1, U_status: 'aberto' }; c.recarregar = () => {};
    const confirmWithInput = jasmine.createSpy('confirmWithInput').and.callFake(() => Promise.resolve({ isConfirmed: true, value: digitado }));
    c.alertService = { confirmWithInput, loading: () => Promise.resolve(), info: jasmine.createSpy('info') };
    c.vendaFuturaService = { baixarComSpread: jasmine.createSpy('baixarComSpread') };
    c.baixarComSpread(9, 90, 0.72); await new Promise(r => setTimeout(r));
    expect(confirmWithInput.calls.mostRecent().args[2].inputValue).toBe('0,72'); expect(confirmWithInput.calls.mostRecent().args[0]).toContain('Faltam R$ 0,72');
    expect(c.vendaFuturaService.baixarComSpread).toHaveBeenCalledOnceWith(9, 0.25);
    for (digitado of ['', 'abc', '0', '-1', '1,01']) { c.baixarComSpread(9, 90, 0.72); await new Promise(r => setTimeout(r)); }
    expect(c.vendaFuturaService.baixarComSpread).toHaveBeenCalledTimes(1);
    expect(c.alertService.info).toHaveBeenCalledWith('Spread inválido.'); expect(c.alertService.info).toHaveBeenCalledWith('O spread não pode passar de R$ 1,00.');
    confirmWithInput.calls.reset(); c.alertService.atencao = jasmine.createSpy('atencao'); c.baixarComSpread(9, 90, 250);
    expect(confirmWithInput).not.toHaveBeenCalled(); expect(c.alertService.atencao.calls.mostRecent().args[0]).toContain('Faltam R$ 250,00');
  });
  it('a baixa com spread só aparece quando os adiantamentos não cobrem a nota', () => {
    const nota = (Diferenca: number, extra = {}) => Object.assign(new EntregaPendenteBaixa(), { DocEntry: 9, TemAdiantamento: true, ValorAplicavel: 100, Diferenca, ...extra });
    expect(nota(0.72).getActions().length).toBe(1); expect(nota(0.72).orientacao).toBe('');
    expect(nota(0).getActions()).toEqual([]); expect(nota(0).orientacao).toContain('Correção de pendências');
    expect(nota(100, { ValorAplicavel: 0 }).getActions()).toEqual([]); expect(nota(100, { ValorAplicavel: 0 }).orientacao).toContain('Sem adiantamento pago');
  });
  it('sem resposta do servidor a gravação pode ter terminado: avisa e relê o contrato; 401 é do interceptor', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; let erro: any = { status: 504, error: null };
    c.selected = { DocEntry: 1, U_status: 'aberto' }; c.vincularDevolucaoDocNum = 40; c.vincularNotaSaidaDocEntry = 50;
    c.alertService = { confirm: () => Promise.resolve({ isConfirmed: true }), confirmWithInput: () => Promise.resolve({ isConfirmed: true, value: '1' }),
      loading: () => Promise.reject(erro), error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') };
    c.vendaFuturaService = { baixarComSpread: () => of(null), vincularDevolucao: () => of(null) };
    c.recarregar = jasmine.createSpy('recarregar'); c.vincularDevolucaoModal = { closeModal: jasmine.createSpy('fechar') };
    c.baixarComSpread(9, 90, 0.72); await new Promise(r => setTimeout(r));
    c.confirmarVincularDevolucao(); await new Promise(r => setTimeout(r));
    const textos = c.alertService.atencao.calls.allArgs().map((a: any[]) => a[0]);
    expect(textos[0]).toContain('se a nota foi baixada'); expect(textos[1]).toContain('se a devolução foi vinculada');
    expect(c.recarregar).toHaveBeenCalledTimes(2); expect(c.vincularDevolucaoModal.closeModal).toHaveBeenCalledTimes(1);
    erro = { status: 401 }; c.confirmarVincularDevolucao(); await new Promise(r => setTimeout(r));
    expect(c.alertService.atencao).toHaveBeenCalledTimes(2); expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.vinculandoDevolucao).toBeFalse();
  });
  it('500 com texto: um passo pode ter sido gravado antes da falha, então mostra o erro e relê o contrato', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1, U_status: 'aberto' }; c.vincularDevolucaoDocNum = 40; c.vincularNotaSaidaDocEntry = 50;
    c.alertService = { confirm: () => Promise.resolve({ isConfirmed: true }), loading: () => Promise.reject({ status: 500, error: { mensagem: 'Período fechado' } }),
      error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') };
    c.vendaFuturaService = { vincularDevolucao: () => of(null) }; c.recarregar = jasmine.createSpy('recarregar');
    c.confirmarVincularDevolucao(); await new Promise(r => setTimeout(r));
    const [texto] = c.alertService.error.calls.mostRecent().args;
    expect(texto).toContain('Período fechado'); expect(texto).toContain('pode ter sido gravada');
    expect(c.recarregar).toHaveBeenCalledTimes(1); expect(c.alertService.atencao).not.toHaveBeenCalled(); expect(c.vinculandoDevolucao).toBeFalse();
  });
  describe('consultar PIX', () => {
    const [aberto, pago] = [{ DocEntry: 1, InstallmentId: 1, DocStatus: 'O' }, { DocEntry: 2, InstallmentId: 1, DocStatus: 'C', U_pix_reference: 'ref' }] as BoletoVf[];
    const montar = () => {
      const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.pixConsultandoMap = {}; const respostas: Subject<any>[] = [];
      c.modalPagamentoPix = jasmine.createSpyObj('ModalComponent', ['openModal', 'closeModal']); c.alertService = jasmine.createSpyObj('AlertService', ['error', 'atencao', 'info']);
      c.recarregarBoletosBackground = jasmine.createSpy('recarregar');
      const http = { get: jasmine.createSpy('get').and.callFake(() => { const r = new Subject<any>(); respostas.push(r); return r; }) };
      c.pixService = new PixService({ getHost: () => '' } as any, http as any);
      return { c, http, respostas };
    };
    it('erro fecha o diálogo e mostra um só alerta, com o motivo do servidor; 401 é do interceptor', () => {
      const { c, http, respostas } = montar();
      const falhar = (boleto: BoletoVf, erro: any) => { c.consultarPix(boleto); respostas[respostas.length - 1].error(erro); expect(c.pagamentoPixLoading).toBeFalse(); expect(c.isConsultando(boleto)).toBeFalse(); };
      falhar(aberto, { status: 403, error: { mensagem: 'Sem acesso a este contrato.' } });
      expect(c.modalPagamentoPix.closeModal).toHaveBeenCalledTimes(1); expect(c.alertService.atencao).toHaveBeenCalledOnceWith('Sem acesso a este contrato.');
      falhar(pago, { status: 504, error: null });
      expect(c.alertService.atencao.calls.mostRecent().args[0]).toBe('Não foi possível consultar o pagamento. Tente novamente.');
      falhar(aberto, { status: 401 });
      expect(c.modalPagamentoPix.closeModal).toHaveBeenCalledTimes(3); expect(c.alertService.atencao).toHaveBeenCalledTimes(2);
      expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.alertService.info).not.toHaveBeenCalled(); expect(c.recarregarBoletosBackground).not.toHaveBeenCalled();
      expect(http.get.calls.allArgs().map(a => a[1].context.get(SCREEN_SHOWS_ERRORS))).toEqual([true, true, true]);
    });
    it('adiantamento encerrado: a consulta é só ao banco, e pago não aparece como baixado', () => {
      const { c, respostas } = montar();
      const texto = (boleto: BoletoVf) => {
        c.consultarPix(boleto); respostas[respostas.length - 1].next({ paid: true }); respostas[respostas.length - 1].complete();
        return Object.assign(new StatusPagamentoPixComponent(), { pagamento: c.pagamentoPixData }).situacao.texto;
      };
      expect(texto(pago)).toBe('Pago no banco. A baixa no SAP não foi conferida aqui.'); expect(texto(aberto)).toBe('Pago');
    });
    it('consultar outra parcela abandona a anterior, que não aparece nem fecha o diálogo; sucesso relê os adiantamentos', () => {
      const { c, respostas } = montar();
      c.consultarPix(aberto); c.consultarPix(pago);
      expect(respostas[0].observed).toBeFalse(); expect(c.isConsultando(aberto)).toBeFalse(); expect(c.isConsultando(pago)).toBeTrue();
      respostas[1].next({ txId: 'b' }); respostas[1].complete();
      expect(c.pagamentoPixData.txId).toBe('b'); expect(c.modalPagamentoPix.closeModal).not.toHaveBeenCalled(); expect(c.recarregarBoletosBackground).toHaveBeenCalledTimes(1);
    });
  });
  describe('gerar PIX pelo menu', () => {
    const parcela = (b: Partial<BoletoVf>) => ({ DocEntry: 1, DocNum: '501', InstallmentId: 1, DocStatus: 'O', DocDueDate: '2027-01-15', ValorTitulo: 1000, PaidToDate: 0, ...b }) as BoletoVf;
    const montar = (boletos: BoletoVf[]) => {
      const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.selected = { DocEntry: 700, U_status: 'aberto' }; c.boletos = boletos;
      let responder: (r: any) => void; c.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'fechar']);
      c.alertService.confirm.and.callFake(() => new Promise(r => responder = r));
      const resposta = new Subject<BoletoVf[]>(); c.downPaymentService = { gerarPixContrato: jasmine.createSpy('gerar').and.returnValue(resposta) };
      return { c, gerar: c.downPaymentService.gerarPixContrato as jasmine.Spy, resposta, responder: async (isConfirmed: boolean) => { responder({ isConfirmed }); await Promise.resolve(); },
        texto: () => (c.alertService.confirm.calls.mostRecent().args[0] as string).replace(/\u00a0/g, ' ') };
    };
    it('só pergunta: nada é enviado antes do "Gerar PIX", e "Voltar" não envia', async () => {
      const { c, gerar, responder, texto } = montar([parcela({})]);
      c.confirmarGerarPix(true); expect(gerar).not.toHaveBeenCalled();
      expect(texto()).toContain('Modo: Com juros'); expect(texto()).toContain('Adiantamento Nº 501, parcela 1 · venc. 15/01/2027 · Valor da parcela: R$ 1.000,00');
      expect(texto()).toContain('O valor com juros é calculado ao gerar');
      expect(c.alertService.confirm.calls.mostRecent().args.slice(1)).toEqual(['Gerar PIX', false, 'Voltar', true]);
      await responder(false); expect(gerar).not.toHaveBeenCalled();
      c.confirmarGerarPix(false); expect(texto()).toContain('Modo: Sem juros'); expect(texto()).not.toContain('O valor com juros'); expect(texto()).toContain('Os juros por atraso não serão cobrados.');
      await responder(true); expect(gerar).toHaveBeenCalledOnceWith(700, false);
    });
    it('clique duplo: uma pergunta e um envio só', async () => {
      const { c, gerar, responder, resposta } = montar([parcela({})]);
      c.confirmarGerarPix(true); c.confirmarGerarPix(false); expect(c.alertService.confirm).toHaveBeenCalledTimes(1);
      await responder(true); c.confirmarGerarPix(true); c.gerarPixContrato(true);
      expect(gerar).toHaveBeenCalledTimes(1); expect(c.alertService.confirm).toHaveBeenCalledTimes(1);
      resposta.next([]); resposta.complete(); expect(c.gerarPixLoading).toBeFalse();
    });
    it('lista só as parcelas sem PIX válido', () => {
      const { c, texto } = montar([parcela({}), parcela({ DocEntry: 3, DocNum: '503', U_pix_reference: 'r', U_pix_consultar_ate: '2999-01-01T00:00:00-04:00' }), parcela({ DocEntry: 4, DocNum: '504', DocStatus: 'C' }),
        parcela({ DocEntry: 6, DocNum: '506', StatusPagamento: 'PAGO', PaidToDate: 999.99 })]);
      c.confirmarGerarPix(true);
      expect(texto()).toContain('Nº 501'); for (const fora of ['503', '504', '506', 'se o atual já venceu']) expect(texto()).not.toContain(fora);
    });
    it('todo valor é o nominal da parcela, nunca quanto falta: o saldo é do SAP', () => {
      const casos: [string, Partial<BoletoVf>[]][] = [
        ['pagamento e status desconhecidos', [{ PaidToDate: undefined, StatusPagamento: null }]],
        ['parcela única paga em parte', [{ PaidToDate: 400, StatusPagamento: 'PARCIAL' }]],
        ['uma parcela já paga num adiantamento pago em parte', [{ PaidToDate: 1000, StatusPagamento: 'PARCIAL' }, { InstallmentId: 2, PaidToDate: 1000, StatusPagamento: 'PARCIAL' }]],
      ];
      for (const [caso, parcelas] of casos) for (const comJuros of [true, false]) {
        const { c, texto } = montar(parcelas.map(parcela)); c.confirmarGerarPix(comJuros);
        expect(texto().match(/R\$ [\d.,]+/g)).withContext(caso).toEqual(parcelas.map(() => 'R$ 1.000,00'));
        expect(texto().match(/Valor da parcela: R\$/g).length).withContext(caso).toBe(parcelas.length);
        expect(texto()).withContext(caso).toContain('O SAP confere o saldo e calcula a cobrança ao gerar.'); expect(texto()).withContext(caso).not.toContain('falta');
      }
    });
    it('sem o valor da parcela (ausente ou zero), diz que não tem', () => {
      const { c, texto } = montar([parcela({ ValorTitulo: undefined }), parcela({ InstallmentId: 2, ValorTitulo: 0 })]); c.confirmarGerarPix(true);
      expect(texto().match(/Valor da parcela indisponível/g).length).toBe(2); expect(texto()).not.toContain('R$');
    });
    it('sem parcela no SAP, o valor que vem é o do adiantamento: diz isso e não mostra valor', () => {
      for (const InstallmentId of [null, undefined]) {
        const { c, texto } = montar([parcela({ InstallmentId, ValorTitulo: 1200 })]); c.confirmarGerarPix(true);
        expect(texto()).toContain('• Adiantamento Nº 501 · venc. 15/01/2027 · Sem parcela identificada no SAP\n');
        expect(texto()).not.toContain('R$'); expect(texto()).not.toContain('Valor da parcela');
      }
    });
    it('PIX sem validade gravada: avisa que o servidor pode gerar outro', () => {
      const { c, texto } = montar([parcela({}), parcela({ DocEntry: 2, DocNum: '502', U_pix_reference: 'r' })]); c.confirmarGerarPix(true);
      expect(texto()).toContain('Também recebe um novo PIX, se o atual já venceu: Nº 502, parcela 1.');
    });
    it('sair do contrato com a pergunta aberta não gera', async () => {
      const { c, gerar, responder } = montar([parcela({})]);
      c.confirmarGerarPix(true); c.selected = { DocEntry: 701, U_status: 'aberto' }; await responder(true); expect(gerar).not.toHaveBeenCalled();
    });
  });
  it('gerar PIX: um só alerta; sem resposta, relê os adiantamentos', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.selected = { DocEntry: 1, U_status: 'aberto' };
    c.alertService = jasmine.createSpyObj('AlertService', ['error', 'atencao', 'info']); c.carregarBoletos = jasmine.createSpy('carregarBoletos');
    const falhar = (erro: any) => { c.downPaymentService = { gerarPixContrato: () => throwError(() => erro) }; c.gerarPixContrato(); expect(c.gerarPixLoading).toBeFalse(); };
    falhar({ status: 400, error: { mensagem: 'Banco recusou.' } });
    expect(c.alertService.error).toHaveBeenCalledOnceWith('Banco recusou.'); expect(c.carregarBoletos).not.toHaveBeenCalled();
    falhar({ status: 504, error: null });
    expect(c.alertService.atencao.calls.mostRecent().args[0]).toContain('confira antes de repetir'); expect(c.carregarBoletos).toHaveBeenCalledTimes(1);
    falhar({ status: 401 }); expect(c.alertService.error).toHaveBeenCalledTimes(1); expect(c.alertService.atencao).toHaveBeenCalledTimes(1); expect(c.alertService.info).not.toHaveBeenCalled();
  });
});

describe('VendaFuturaSingleComponent - falhas por aba', () => {
  it('nota toda devolvida: retoma a devolução guardada neste navegador, ou confere no SAP se outra parou no meio', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    const nota = (DocEntry: number, devolvido: any) => ({ DocEntry, DocObjectCode: 'oInvoices', devolvido, DocumentLines: [{ ItemCode: 'A', Quantity: '10' }] });
    const completo = { itens: [{ item: 'A', faturado: 10, devolvido: 10, disponivel: 0 }], completo: true };
    c.selected = { DocEntry: 100 }; c.atualizarBloqueioDasLinhas = () => undefined;
    c.vendaFuturaService = { getEntregas: () => of([nota(58665, completo), nota(59002, completo), nota(3, null)]) };
    c.devolucaoEntrega = { temPendente: jasmine.createSpy().and.callFake((_contrato: number, id: number) => id === 59002) };
    DocumentLines.podeEmitirDevolucao = true;
    try {
      c.carregarEntregas();
      expect(c.entregas.map((l: DocumentLines) => l.getActions().map(a => a.label))).toEqual([['Conferir devolução'], ['Retomar devolução'], ['Emitir devolução']]);
      expect(c.devolucaoEntrega.temPendente.calls.allArgs()).toEqual([[100, 58665], [100, 59002]]);
    } finally { DocumentLines.podeEmitirDevolucao = false; }
  });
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
  const previa = { contrato: 1, status: 'aberto', devolver: [{ docEntry: 3, docNum: 30, vencimento: '2027-01-15', valor: 250 }], bloqueios: [] as string[] };
  const montar = (extra: any = {}, confirmado = true) => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1, U_status: 'aberto' };
    c.alertService = jasmine.createSpyObj('AlertService', ['confirm', 'info', 'error', 'atencao']);
    c.alertService.confirm.and.resolveTo({ isConfirmed: confirmado });
    c.vendaFuturaService = {
      previaEncerramento: jasmine.createSpy('previa').and.returnValue(of({ ...previa, ...extra })),
      encerrarContrato: jasmine.createSpy('encerrar').and.returnValue(of({ id: 'x', situacao: 'PENDENTE' })),
      aguardarEncerramento: jasmine.createSpy('aguardar').and.returnValue(of({ id: 'x', situacao: 'CONCLUIDO', documentos: [] })),
    };
    c.recarregar = jasmine.createSpy('recarregar');
    return c;
  };
  const executar = async (c: any) => { c.encerrarContrato(); await Promise.resolve(); await Promise.resolve(); };

  it('mostra os adiantamentos a devolver, acompanha a operação e recarrega', async () => {
    const c = montar();
    await executar(c);
    const [texto, , destrutiva, sair] = c.alertService.confirm.calls.mostRecent().args;
    expect(sair).toBe('Voltar');
    expect(texto).toContain('Nº 30 · venc. 15/01/2027'); expect(texto).toContain('250,00'); expect(destrutiva).toBeTrue();
    expect(c.vendaFuturaService.aguardarEncerramento).toHaveBeenCalled();
    expect(c.alertService.info).toHaveBeenCalledWith('Contrato cancelado com sucesso.');
    expect(c.recarregar).toHaveBeenCalled(); expect(c.encerrando).toBeFalse();
  });
  it('resultado desconhecido pede para conferir o contrato recarregado antes de repetir', async () => {
    const c = montar();
    c.vendaFuturaService.aguardarEncerramento.and.returnValue(of({ id: 'x', situacao: 'ERRO', codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'x', documentos: [] }));
    await executar(c);
    expect(c.alertService.atencao.calls.mostRecent().args[0]).toContain('Não foi possível confirmar o cancelamento');
    expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.recarregar).toHaveBeenCalledTimes(1); expect(c.encerrando).toBeFalse();
  });
  describe('prévia que demora (409 EM_ANDAMENTO)', () => {
    const demora = { status: 409, error: { message: 'A consulta está demorando.', codigo: 'EM_ANDAMENTO' } };
    /** Responde EM_ANDAMENTO nas primeiras `vezes` consultas; depois, `fim`. */
    const lenta = (c: any, vezes: number, fim: () => any = () => of(previa)) => {
      const consultas = jasmine.createSpy('GET');
      c.vendaFuturaService.previaEncerramento.and.returnValue(defer(() => { consultas(); return consultas.calls.count() <= vezes ? throwError(() => demora) : fim(); }));
      return consultas;
    };
    it('repete a consulta, mostrando que está consultando, e então pergunta', fakeAsync(() => {
      const c = montar({}, false); const consultas = lenta(c, 5);
      c.encerrarContrato();
      expect(c.consultandoEncerramento).toBeTrue(); expect(c.encerrando).toBeTrue(); expect(consultas).toHaveBeenCalledTimes(1);
      tick(499); expect(consultas).toHaveBeenCalledTimes(1);
      c.encerrarContrato(); // outro clique não abre outra consulta
      tick(1); expect(consultas).toHaveBeenCalledTimes(2);
      tick(8000); expect(consultas).toHaveBeenCalledTimes(6);
      expect(c.alertService.confirm).toHaveBeenCalledTimes(1); expect(c.consultandoEncerramento).toBeFalse();
      expect(c.encerramentoDemorou).toBeFalse(); expect(c.alertService.error).not.toHaveBeenCalled();
      flushMicrotasks(); expect(c.encerrando).toBeFalse();
    }));
    it('depois de cinco repetições para e oferece tentar de novo, sem alerta de erro', fakeAsync(() => {
      const c = montar(); const consultas = lenta(c, 6);
      c.encerrarContrato(); tick(60000);
      expect(consultas).toHaveBeenCalledTimes(6); expect(c.encerramentoDemorou).toBeTrue();
      expect([c.encerrando, c.consultandoEncerramento]).toEqual([false, false]);
      expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.alertService.confirm).not.toHaveBeenCalled();
      c.encerrarContrato(); expect(c.encerramentoDemorou).toBeFalse(); expect(c.alertService.confirm).toHaveBeenCalledTimes(1); flushMicrotasks();
    }));
    it('409 sem código é recusa: não repete', fakeAsync(() => {
      const c = montar(); const consultas = lenta(c, 0, () => throwError(() => ({ status: 409, error: { message: 'Contrato ocupado.' } })));
      c.encerrarContrato(); tick(60000);
      expect(consultas).toHaveBeenCalledTimes(1); expect(c.alertService.error).toHaveBeenCalledOnceWith('Contrato ocupado.');
      expect(c.encerramentoDemorou).toBeFalse(); expect(c.consultandoEncerramento).toBeFalse();
    }));
    it('sair do contrato para a consulta; trocar de contrato descarta a resposta', fakeAsync(() => {
      const saiu = montar(); const consultas = lenta(saiu, 1);
      saiu.encerrarContrato(); saiu.ngOnDestroy(); tick(60000);
      expect(consultas).toHaveBeenCalledTimes(1); expect(saiu.alertService.confirm).not.toHaveBeenCalled();
      const trocou = montar(); lenta(trocou, 1);
      trocou.encerrarContrato(); trocou.selected = { DocEntry: 2, U_status: 'aberto' }; tick(60000);
      expect(trocou.alertService.confirm).not.toHaveBeenCalled(); expect(trocou.encerrando).toBeFalse();
    }));
    it('tela: as consultas e a geração de adiantamentos exibem seus indicadores de carregamento', () => {
      const servicos = [DownPaymentService, AlertService, VendaFuturaService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService];
      TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent], schemas: [NO_ERRORS_SCHEMA],
        providers: [...servicos.map(provide => ({ provide, useValue: {} })), { provide: AuthService, useValue: { hasRole: () => true } }] });
      spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
      const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance; const tela: HTMLElement = f.nativeElement;
      c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' }); c.consultandoEncerramento = c.consultandoEqualizacao = true; c.loadingCriaBoletos = true; c.faseEmissao = 'PREVIA';
      f.detectChanges();
      for (const seletor of ['.consulta-encerramento', '.consulta-equalizacao', '.overlay-emissao']) {
        expect(tela.querySelector(`${seletor} .fa-spin`)).not.toBeNull();
      }
      expect(tela.querySelector('.overlay-emissao').textContent).toContain('Conferindo os adiantamentos');
      c.faseEmissao = 'GERANDO'; f.detectChanges();
      expect(tela.querySelector('.overlay-emissao .fa-spin')).not.toBeNull();
      expect(tela.querySelector('.overlay-emissao').textContent).toContain('Gerando adiantamentos');
    });
    it('tela: mostra a consulta em andamento e, no fim, o aviso com o botão', () => {
      const servicos = [DownPaymentService, AlertService, VendaFuturaService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService];
      TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent], schemas: [NO_ERRORS_SCHEMA],
        providers: [...servicos.map(provide => ({ provide, useValue: {} })), { provide: AuthService, useValue: { hasRole: () => true } }] });
      spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
      const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance; const tela: HTMLElement = f.nativeElement;
      const encerrar = spyOn(c, 'encerrarContrato');
      c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' }); c.consultandoEncerramento = c.encerrando = true; f.detectChanges();
      expect(tela.querySelector('.consulta-encerramento').textContent).toContain('Consultando'); expect(tela.querySelector('.encerramento-demorou')).toBeNull();
      expect(tela.querySelector('.cancelar-contrato').textContent).toContain('Consultando...');
      c.consultandoEncerramento = c.encerrando = false; c.encerramentoDemorou = true; f.detectChanges();
      expect(tela.querySelector('.consulta-encerramento')).toBeNull();
      tela.querySelector<HTMLButtonElement>('.encerramento-demorou button').click(); expect(encerrar).toHaveBeenCalledTimes(1);
      const equalizar = spyOn(c, 'equalizarTitulos'); expect(tela.querySelector('.erro-equalizacao')).toBeNull();
      c.erroEqualizacao = 'Contrato ocupado.'; f.detectChanges(); expect(tela.querySelector('.erro-equalizacao').textContent).toContain('Contrato ocupado.');
      tela.querySelector<HTMLButtonElement>('.erro-equalizacao button').click(); expect(equalizar).toHaveBeenCalledTimes(1);
      const emitir = spyOn(c, 'confirmEmitirBoletos'); expect(tela.querySelector('.emissao-demorou')).toBeNull();
      c.emissaoDemorou = true; f.detectChanges();
      tela.querySelector<HTMLButtonElement>('.emissao-demorou button').click(); expect(emitir).toHaveBeenCalledTimes(1);
    });
  });
  it('401 na prévia, no envio ou no acompanhamento fica com o interceptor: sem outro alerta nem releitura', async () => {
    for (const passo of ['previaEncerramento', 'encerrarContrato', 'aguardarEncerramento']) {
      const c = montar(); c.vendaFuturaService[passo].and.returnValue(throwError(() => ({ status: 401, error: { mensagem: 'x' } })));
      await executar(c);
      expect(c.vendaFuturaService[passo]).toHaveBeenCalled(); expect(c.encerrando).toBeFalse();
      expect(c.alertService.error).not.toHaveBeenCalled(); expect(c.alertService.atencao).not.toHaveBeenCalled(); expect(c.recarregar).not.toHaveBeenCalled();
    }
  });
  it('bloqueio da prévia ou desistência não envia nada', async () => {
    const bloqueado = montar({ bloqueios: ['Boleto 30 ativo no banco.'] });
    await executar(bloqueado);
    expect(bloqueado.alertService.atencao.calls.mostRecent().args[0]).toContain('Boleto 30 ativo no banco.');
    expect(bloqueado.alertService.confirm).not.toHaveBeenCalled();
    const desistiu = montar({}, false);
    await executar(desistiu);
    for (const c of [bloqueado, desistiu]) {
      expect(c.vendaFuturaService.encerrarContrato).not.toHaveBeenCalled(); expect(c.encerrando).toBeFalse();
    }
  });
  it('sucesso com notas diz que são desta tentativa e aponta o histórico', async () => {
    const c = montar();
    c.vendaFuturaService.encerrarContrato.and.returnValue(of({ id: 'x', situacao: 'CONCLUIDO', documentos: [
      { tipo: 'DEVOLUCAO', docEntry: 9, docNum: 90 }, { tipo: 'DEVOLUCAO', docEntry: 10, docNum: null }] }));
    await executar(c);
    const [texto, titulo] = c.alertService.atencao.calls.mostRecent().args;
    expect(titulo).toBe('Contrato cancelado com sucesso');
    expect(texto).toBe('Notas de crédito geradas nesta tentativa:\n• Nº 90 (DocEntry 9)\n• Nº - (DocEntry 10)\n' +
      'Todos os adiantamentos devolvidos estão na aba Histórico.');
  });
  it('contrato já cancelado (200) conclui sem consultar a operação', async () => {
    const c = montar();
    c.vendaFuturaService.encerrarContrato.and.returnValue(of({ id: 'x', situacao: 'CONCLUIDO', documentos: [] }));
    await executar(c);
    expect(c.vendaFuturaService.aguardarEncerramento).not.toHaveBeenCalled(); expect(c.recarregar).toHaveBeenCalled();
  });
  it('gravação parcial não anuncia sucesso e orienta a repetir', async () => {
    const c = montar();
    c.vendaFuturaService.aguardarEncerramento.and.returnValue(of({ id: 'x', situacao: 'ERRO', codigo: 'GRAVADO_PARCIAL', mensagem: 'Falhou no segundo.',
      documentos: [{ tipo: 'DEVOLUCAO', docEntry: 9, docNum: 90 }] }));
    await executar(c);
    const texto = c.alertService.atencao.calls.mostRecent().args[0];
    expect(texto).toContain('Nº 90 (DocEntry 9)'); expect(texto).toContain('ainda não foi cancelado');
    expect(c.alertService.info).not.toHaveBeenCalled(); expect(c.recarregar).toHaveBeenCalled();
  });
  it('recusa mostra o motivo; sem resposta avisa que o resultado é incerto e recarrega', async () => {
    const recusado = montar();
    recusado.vendaFuturaService.encerrarContrato.and.returnValue(throwError(() => ({ status: 403, error: { mensagem: 'Sem acesso a este contrato' } })));
    await executar(recusado);
    expect(recusado.alertService.atencao).toHaveBeenCalledWith('Sem acesso a este contrato', 'Contrato não cancelado'); expect(recusado.recarregar).not.toHaveBeenCalled();
    const semResposta = montar();
    semResposta.vendaFuturaService.encerrarContrato.and.returnValue(throwError(() => ({ status: 0 })));
    await executar(semResposta);
    expect(semResposta.alertService.atencao.calls.mostRecent().args[0]).toContain('Não foi possível confirmar'); expect(semResposta.recarregar).toHaveBeenCalled();
    for (const c of [recusado, semResposta]) { expect(c.alertService.info).not.toHaveBeenCalled(); expect(c.encerrando).toBeFalse(); }
  });
  it('sair do contrato durante o cancelamento: o aviso cita o contrato e nada é relido', async () => {
    const casos: [string, any, 'info' | 'error' | 'atencao', string][] = [
      ['aguardarEncerramento', { situacao: 'CONCLUIDO' }, 'info', 'Contrato cancelado com sucesso.'],
      ['aguardarEncerramento', { situacao: 'CONCLUIDO', documentos: [{ tipo: 'DEVOLUCAO', docEntry: 9, docNum: 90 }] }, 'atencao', 'Notas de crédito geradas nesta tentativa:'],
      ['aguardarEncerramento', { situacao: 'ERRO', codigo: 'GRAVADO_PARCIAL', mensagem: 'Falhou no segundo.' }, 'atencao', 'Falhou no segundo.'],
      ['aguardarEncerramento', { situacao: 'ERRO', codigo: 'RESULTADO_DESCONHECIDO' }, 'atencao', 'Não foi possível confirmar o cancelamento. Abra o contrato e confira'],
      ['aguardarEncerramento', { situacao: 'ERRO', mensagem: 'Recusado.' }, 'error', 'Recusado.'],
      ['encerrarContrato', { status: 409, error: { mensagem: 'Contrato ocupado' } }, 'atencao', 'Contrato ocupado'],
      ['encerrarContrato', { status: 504 }, 'atencao', 'Não foi possível confirmar o cancelamento. Abra o contrato e confira'],
    ];
    for (const [passo, resposta, tipo, texto] of casos) {
      const c = montar(); const chegando = new Subject<any>(); c.vendaFuturaService[passo].and.returnValue(chegando);
      await executar(c);
      Object.defineProperty(c, 'dialogosBloqueados', { value: [] }); c.ngOnDestroy();
      if (resposta.status) chegando.error(resposta); else chegando.next({ id: 'x', ...resposta });
      const avisos = ['info', 'error', 'atencao'].flatMap(t => c.alertService[t].calls.allArgs().map(([dito]: string[]) => [t, dito]));
      expect(avisos.length).withContext(texto).toBe(1); expect(avisos[0][0]).withContext(texto).toBe(tipo);
      expect(avisos[0][1].startsWith('Contrato 1: ' + texto)).withContext(avisos[0][1]).toBeTrue();
      expect(c.recarregar).withContext(texto).not.toHaveBeenCalled(); expect(c.encerrando).toBeFalse();
    }
  });
});

describe('VendaFuturaSingleComponent - abrir a troca e a retirada', () => {
  it('abre direto em contrato antigo sem condição de pagamento, sem atualizar o contrato', () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
    c.selected = { DocEntry: 1, U_status: 'aberto', U_condicaoPagamento: null };
    c.alertService = { confirm: jasmine.createSpy() }; c.trocaModal = { openModal: jasmine.createSpy() };
    c.carregarSaldo = jasmine.createSpy();
    c.openModalTroca();
    expect(c.trocaModal.openModal).toHaveBeenCalledTimes(1);
    expect(c.alertService.confirm).not.toHaveBeenCalled();
  });
  for (const [abrir, modal] of [['openModalTroca', 'trocaModal'], ['openModalRetirada', 'retiradaModal']]) {
    it(`${abrir} lê o saldo de novo: pendência já resolvida em outro lugar deixa de aparecer`, () => {
      const c = Object.create(VendaFuturaSingleComponent.prototype) as any;
      const saldo = (reservado: number) => [{ item: 'A', contratado: 10, entregue: 0, reservado, aEntregar: 10, aguardandoAutorizacao: 0 }];
      c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' }); c.selected.definirSaldo(saldo(10));
      c[modal] = { openModal: jasmine.createSpy() }; c.atualizarBloqueioDasLinhas = () => undefined;
      const resposta = new Subject<any>(); c.vendaFuturaService = { getSaldo: jasmine.createSpy().and.returnValue(resposta) };
      expect(c.selected.temRetiradaPendente).toBeTrue();
      c[abrir]();
      expect(c[modal].openModal).toHaveBeenCalledTimes(1);
      expect(c.vendaFuturaService.getSaldo).toHaveBeenCalledOnceWith(1); expect(c.loadingSaldo).toBeTrue();
      resposta.next(saldo(0)); resposta.complete();
      expect(c.selected.temRetiradaPendente).toBeFalse(); expect(c.loadingSaldo).toBeFalse();
    });
  }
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

describe('VendaFuturaSingleComponent - aba Produtos', () => {
  it('item todo retirado mostra 0 disponível, e não uma célula vazia', () => {
    TestBed.configureTestingModule({ declarations: [TableComponent, SafeHtmlDirective], providers: [{ provide: AlertService, useValue: {} }], schemas: [NO_ERRORS_SCHEMA] });
    const f = TestBed.createComponent(TableComponent);
    const tela: any = TestBed.runInInjectionContext(() => new (VendaFuturaSingleComponent as any)(...Array(VendaFuturaSingleComponent.length).fill({})));
    f.componentInstance.definition = tela.definition;
    f.componentInstance.content = [Object.assign(new LinhaItem(), { U_precoNegociado: 65, U_quantity: 10,
      saldo: { item: 'A', contratado: 10, entregue: 10, reservado: 0, aEntregar: 0 } })];
    f.detectChanges();
    const textos = (seletor: string) => Array.from(f.nativeElement.querySelectorAll(seletor) as NodeListOf<HTMLElement>).map(e => e.textContent!.trim());
    expect(textos('tbody td')[textos('thead th').indexOf('Qtd. Disponível')]).toBe('0');
  });
});

describe('VendaFuturaSingleComponent - aba Histórico', () => {
  it('a camada da emissão cobre o cabeçalho fixo da tabela de produtos', () => {
    const servicos = [DownPaymentService, AlertService, VendaFuturaService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService];
    TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent, TabsComponent, TabComponent, TableComponent, SafeHtmlDirective], schemas: [NO_ERRORS_SCHEMA],
      providers: [...servicos.map(provide => ({ provide, useValue: {} })), { provide: AuthService, useValue: { hasRole: () => false } }] });
    spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance;
    c.selected = Object.assign(new VendaFutura(), { DocEntry: 700, U_status: 'aberto' }); c.loadingSaldo = false; c.loadingCriaBoletos = true; f.detectChanges();
    const titulo = f.nativeElement.querySelector('app-tabs thead th') as HTMLElement; expect(getComputedStyle(titulo).zIndex).toBe('1030');
    titulo.scrollIntoView({ block: 'center' }); const { left, top, width, height } = titulo.getBoundingClientRect();
    expect(document.elementFromPoint(left + width / 2, top + height / 2).closest('.overlay-emissao')).not.toBeNull();
  });
  it('só consulta o histórico quando a aba abre, e de novo a cada abertura', () => {
    const listar = jasmine.createSpy('listar').and.returnValue(of([]));
    const servicos = [DownPaymentService, AlertService, VendaFuturaService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService];
    TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent, TabsComponent, TabComponent, HistoricoContratoComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [...servicos.map(provide => ({ provide, useValue: {} })), { provide: AuthService, useValue: { hasRole: () => false } },
        { provide: HistoricoContratoService, useValue: { listar } }] });
    spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(VendaFuturaSingleComponent);
    f.componentInstance.selected = Object.assign(new VendaFutura(), { DocEntry: 700, U_status: 'aberto' }); f.detectChanges();
    const abrir = (titulo: string) => {
      Array.from<HTMLElement>(f.nativeElement.querySelectorAll('[role=tab]')).find(t => t.textContent.includes(titulo)).click(); f.detectChanges();
    };
    expect(listar).not.toHaveBeenCalled();
    abrir('Entregas'); expect(listar).not.toHaveBeenCalled();
    abrir('Histórico'); expect(listar).toHaveBeenCalledOnceWith(700); expect(f.nativeElement.textContent).toContain('Nenhum evento registrado');
    abrir('Produtos'); abrir('Histórico'); expect(listar).toHaveBeenCalledTimes(2);
  });
});

describe('VendaFuturaSingleComponent - sair com um diálogo aberto', () => {
  const dialogo = () => document.querySelector('modal-container');
  const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));
  function abrir() {
    const alerta = jasmine.createSpyObj('AlertService', ['confirm', 'fechar']); alerta.confirm.and.returnValue(new Promise(() => undefined));
    TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent, ModalComponent, RetiradaComponent, SelectComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [BsModalService, { provide: AlertService, useValue: alerta }, { provide: AuthService, useValue: { hasRole: () => true } },
        ...[DownPaymentService, VendaFuturaService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService].map(provide => ({ provide, useValue: {} }))] });
    spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
    // o conteudo projetado no dialogo nao aparece na arvore do fixture
    let retirada: RetiradaComponent;
    spyOn(RetiradaComponent.prototype, 'ngOnInit').and.callFake(function (this: RetiradaComponent) { retirada = this; });
    const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance;
    c.montarRetirada = true; c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' }); f.detectChanges();
    c.retiradaModal.openModal(); f.detectChanges();
    return { f, c, retirada, alerta };
  }
  it('com rascunho o voltar do navegador só pergunta; se o contrato fecha mesmo assim, diálogo e pergunta não ficam presos na tela', async () => {
    const { f, c, retirada, alerta } = abrir(); await esperar(400);
    expect(c.impedeVoltar).toBeFalse();
    retirada.quantity = 2; f.changeDetectorRef.markForCheck(); f.detectChanges(); expect(c.impedeVoltar).toBeTrue();
    window.dispatchEvent(new PopStateEvent('popstate')); await esperar(700);
    expect(alerta.confirm).toHaveBeenCalledOnceWith('Descartar os dados desta retirada?'); expect(dialogo()).not.toBeNull();
    f.destroy(); expect(alerta.fechar).toHaveBeenCalled();
    await esperar(900); expect(dialogo()).toBeNull();
  });
  it('o diálogo e a rota perguntam juntos uma vez só; cancelar mantém o rascunho, aceitar fecha e libera a saída', async () => {
    const { f, c, retirada, alerta } = abrir(); await esperar(400);
    retirada.quantity = 2; f.changeDetectorRef.markForCheck(); f.detectChanges();
    for (const isConfirmed of [false, true]) {
      let responder: (r: any) => void; alerta.confirm.calls.reset(); alerta.confirm.and.returnValue(new Promise(r => responder = r));
      window.dispatchEvent(new PopStateEvent('popstate')); const saida = c.podeSair();
      expect(alerta.confirm).toHaveBeenCalledOnceWith('Descartar os dados desta retirada?');
      responder!({ isConfirmed }); expect(await saida).toBe(isConfirmed);
      expect(retirada.quantity).toBe(isConfirmed ? null : 2);
      await esperar(900); expect(!!dialogo()).toBe(!isConfirmed);
    }
    expect(c.podeSair()).toBeTrue();
  });
  it('durante o envio a tela fica, sem pergunta; com a retirada aberta e vazia sai direto', async () => {
    const { c, retirada, alerta } = abrir(); await esperar(400);
    retirada.quantity = 2; retirada.loadingSalvar = true; expect(await c.podeSair()).toBeFalse();
    retirada.quantity = null; retirada.loadingSalvar = false; expect(await c.podeSair()).toBeTrue();
    expect(alerta.confirm).not.toHaveBeenCalled(); await esperar(900); expect(dialogo()).toBeNull();
  });
  it('fechar "Vincular / substituir adiantamento" cancela a prévia; reabrir consulta de novo', async () => {
    const respostas: Subject<any>[] = []; const previaVinculo = () => { const r = new Subject<any>(); respostas.push(r); return r; };
    TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent, ModalComponent, VincularAdiantamentoComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [BsModalService, { provide: AuthService, useValue: { hasRole: () => true } }, { provide: AdiantamentoContratoService, useValue: { previaVinculo } },
        ...[DownPaymentService, AlertService, VendaFuturaService, FutureDeliverySalesService, PixService, UsuarioAtualService].map(provide => ({ provide, useValue: {} }))] });
    spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance;
    c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' }); f.detectChanges();
    c.openModalVincularAdiantamento(); f.detectChanges(); await esperar(400); expect(respostas.map(r => r.observed)).toEqual([true]);
    c.vincularAdiantamentoModal.fecharPeloX(); await esperar(900); expect(dialogo()).toBeNull(); expect(respostas[0].observed).toBeFalse();
    c.openModalVincularAdiantamento(); expect(respostas.map(r => r.observed)).toEqual([false, true]);
    await esperar(400); c.vincularAdiantamentoModal.closeModal(); await esperar(900); f.destroy();
  });
  it('diálogo aberto por um menu devolve o foco ao botão do menu', async () => {
    TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent, ModalComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [BsModalService, { provide: AuthService, useValue: { hasRole: () => true } },
        ...[DownPaymentService, AlertService, VendaFuturaService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService].map(provide => ({ provide, useValue: {} }))] });
    spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance;
    c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' }); f.detectChanges();
    const botoes = (dentroDe: string) => Array.from<HTMLButtonElement>(f.nativeElement.querySelectorAll(dentroDe));
    const grupo = botoes('.acoes-dropdown > button').find(it => it.textContent.includes('Reversões'));
    grupo.click(); f.changeDetectorRef.markForCheck(); f.detectChanges();
    const item = botoes('.dropdown-item').find(it => it.textContent.includes('Vincular Devolução')); item.focus();
    item.click(); f.changeDetectorRef.markForCheck(); f.detectChanges(); await esperar(400);
    expect(c.menuAberto).toBeNull(); expect(dialogo()).not.toBeNull(); expect(document.activeElement).not.toBe(grupo);
    c.vincularDevolucaoModal.fecharPeloX(); await esperar(900); expect(dialogo()).toBeNull(); expect(document.activeElement).toBe(grupo);
    f.destroy();
  });
  it('minuta: sem acesso mostra o motivo do servidor, sem oferecer nova tentativa; outra falha oferece e se recupera', async () => {
    const respostas = [throwError(() => ({ status: 403, error: { mensagem: 'Contrato de outro vendedor.' } })), throwError(() => ({ status: 500 })), of({ cliente: null })];
    TestBed.configureTestingModule({ declarations: [VendaFuturaSingleComponent, ModalComponent, GerarPdfComponent], imports: [CommonModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [BsModalService, { provide: AuthService, useValue: { hasRole: () => true } }, { provide: VendaFuturaService, useValue: { negociacao: () => respostas.shift() } },
        ...[DownPaymentService, AlertService, FutureDeliverySalesService, PixService, AdiantamentoContratoService, UsuarioAtualService, PdfService].map(provide => ({ provide, useValue: {} }))] });
    TestBed.overrideComponent(GerarPdfComponent, { set: { template: '' } });
    spyOn(VendaFuturaSingleComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(VendaFuturaSingleComponent); const c = f.componentInstance;
    c.selected = Object.assign(new VendaFutura(), { DocEntry: 1, U_status: 'aberto' });
    f.detectChanges(false); c.abrirModalPreview(); // na primeira passada o ViewChild da minuta ainda nao existe
    const ver = async () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); await esperar(400); };
    const aviso = () => dialogo().querySelector('.erro-negociacao-minuta'); const cadastro = () => dialogo().querySelector('.erro-cliente-minuta');
    await ver(); expect(aviso().textContent).toContain('Contrato de outro vendedor.'); expect(aviso().querySelector('button')).toBeNull();
    c.gerarPdfComponent.carregaNegociacao(); await ver(); expect(aviso().textContent).toContain('Não foi possível carregar os dados'); expect(cadastro()).toBeNull();
    aviso().querySelector('button').click(); await ver(); expect(aviso()).toBeNull(); expect(cadastro().textContent).toContain('cadastro do cliente');
    c.previewModal.closeModal(); await esperar(900); f.destroy();
  });
  it('retirada de resultado incerto conta mesmo com o diálogo fechado; indo ao login nada segura', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.retiradaModal = {}; c.trocaModal = {};
    c.retiradaConteudo = { resultadoIncerto: true, podeSair: jasmine.createSpy('podeSair').and.returnValue(false) };
    expect(c.podeSair()).toBeFalse(); c.podeSair(true); expect(c.retiradaConteudo.podeSair.calls.allArgs()).toEqual([[false], [true]]);
    c.retiradaConteudo.resultadoIncerto = false; expect(c.podeSair()).toBeTrue();
    const conteudo = c.retiradaConteudo; c.retiradaModal.modalRef = {}; c.retiradaConteudo = undefined; expect(c.podeSair()).toBeTrue();
    c.retiradaModal.modalRef = undefined; c.retiradaConteudo = conteudo;
    c.trocaModal.modalRef = {}; c.trocaConteudo = { descartar: jasmine.createSpy('descartar') }; expect(c.podeSair(true)).toBeTrue(); expect(c.trocaConteudo.descartar).not.toHaveBeenCalled();
  });
  it('F5 ou fechar a aba avisa só com rascunho ou envio em curso, e nunca depois de sair da tela', () => {
    const doKarma = window.onbeforeunload; window.onbeforeunload = null; // o do Karma acusa recarga da pagina
    try {
      const { f, c, retirada } = abrir(); const troca = c.trocaConteudo = {} as any;
      const avisa = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
      expect(avisa()).toBeFalse();
      retirada.quantity = 2; expect(avisa()).toBeTrue(); retirada.quantity = null; expect(avisa()).toBeFalse();
      retirada.loadingSalvar = true; expect(avisa()).toBeTrue(); retirada.loadingSalvar = false;
      troca.temRascunho = true; expect(avisa()).toBeTrue();
      // quem oferece recarregar ve o mesmo, e depois da resposta dele o navegador nao pergunta de novo
      const rascunhos = TestBed.inject(RascunhosAbertosService); expect(rascunhos.situacao).toBe('rascunho');
      troca.loadingSalvar = true; expect(rascunhos.situacao).toBe('enviando'); troca.loadingSalvar = false;
      rascunhos.descartados = true; expect(avisa()).toBeFalse(); rascunhos.descartados = false;
      f.destroy(); expect(avisa()).toBeFalse(); expect(rascunhos.situacao).toBeNull();
    } finally { window.onbeforeunload = doKarma; }
  });
  it('envio sem confirmação que venceu: o contrato avisa até o usuário dizer que viu, e só então a entrada sai', () => {
    const [vencida, devolucao, emissao, valida, outra] = ['retirada:1:a', 'devolucao-entrega:1:9', 'emissao-adiantamentos:1:', 'retirada:1:b', 'emissao-adiantamentos:11:'].map(it => chaveGuardada(null, it));
    const em = Date.now() - 25 * 3600 * 1000;
    try {
      for (const [k, quando] of [[vencida, em], [devolucao, em], [emissao, em], [valida, Date.now()], [outra, em]] as const) localStorage.setItem(k, JSON.stringify({ em: quando, incerto: true }));
      const { f, c } = abrir(); (c as any).vendaFuturaService = { getSaldo: () => new Subject() }; c.openModalRetirada(); f.changeDetectorRef.markForCheck(); f.detectChanges();
      const avisos = () => Array.from<HTMLElement>(f.nativeElement.querySelectorAll('.envio-vencido')); const aviso = () => avisos()[0];
      expect(avisos().map(it => /Verifique [^.]*/.exec(it.textContent)[0])).toEqual(['Verifique as cotações deste contrato antes de criar de novo',
        'Verifique os adiantamentos deste contrato antes de gerar de novo']);
      expect(localStorage.getItem(vencida)).not.toBeNull();
      aviso().querySelector('button').click(); f.changeDetectorRef.markForCheck(); f.detectChanges();
      expect(avisos().length).toBe(1); expect([vencida, devolucao, emissao, valida, outra].map(k => !!localStorage.getItem(k))).toEqual([false, true, true, true, true]);
    } finally { [vencida, devolucao, emissao, valida, outra].forEach(it => localStorage.removeItem(it)); }
  });
  it('a limpeza ao abrir o sistema deixa o aviso para quem enviou: vendedor e colaborador de mesmo número não se misturam', () => {
    const entrar = (origin: string) => localStorage.setItem('token', `x.${btoa(JSON.stringify({ jti: '7', origin }))}.y`);
    const [doVendedor, doColaborador] = ['SalePerson:7', 'EmployeesInfo:7'].map(it => chaveGuardada(it, 'retirada:1:a'));
    try {
      localStorage.setItem(doVendedor, JSON.stringify({ em: Date.now() - 25 * 3600 * 1000, incerto: true, chave: 'a', itens: [{ itemCode: 'A' }] }));
      apagarGuardadosVencidos(); expect(localStorage.getItem(doVendedor)).not.toContain('itens');
      const avisos = (origin: string) => {
        entrar(origin); const c = Object.create(VendaFuturaSingleComponent.prototype) as any; c.selected = { DocEntry: 1 }; c.dono = usuarioDoToken(); c.lerVencidos(); return c;
      };
      expect(avisos('EmployeesInfo').vencidos).toEqual([]);
      const c = avisos('SalePerson'); expect(c.vencidos[0].texto).toContain('Verifique as cotações deste contrato');
      c.cienteDoVencido(c.vencidos[0].nome); expect(avisos('SalePerson').vencidos).toEqual([]);
    } finally { ['token', doVendedor, doColaborador].forEach(it => localStorage.removeItem(it)); }
  });
  it('com a troca aberta quem responde é a troca', async () => {
    const c = Object.create(VendaFuturaSingleComponent.prototype) as any; const alerta = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed: false }) };
    const troca = Object.create(TrocaComponent.prototype) as any; Object.assign(troca, { alertService: alerta, quantity: 1, itensRetirados: [], itensNovos: [] });
    c.retiradaModal = {}; c.trocaModal = { modalRef: {} }; c.trocaConteudo = troca;
    const respostas = [c.podeSair(), c.podeSair()]; expect(await Promise.all(respostas)).toEqual([false, false]);
    expect(alerta.confirm).toHaveBeenCalledOnceWith('Descartar os dados desta troca?'); expect(troca.quantity).toBe(1);
  });
});
