import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NEVER, of, throwError } from 'rxjs';
import { UsuarioAtualService } from '../../../modulos/sap-shared/_services/usuario-atual.service';
import { AlertService } from '../../../shared/service/alert.service';
import { AuthService } from '../../../shared/service/auth.service';
import { VendaFutura } from '../../model/venda/venda-futura';
import { AdiantamentoContratoService } from '../../service/adiantamento-contrato.service';
import { DownPaymentService } from '../../service/DownPaymentService';
import { FutureDeliverySalesService } from '../../service/FutureDeliverySales.service';
import { PixService } from '../../service/pix.service';
import { VendaFuturaService } from '../../service/venda-futura.service';
import { podeEmitirAdiantamentos, podeVincularAdiantamentos, respondePeloContrato } from './papeis-contrato';
import { VendaFuturaSingleComponent } from './single/single.component';

describe('Ações do contrato por papel (tela renderizada)', () => {
  const ACOES = ['Gerar adiantamentos', 'Equalizar', 'Gerar PIX', 'Vincular / substituir', 'Retirar', 'Troca',
    'Vincular Devolução', 'Cancelar Contrato', 'Consultar Pagamento'];

  /** Rotulos das acoes visiveis para quem tem so estes papeis, num contrato aberto com um boleto sem PIX e um com. */
  let me: any;
  beforeEach(() => me = of({ id: '7', origin: 'SalePerson', bussinesPlace: [2] }));

  let tela: any;
  function acoes(...papeis: string[]): { visiveis: string[]; menus: string[] } {
    TestBed.resetTestingModule();
    const provide = (tipo: any, useValue: any) => ({ provide: tipo, useValue });
    TestBed.configureTestingModule({
      declarations: [VendaFuturaSingleComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        provide(AlertService, {}), provide(PixService, {}), provide(AdiantamentoContratoService, {}),
        provide(AuthService, { hasRole: (p: string) => papeis.includes(p), podePixSemJuros: papeis.includes('pix_admin') }),
        provide(UsuarioAtualService, { get: () => me }),
        provide(VendaFuturaService, { getEntregas: () => of([]), getSaldo: () => of([]), listarPendentesBaixa: () => of([]) }),
        provide(FutureDeliverySalesService, { getPedidosByContrato: () => of([]) }),
        provide(DownPaymentService, { getByContrato: () => of([
          { DocEntry: 1, DocNum: '1', InstallmentId: 1, DocStatus: 'O', StatusPagamento: 'ABERTO' },
          { DocEntry: 2, DocNum: '2', InstallmentId: 1, DocStatus: 'O', StatusPagamento: 'ABERTO', U_pix_reference: 'ref' },
        ]) }),
      ],
    });
    const f = TestBed.createComponent(VendaFuturaSingleComponent);
    f.componentInstance.selected = Object.assign(new VendaFutura(), { DocEntry: 987654, U_status: 'aberto', U_vendedor: 7, U_filial: 2, AR_CF_LINHACollection: [] });
    f.detectChanges();
    tela = f;
    const textos = Array.from(f.nativeElement.querySelectorAll('button') as NodeListOf<HTMLElement>).map(b => (b.textContent ?? '').trim());
    return {
      visiveis: ACOES.filter(a => textos.some(t => t.startsWith(a))),
      menus: ['Financeiro', 'Produtos', 'Reversões'].filter(m => textos.includes(m)),
    };
  }

  it('emissão: nada cobre a tela enquanto a confirmação está aberta; "Gerando" só depois dela', () => {
    acoes('admin');
    const aviso = (faseEmissao: string) => {
      Object.assign(tela.componentInstance, { loadingCriaBoletos: true, faseEmissao }); tela.changeDetectorRef.markForCheck(); tela.detectChanges();
      return tela.nativeElement.querySelector('.overlay-emissao')?.textContent.trim();
    };
    expect(aviso('PREVIA')).toContain('Conferindo'); expect(aviso('CONFIRMANDO')).toBeUndefined(); expect(aviso('GERANDO')).toContain('Gerando adiantamentos');
  });

  it('cobrança não vê ação que daria 403, nem menu vazio', () => {
    expect(acoes('cobranca')).toEqual({ visiveis: [], menus: [] });
  });

  for (const papel of ['vendedor', 'vendedor_admin']) {
    it(`${papel}: emite, retira e troca`, () => {
      expect(acoes(papel).visiveis).toEqual(['Gerar adiantamentos', 'Retirar', 'Troca', 'Cancelar Contrato']);
    });
  }

  it('vf_adiantamento: emite e vincula, sem ações de produto', () => {
    expect(acoes('vf_adiantamento')).toEqual({
      visiveis: ['Gerar adiantamentos', 'Vincular / substituir'], menus: ['Financeiro'],
    });
  });

  it('vendedor_viewer: só consulta, sem nenhuma ação nem menu, com a segunda via do boleto', () => {
    expect(acoes('vendedor_viewer')).toEqual({ visiveis: [], menus: [] });
    expect(tela.nativeElement.querySelectorAll('.devolver-adiantamento').length).toBe(0);
    expect(tela.nativeElement.querySelectorAll('.baixar-boleto').length).toBe(2);
  });

  it('só quem retira monta o formulário de retirada, que lê os endereços do cliente', () => {
    const formulario = () => tela.nativeElement.querySelector('app-venda-futura-retirada');
    for (const papel of ['vendedor_viewer', 'cobranca', 'vf_adiantamento', 'vf_devolucao_entrega']) { acoes(papel); expect(formulario()).withContext(papel).toBeNull(); }
    for (const papel of ['admin', 'vendedor', 'vendedor_admin']) { acoes(papel); expect(formulario()).withContext(papel).not.toBeNull(); }
  });

  it('a sessão cai com a retirada aberta: o formulário e o rascunho ficam na tela', () => {
    for (const papel of ['admin', 'vendedor']) {
      const papeis = [papel]; acoes(...papeis);
      const formulario = () => tela.nativeElement.querySelector('app-venda-futura-retirada'); const antes = formulario();
      spyOn(TestBed.inject(AuthService), 'hasRole').and.returnValue(false);
      tela.changeDetectorRef.markForCheck(); tela.detectChanges();
      expect(tela.componentInstance.respondePeloContrato).toBeFalse(); expect(antes).not.toBeNull(); expect(formulario()).withContext(papel).toBe(antes);
    }
  });

  it('a aba Histórico some só para quem é apenas cobrança', () => {
    const aba = () => tela.nativeElement.querySelector('app-tab[tabTitle="Histórico"]');
    acoes('cobranca'); expect(aba()).toBeNull();
    for (const papeis of [['cobranca', 'vendedor_viewer'], ['vendedor_viewer'], ['vendedor'], ['admin']]) { acoes(...papeis); expect(aba()).withContext(papeis.join()).not.toBeNull(); }
  });

  it('mapa de relações só para admin, o único que o backend aceita', () => {
    const mapa = () => tela.nativeElement.querySelector('app-mapa-relacoes-modal-button');
    acoes('admin'); expect(mapa()).not.toBeNull();
    for (const papel of ['vendedor', 'vendedor_admin', 'cobranca', 'vf_adiantamento', 'vf_devolucao_entrega']) { acoes(papel); expect(mapa()).withContext(papel).toBeNull(); }
  });

  it('pix: gera e consulta PIX, sem emitir adiantamento', () => {
    expect(acoes('cobranca', 'pix')).toEqual({
      visiveis: ['Gerar PIX', 'Consultar Pagamento'], menus: ['Financeiro'],
    });
  });

  it('admin vê tudo, menos gerar PIX, que o backend só aceita de pix e pix_admin', () => {
    expect(acoes('admin').visiveis).toEqual(ACOES.filter(a => a !== 'Gerar PIX'));
  });

  it('emitir, cancelar, retirar e trocar: esperam o /me; se ele falhar vale o papel e o backend decide', () => {
    me = NEVER;
    expect(acoes('vendedor')).toEqual({ visiveis: [], menus: [] });
    expect(acoes('vf_adiantamento')).toEqual({ visiveis: [], menus: [] });
    me = throwError(() => ({ status: 403 }));
    expect(acoes('vendedor').visiveis).toEqual(['Gerar adiantamentos', 'Retirar', 'Troca', 'Cancelar Contrato']);
    expect(acoes('vf_adiantamento').visiveis).toEqual(['Gerar adiantamentos', 'Vincular / substituir']);
    expect(acoes('cobranca').visiveis).toEqual([]);
  });

  it('emitir, cancelar, retirar e trocar: somem para o vendedor de outro contrato e para o vendedor_admin de outra filial', () => {
    me = of({ id: '99', origin: 'EmployeesInfo', bussinesPlace: [1], salesPersonCode: 8 });
    for (const papel of ['vendedor', 'vendedor_admin'])
      expect(acoes(papel)).toEqual({ visiveis: [], menus: [] });
    expect(acoes('vf_adiantamento')).toEqual({ visiveis: [], menus: [] });
    me = of({ id: '99', origin: 'EmployeesInfo', bussinesPlace: [1], salesPersonCode: 7 });
    expect(acoes('vendedor').menus).toEqual(['Financeiro', 'Produtos', 'Reversões']);
  });

  it('responde pelo contrato: só admin, o vendedor dono e vendedor_admin da filial', () => {
    const contrato = { U_vendedor: 7, U_filial: '2' };
    const pode = (papeis: string[], usuario: any) => respondePeloContrato(contrato, usuario, p => papeis.includes(p));
    const vendedor = (id: string, ...bussinesPlace: number[]) => ({ id, origin: 'SalePerson', bussinesPlace });
    expect(pode(['admin'], undefined)).toBeTrue();
    expect(pode(['vendedor'], vendedor('7'))).toBeTrue();
    expect(pode(['vendedor'], vendedor('8', 2))).toBeFalse();
    // codigo de colaborador igual ao do vendedor do contrato nao faz dele o dono
    expect(pode(['vendedor'], { id: '7', origin: 'EmployeesInfo', bussinesPlace: [2] })).toBeFalse();
    // colaborador com vendedor vinculado: vale o vendedor, nao o id
    expect(pode(['vendedor'], { id: '99', origin: 'EmployeesInfo', bussinesPlace: [], salesPersonCode: 7 })).toBeTrue();
    expect(pode(['vendedor'], { id: '7', origin: 'EmployeesInfo', bussinesPlace: [], salesPersonCode: 8 })).toBeFalse();
    expect(pode(['vendedor'], { ...vendedor('7'), salesPersonCode: 8 })).toBeFalse();
    expect(pode(['vendedor'], { ...vendedor('7'), salesPersonCode: null })).toBeTrue();
    expect(pode(['cobranca'], { id: '99', origin: 'EmployeesInfo', bussinesPlace: [], salesPersonCode: 7 })).toBeFalse();
    expect(pode(['vendedor_admin'], vendedor('8', 1, 2))).toBeTrue();
    expect(pode(['vendedor_admin'], vendedor('8', 1))).toBeFalse();
    expect(pode(['vendedor_admin'], vendedor('7', 1))).toBeTrue();
    for (const papel of ['vf_adiantamento', 'cobranca', 'pix']) expect(pode([papel], vendedor('7', 2))).toBeFalse();
  });

  it('emite: a mesma regra, mais vf_adiantamento só na própria filial', () => {
    const pode = (papel: string, id: string, ...bussinesPlace: number[]) =>
      podeEmitirAdiantamentos({ U_vendedor: 7, U_filial: '2' }, { id, origin: 'SalePerson', bussinesPlace }, p => p === papel);
    expect(pode('admin', '8')).toBeTrue();
    expect(pode('vendedor', '7')).toBeTrue(); expect(pode('vendedor', '8', 2)).toBeFalse();
    expect(pode('vendedor_admin', '7', 1)).toBeTrue(); expect(pode('vendedor_admin', '8', 2)).toBeTrue(); expect(pode('vendedor_admin', '8', 1)).toBeFalse();
    // vf_adiantamento nao e vendedor: o codigo igual ao do contrato nao faz dele o dono
    expect(pode('vf_adiantamento', '8', 2)).toBeTrue(); expect(pode('vf_adiantamento', '7', 1)).toBeFalse();
    expect(pode('cobranca', '7', 2)).toBeFalse();
  });

  it('vincula e devolve adiantamento: admin, ou vf_adiantamento na própria filial; o vendedor dono não', () => {
    const pode = (papel: string, usuario: any) => podeVincularAdiantamentos({ U_vendedor: 7, U_filial: '2' }, usuario, p => p === papel);
    const usuario = (...bussinesPlace: number[]) => ({ id: '7', origin: 'SalePerson', bussinesPlace });
    expect(pode('admin', undefined)).toBeTrue();
    expect(pode('vf_adiantamento', usuario(1, 2))).toBeTrue(); expect(pode('vf_adiantamento', usuario(1))).toBeFalse();
    expect(pode('vf_adiantamento', undefined)).toBeFalse(); expect(pode('vf_adiantamento', null)).toBeTrue();
    for (const papel of ['vendedor', 'vendedor_admin', 'cobranca']) expect(pode(papel, usuario(2))).toBeFalse();
  });
});
