import { VendaFuturaSingleComponent } from './single.component';
import { BoletoVf } from '../../../service/DownPaymentService';
import { of } from 'rxjs';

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
