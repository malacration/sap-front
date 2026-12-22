import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { AuthService } from '../../../shared/service/auth.service';
import { VendaFutura } from '../../model/venda/venda-futura';
import { AdiantamentoContratoService } from '../../service/adiantamento-contrato.service';
import { DownPaymentService } from '../../service/DownPaymentService';
import { FutureDeliverySalesService } from '../../service/FutureDeliverySales.service';
import { PixService } from '../../service/pix.service';
import { VendaFuturaService } from '../../service/venda-futura.service';
import { VendaFuturaSingleComponent } from './single/single.component';

describe('Ações do contrato por papel (tela renderizada)', () => {
  const ACOES = ['Gerar adiantamentos', 'Equalizar', 'Gerar PIX', 'Vincular / substituir', 'Retirar', 'Troca',
    'Vincular Devolução', 'Cancelar Contrato', 'Consultar Pagamento'];

  /** Rotulos das acoes visiveis para quem tem so estes papeis, num contrato aberto com um boleto sem PIX e um com. */
  function acoes(...papeis: string[]): { visiveis: string[]; menus: string[] } {
    TestBed.resetTestingModule();
    const provide = (tipo: any, useValue: any) => ({ provide: tipo, useValue });
    TestBed.configureTestingModule({
      declarations: [VendaFuturaSingleComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provide(AlertService, {}), provide(PixService, {}), provide(AdiantamentoContratoService, {}),
        provide(AuthService, { hasRole: (p: string) => papeis.includes(p), podePixSemJuros: papeis.includes('pix_admin') }),
        provide(VendaFuturaService, { getEntregas: () => of([]), listarPendentesBaixa: () => of([]) }),
        provide(FutureDeliverySalesService, { getPedidosByContrato: () => of([]) }),
        provide(DownPaymentService, { getByContrato: () => of([
          { DocEntry: 1, DocNum: '1', DocStatus: 'O', StatusPagamento: 'ABERTO' },
          { DocEntry: 2, DocNum: '2', DocStatus: 'O', StatusPagamento: 'ABERTO', U_pix_reference: 'ref' },
        ]) }),
      ],
    });
    const f = TestBed.createComponent(VendaFuturaSingleComponent);
    f.componentInstance.selected = Object.assign(new VendaFutura(), { DocEntry: 987654, U_status: 'aberto', AR_CF_LINHACollection: [] });
    f.detectChanges();
    const textos = Array.from(f.nativeElement.querySelectorAll('button') as NodeListOf<HTMLElement>).map(b => (b.textContent ?? '').trim());
    return {
      visiveis: ACOES.filter(a => textos.some(t => t.startsWith(a))),
      menus: ['Financeiro', 'Produtos', 'Reversões'].filter(m => textos.includes(m)),
    };
  }

  it('cobrança não vê ação que daria 403, nem menu vazio', () => {
    expect(acoes('cobranca')).toEqual({ visiveis: ['Cancelar Contrato'], menus: ['Reversões'] });
  });

  for (const papel of ['vendedor', 'vendedor_admin']) {
    it(`${papel}: emite, retira e troca`, () => {
      expect(acoes(papel).visiveis).toEqual(['Gerar adiantamentos', 'Retirar', 'Troca', 'Cancelar Contrato']);
    });
  }

  it('vf_adiantamento: emite e vincula, sem ações de produto', () => {
    expect(acoes('vf_adiantamento')).toEqual({
      visiveis: ['Gerar adiantamentos', 'Vincular / substituir', 'Cancelar Contrato'], menus: ['Financeiro', 'Reversões'],
    });
  });

  it('pix: gera e consulta PIX, sem emitir adiantamento', () => {
    expect(acoes('cobranca', 'pix')).toEqual({
      visiveis: ['Gerar PIX', 'Cancelar Contrato', 'Consultar Pagamento'], menus: ['Financeiro', 'Reversões'],
    });
  });

  it('admin vê tudo, menos gerar PIX, que o backend só aceita de pix e pix_admin', () => {
    expect(acoes('admin').visiveis).toEqual(ACOES.filter(a => a !== 'Gerar PIX'));
  });
});
