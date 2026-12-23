import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DocumentList } from '../../../../model/markting/document-list';
import { PixService } from '../../../../service/pix.service';
import { SalesPersonService } from '../../../../service/sales-person.service';
import { AlertService } from '../../../../../shared/service/alert.service';
import { AuthService } from '../../../../../shared/service/auth.service';
import { DocumentListSingleComponent } from './single-document-list.component';

describe('DocumentListSingleComponent - Mapa de Relações', () => {
  function mapa(papeis: string[], tipo: string | null): Element | null {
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
    return f.nativeElement.querySelector('app-mapa-relacoes-modal-button');
  }

  it('só o admin vê o botão, e só nos documentos que têm mapa', () => {
    expect(mapa(['admin'], 'pedido')).not.toBeNull();
    expect(mapa(['admin'], null)).toBeNull();
    for (const papel of ['vendedor', 'vendedor_admin', 'cobranca']) expect(mapa([papel], 'pedido')).withContext(papel).toBeNull();
  });
});
