import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { BsModalService } from 'ngx-bootstrap/modal';
import { of, throwError } from 'rxjs';
import { MapaRelacoesService } from '../../../../modulos/sap-shared/_services/mapa-relacoes.service';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { MapaRelacoesComponent } from '../mapa-relacoes.component';
import { MapaRelacoesModalButtonComponent } from './mapa-relacoes-modal-button.component';

describe('MapaRelacoesModalButtonComponent', () => {
  it('cada abertura busca de novo: o erro da anterior não fica na tela', async () => {
    const buscar = jasmine.createSpy('buscar').and.returnValues(throwError(() => ({ status: 504, error: null })), of({}));
    TestBed.configureTestingModule({ declarations: [MapaRelacoesModalButtonComponent, MapaRelacoesComponent, ModalComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [BsModalService, { provide: MapaRelacoesService, useValue: { buscar } }, { provide: AlertService, useValue: {} }, { provide: ActivatedRoute, useValue: {} }] });
    const f = TestBed.createComponent(MapaRelacoesModalButtonComponent);
    f.componentRef.setInput('tipo', 'contrato'); f.componentRef.setInput('docEntry', 987654); f.detectChanges();
    const naTela = (seletor: string) => document.querySelector('modal-container ' + seletor);
    const esperar = async (ms: number) => { await new Promise(r => setTimeout(r, ms)); f.changeDetectorRef.markForCheck(); f.detectChanges(); };
    const abrir = async () => { f.nativeElement.querySelector('button').click(); await esperar(400); };
    await abrir(); expect(naTela('.erro-mapa')).not.toBeNull(); expect(naTela('app-mapa-relacoes-grafo')).toBeNull();
    (naTela('.btn-fechar-mapa-relacoes') as HTMLElement).click(); await esperar(900); expect(document.querySelector('modal-container')).toBeNull();
    await abrir(); expect(buscar).toHaveBeenCalledTimes(2);
    expect(naTela('.erro-mapa')).toBeNull(); expect(naTela('app-mapa-relacoes-grafo')).not.toBeNull();
    f.componentInstance.mapaRelacoesModal.closeModal(); await esperar(900); f.destroy();
  });
});
