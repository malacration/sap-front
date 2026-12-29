import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { SCREEN_SHOWS_ERRORS } from '../../../../../interceptors/error.interceptor';
import { DocumentList } from '../../../../model/markting/document-list';
import { PixService } from '../../../../service/pix.service';
import { SalesPersonService } from '../../../../service/sales-person.service';
import { AlertService } from '../../../../../shared/service/alert.service';
import { AuthService } from '../../../../../shared/service/auth.service';
import { DocumentListSingleComponent } from './single-document-list.component';

describe('DocumentListSingleComponent - tela', () => {
  function tela(papeis: string[], tipo: string | null) {
    TestBed.resetTestingModule().configureTestingModule({
      declarations: [DocumentListSingleComponent], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        ...[PixService, AlertService, SalesPersonService].map(provide => ({ provide, useValue: {} })),
        { provide: AuthService, useValue: { hasRole: (papel: string) => papeis.includes(papel) } },
      ],
    });
    const f = TestBed.createComponent(DocumentListSingleComponent);
    f.componentInstance.selectedDocumentList = Object.assign(new DocumentList(), { DocEntry: 1, DocObjectCode: 'oInvoices', DocumentLines: [] });
    f.componentInstance.mapaRelacoesTipo = tipo;
    f.detectChanges();
    return f;
  }
  const mapa = (papeis: string[], tipo: string | null): Element | null => tela(papeis, tipo).nativeElement.querySelector('app-mapa-relacoes-modal-button');

  it('a resposta da consulta do PIX aparece no diálogo', () => {
    const f = tela([], null); const pagamento = f.componentInstance.pagamentoPixData = { txId: 'a', paid: true } as any; f.detectChanges();
    expect(f.nativeElement.querySelector('app-status-pagamento-pix').pagamento).toBe(pagamento);
  });

  it('admin e vendedor_admin veem o botão, e só nos documentos que têm mapa', () => {
    for (const papel of ['admin', 'vendedor_admin']) {
      expect(mapa([papel], 'pedido')).withContext(papel).not.toBeNull(); expect(mapa([papel], null)).withContext(papel).toBeNull();
    }
    for (const papel of ['vendedor', 'vendedor_viewer', 'cobranca', 'controladoria']) expect(mapa([papel], 'pedido')).withContext(papel).toBeNull();
  });
});

describe('DocumentListSingleComponent - status do pagamento PIX', () => {
  const montar = () => {
    const respostas: Subject<any>[] = [];
    const http = { get: jasmine.createSpy('get').and.callFake(() => { const r = new Subject<any>(); respostas.push(r); return r; }) };
    const alerta = jasmine.createSpyObj('AlertService', ['error', 'atencao', 'info']);
    const c = new DocumentListSingleComponent(new PixService({ getHost: () => '' } as any, http as any), alerta, {} as any, {} as any);
    const modal = c.modalPagamentoPix = jasmine.createSpyObj('ModalComponent', ['openModal', 'closeModal']);
    const consultar = (data: any) => { const acao: any = { type: 'consultar-status-pix-adiantamento', data }; c.action(acao); return acao; };
    return { c, http, alerta, modal, respostas, consultar };
  };
  const aberto = () => ({ Status: 'bost_Open', DocEntry: 1, InstallmentId: 1 });
  const pago = () => ({ Status: 'bost_Close', U_pix_reference: 'ref' });

  it('erro fecha o diálogo e mostra um só alerta, com o motivo do servidor; 401 é do interceptor', () => {
    const { c, http, alerta, modal, respostas, consultar } = montar();
    const falhar = (data: any, erro: any) => {
      const acao = consultar(data); expect(c.pagamentoPixLoading).toBeTrue(); respostas[respostas.length - 1].error(erro);
      expect([c.pagamentoPixLoading, acao.carregando, data.checkingStatus]).toEqual([false, false, false]);
    };
    falhar(aberto(), { status: 403, error: { mensagem: 'Sem acesso a este pedido.' } });
    expect(modal.closeModal).toHaveBeenCalledTimes(1); expect(alerta.atencao).toHaveBeenCalledOnceWith('Sem acesso a este pedido.');
    falhar(pago(), { status: 504, error: null });
    expect(alerta.atencao.calls.mostRecent().args[0]).toBe('Não foi possível consultar o status do pagamento PIX.');
    falhar(aberto(), { status: 401 });
    expect(modal.closeModal).toHaveBeenCalledTimes(3); expect(alerta.atencao).toHaveBeenCalledTimes(2); expect(alerta.error).not.toHaveBeenCalled();
    expect(http.get.calls.allArgs().map(a => a[1].context.get(SCREEN_SHOWS_ERRORS))).toEqual([true, true, true]);
  });

  it('consultar outra parcela abandona a anterior; sair da tela abandona a última', () => {
    const { c, modal, respostas, consultar } = montar();
    const primeira = consultar(aberto()); const segunda = consultar(pago());
    expect(respostas[0].observed).toBeFalse(); expect([primeira.carregando, segunda.carregando, c.pagamentoPixLoading]).toEqual([false, true, true]);
    respostas[1].next({ txId: 'b' }); respostas[1].complete();
    expect(c.pagamentoPixData.txId).toBe('b'); expect(c.pagamentoPixLoading).toBeFalse(); expect(modal.closeModal).not.toHaveBeenCalled();
    consultar(aberto()); c.ngOnDestroy(); expect(respostas[2].observed).toBeFalse();
  });
});
