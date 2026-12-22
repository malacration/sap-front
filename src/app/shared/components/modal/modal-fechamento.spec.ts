import { ModalComponent } from './modal.component';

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
