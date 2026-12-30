import { Component, ViewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BsModalService } from 'ngx-bootstrap/modal';
import { ModalComponent } from './modal.component';

@Component({ template: `<app-modal #a title="Retirada"></app-modal><app-modal #b title="Troca" ariaLabelledBy="meu-titulo"></app-modal>`, standalone: false })
class DoisModaisComponent { @ViewChild('a') a: ModalComponent; @ViewChild('b') b: ModalComponent; }

describe('ModalComponent - nome acessível', () => {
  it('todo diálogo é anunciado pelo título, com id gerado ou o informado', async () => {
    TestBed.configureTestingModule({ declarations: [DoisModaisComponent, ModalComponent], providers: [BsModalService] });
    const f = TestBed.createComponent(DoisModaisComponent); f.detectChanges();
    const { a, b } = f.componentInstance; expect(a.idTitulo).not.toBe(b.idTitulo); expect(b.idTitulo).toBe('meu-titulo');
    for (const [modal, titulo] of [[a, 'Retirada'], [b, 'Troca']] as const) {
      modal.openModal(); f.detectChanges(); await new Promise(r => setTimeout(r, 400));
      const id = document.querySelector('modal-container').getAttribute('aria-labelledby');
      expect(id).toBe(modal.idTitulo); expect(document.getElementById(id).textContent).toBe(titulo);
      modal.closeModal(); await new Promise(r => setTimeout(r, 900));
    }
    f.destroy();
  });
});

describe('ModalComponent - fechamento de rascunho', () => {
  it('requests confirmation instead of closing a blocked modal', async () => {
    let config: any;
    const service = { show: (_template: any, options: any) => { config = options; return { hide: jasmine.createSpy('hide') }; } };
    const modal = new ModalComponent(service as any, { detectChanges: () => {} } as any);
    modal.fechamentoBloqueado = true; modal.perguntarAoFecharBloqueado = true;
    const requested = spyOn(modal.fechamentoSolicitado, 'emit');
    modal.openModal();
    await expectAsync(config.closeInterceptor()).toBeRejected();
    expect(requested).toHaveBeenCalledTimes(1);
    modal.fecharPeloX(); expect(requested).toHaveBeenCalledTimes(2);
    expect(modal.modalRef!.hide).not.toHaveBeenCalled();
  });
});
