import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of, throwError } from 'rxjs';
import { DocumentList } from '../../../sap/model/markting/document-list';
import { PixService } from '../../../sap/service/pix.service';
import { campoMoeda, estabilizar } from '../currency/campo-moeda.testing';
import { CurrencyInputComponent } from '../currency/currency-input.component';
import { GerarPixComponent } from './gerar-pix.component';

describe('GerarPixComponent - pedido com parte já paga', () => {
  const saldo = { valorTotal: 1000, valorPago: 400, valorEmAberto: 900, valorDisponivel: 600 };
  const montar = () => {
    const pix = { gerarPixPedido: jasmine.createSpy('gerarPixPedido').and.returnValue(of({})) };
    TestBed.configureTestingModule({ declarations: [GerarPixComponent, CurrencyInputComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA], providers: [{ provide: PixService, useValue: pix }] });
    const f = TestBed.createComponent(GerarPixComponent), c = f.componentInstance;
    c.pedido = Object.assign(new DocumentList(), { DocEntry: 7, DocTotal: 1000, CardCode: 'C1', DocObjectCode: 'oOrders' });
    f.detectChanges(); const modal = c.modal = jasmine.createSpyObj('ModalComponent', ['openModal', 'closeModal']);
    const texto = () => { f.detectChanges(); return f.nativeElement.textContent.replace(/\s+/g, ' '); };
    return { f, c, pix, modal, texto, valor: () => pix.gerarPixPedido.calls.mostRecent().args[0].valor };
  };

  it('o total é o disponível, não o do pedido', () => {
    const { c, texto, valor } = montar(); c.openModal(saldo);
    expect(texto()).toMatch(/Valor disponível R\$ 600,00.*Total do pedido: R\$ 1\.000,00.*Em aberto: R\$ 900,00.*Pago e ainda não usado em nota: R\$ 400,00/);
    expect(c.gerarDesabilitado).toBeFalse(); c.gerar(); expect(valor()).toBe(600);
  });

  it('o parcial começa no disponível e não passa dele', () => {
    const { c, valor } = montar(); c.openModal(saldo); c.selecionarTipo('parcial');
    expect(c.valorParcial).toBe(600); expect(c.gerarDesabilitado).toBeFalse();
    for (const invalido of [600.01, 1000, 0, null, NaN]) { c.valorParcial = invalido; expect(c.gerarDesabilitado).withContext(String(invalido)).toBeTrue(); }
    c.valorParcial = 250; c.gerar(); expect(valor()).toBe(250);
  });

  it('passar pelo campo do parcial sem digitar mostra e cobra o mesmo valor; esvaziado, não gera', async () => {
    const { f, c, valor } = montar(); c.openModal(saldo); c.selecionarTipo('parcial'); await estabilizar(f);
    const campo = campoMoeda(f); campo.entrarESair();
    expect(campo.texto()).toBe('R$ 600,00'); c.gerar(); expect(valor()).toBe(600);
    campo.digitar(''); expect(campo.texto()).toBe('0,00'); expect(c.gerarDesabilitado).toBeTrue();
  });

  it('PIX recusado fecha o diálogo, para o próximo clique ler o saldo de novo', () => {
    const { c, pix, modal } = montar();
    for (const status of [400, 403, 409]) {
      pix.gerarPixPedido.and.returnValue(throwError(() => ({ status, error: { mensagem: 'Acima do saldo.' } })));
      c.openModal(saldo); c.gerar(); expect(modal.closeModal).withContext(String(status)).toHaveBeenCalledTimes(1); modal.closeModal.calls.reset();
    }
  });

  it('erro sem motivo do servidor fica no diálogo, e sair dele também fecha', () => {
    const { f, c, pix, modal, texto } = montar();
    for (const erro of [{ status: 0, error: {} }, { status: 504, error: null }, { status: 400, error: null }]) {
      pix.gerarPixPedido.and.returnValue(throwError(() => erro));
      c.openModal(saldo); c.gerar(); expect(modal.closeModal).not.toHaveBeenCalled(); expect(texto()).toContain('Erro ao gerar PIX');
      f.nativeElement.querySelector('.btn-secondary').click(); expect(modal.closeModal).toHaveBeenCalledTimes(1); modal.closeModal.calls.reset();
    }
  });

  it('sem saldo não gera; reabrir descarta o valor digitado antes', () => {
    const { c } = montar(); c.openModal();
    expect(c.gerarDesabilitado).toBeTrue();
    c.openModal(saldo); c.selecionarTipo('parcial'); c.openModal({ ...saldo, valorDisponivel: 100 });
    expect([c.tipoPagamento, c.valorParcial, c.gerarDesabilitado]).toEqual(['total', null, false]);
  });
});
