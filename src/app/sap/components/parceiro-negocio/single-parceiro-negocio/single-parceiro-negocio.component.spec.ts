import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { BusinessPartner } from '../../../model/business-partner/business-partner';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { RotaAcessivelService } from '../../../../core/rota-acessivel.service';
import { BusinessPartnerService } from '../../../../modulos/sap-shared/_services/business-partners.service';
import { OrderSalesService } from '../../../../modulos/sap-shared/_services/documents/order-sales.service';
import { LocalidadeService } from '../../../../modulos/sap-shared/_services/localidade.service';
import { TabComponent } from '../../../../shared/components/tabs/tab/tab.component';
import { TabsComponent } from '../../../../shared/components/tabs/tabs.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { PixService } from '../../../service/pix.service';
import { SalesPersonService } from '../../../service/sales-person.service';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { ParceiroNegocioSingleComponent } from './single-parceiro-negocio.component';

describe('ParceiroNegocioSingleComponent - contratos de venda futura', () => {
  const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry });
  const montar = (service: any) => {
    const c = new ParceiroNegocioSingleComponent(null, null, null, null, service, null, null, null, null, null);
    c.selected = { CardCode: 'C1' } as any; return c;
  };
  it('lista que não carrega: guarda o motivo, para o indicador e tenta de novo', () => {
    const recusa = throwError(() => ({ status: 403, error: { mensagem: 'Sem acesso à filial.' } }));
    const c = montar({ getAll: jasmine.createSpy().and.returnValues(recusa, of({ content: [contrato(1)] })) });
    c.loadContratosVendaFutura(); expect(c.erroContratos).toBe('Sem acesso à filial.'); expect(c.contratosVendaFuturaLoading).toBeFalse();
    c.loadContratosVendaFutura(); expect(c.erroContratos).toBe(''); expect(c.contratosVendaFutura.length).toBe(1);
  });
  it('QR do título: mostra e compartilha o que o PIX cobra; sem esse dado, nenhum valor', () => {
    const abrir = (item: any) => {
      const c = new ParceiroNegocioSingleComponent(null, null, { gerarPix: () => of([{ U_QrCodePix: 'qr', DueDate: '2026-12-30', Total: 100, ValorTitulo: 100, ValorTotal: 102, JurosValor: 2, ...item }]) } as any, null, null, null, null, null, null, null);
      c.modalPix = { openModal: () => undefined } as any; c.solicitarPix({} as any, true); return c.qrCodeData;
    };
    expect(abrir({ ValorCobradoPix: 102 })).toEqual(jasmine.objectContaining({ total: 102, valorTitulo: 100, juros: 2 }));
    expect(abrir({ ValorCobradoPix: 40 })).toEqual(jasmine.objectContaining({ total: 40, juros: undefined }));
    expect(abrir({}).total).toBeNull();
  });
  it('página seguinte que falha mantém as linhas e o link; sair cancela a leitura', () => {
    const lenta = new Subject<any>();
    const c = montar({ getAll: () => of({ content: [contrato(1)], nextLink: 'n' }), getNextLink: jasmine.createSpy().and.returnValues(throwError(() => ({ status: 504 })), lenta) });
    c.loadContratosVendaFutura(); c.carregarMaisContratosVendaFutura();
    expect(c.erroMaisContratos).toBe('Não foi possível carregar mais contratos.'); expect(c.erroContratos).toBe('');
    expect(c.contratosVendaFutura.length).toBe(1); expect(c.contratosVendaFuturaPage.nextLink).toBe('n');
    c.carregarMaisContratosVendaFutura(); expect(c.erroMaisContratos).toBe(''); expect(c.contratosVendaFuturaLoading).toBeTrue();
    c.ngOnDestroy(); expect(lenta.observed).toBeFalse();
  });
  it('aba de contratos: só para quem pode abrir a tela deles; depois de aberta, fica', () => {
    const podeAbrir = jasmine.createSpy('podeAbrir').and.returnValue(false);
    const getAll = jasmine.createSpy('getAll').and.returnValue(of({ content: [] }));
    TestBed.configureTestingModule({ declarations: [ParceiroNegocioSingleComponent, TabsComponent, TabComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [...[BusinessPartnerService, OrderSalesService, PixService, LocalidadeService, SalesPersonService, AlertService, Router, AuthService]
        .map(provide => ({ provide, useValue: {} })), { provide: VendaFuturaService, useValue: { getAll } }, { provide: RotaAcessivelService, useValue: { podeAbrir } }] });
    spyOn(ParceiroNegocioSingleComponent.prototype, 'ngOnInit');
    const f = TestBed.createComponent(ParceiroNegocioSingleComponent); f.componentInstance.selected = Object.assign(new BusinessPartner(), { CardCode: 'C1' });
    const abas = () => { f.detectChanges(); return Array.from<HTMLElement>(f.nativeElement.querySelectorAll('[role=tab]')); };
    const contratos = () => abas().find(a => a.textContent.trim() === 'Contrato Venda Futura');
    expect(abas().length).toBeGreaterThan(3); expect(contratos()).toBeUndefined(); expect(getAll).not.toHaveBeenCalled();
    expect(podeAbrir).toHaveBeenCalledWith('/venda/venda-futura');
    podeAbrir.and.returnValue(true); f.detectChanges(); contratos().click(); expect(getAll).toHaveBeenCalledTimes(1);
    podeAbrir.and.returnValue(false); expect(contratos().getAttribute('aria-selected')).toBe('true');
  });
});
