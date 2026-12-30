import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AlertService } from '../../shared/service/alert.service';
import { NovaVersaoComponent } from './nova-versao.component';
import { RascunhosAbertosService, SituacaoRascunho } from './rascunhos-abertos.service';

describe('NovaVersaoComponent', () => {
  let versoes: Subject<any>; let checkForUpdate: jasmine.Spy; let alerta: jasmine.SpyObj<AlertService>; let recarregou: jasmine.Spy;
  function criar(isEnabled = true) {
    versoes = new Subject(); checkForUpdate = jasmine.createSpy('checkForUpdate').and.rejectWith(new Error('sem rede'));
    alerta = jasmine.createSpyObj('AlertService', ['confirm', 'atencao']);
    TestBed.configureTestingModule({ declarations: [NovaVersaoComponent], providers: [
      { provide: SwUpdate, useValue: { isEnabled, versionUpdates: versoes, checkForUpdate } }, { provide: AlertService, useValue: alerta }] });
    recarregou = spyOn(NovaVersaoComponent.prototype as any, 'recarregarPagina');
    const f = TestBed.createComponent(NovaVersaoComponent); f.detectChanges();
    const botao = (classe: string) => f.nativeElement.querySelector(classe) as HTMLButtonElement;
    const chegar = (type = 'VERSION_READY') => { versoes.next({ type }); f.detectChanges(); };
    return { f, botao, chegar };
  }

  it('avisa só quando a versão já foi baixada, e nunca recarrega sozinho', () => {
    const { f, botao, chegar } = criar();
    chegar('VERSION_DETECTED'); expect(botao('.recarregar')).toBeNull();
    chegar(); expect(f.nativeElement.querySelector('[role=status]').textContent).toContain('Nova versão disponível'); expect(recarregou).not.toHaveBeenCalled();
    botao('.depois').click(); f.detectChanges(); expect(botao('.recarregar')).toBeNull(); expect(recarregou).not.toHaveBeenCalled();
    chegar(); botao('.recarregar').click(); expect(recarregou).toHaveBeenCalledTimes(1); expect(alerta.confirm).not.toHaveBeenCalled();
  });

  it('com retirada ou troca em preenchimento pergunta antes; durante o envio não recarrega', async () => {
    const { f, chegar } = criar(); chegar(); const rascunhos = TestBed.inject(RascunhosAbertosService);
    let situacao: SituacaoRascunho = 'rascunho'; const sair = rascunhos.vigiar(() => situacao);
    alerta.confirm.and.resolveTo({ isConfirmed: false } as any); await f.componentInstance.recarregar();
    expect(alerta.confirm.calls.mostRecent().args[0]).toContain('os dados digitados serão perdidos'); expect(recarregou).not.toHaveBeenCalled(); expect(rascunhos.descartados).toBeFalse();
    situacao = 'enviando'; await f.componentInstance.recarregar(); expect(alerta.atencao).toHaveBeenCalledTimes(1); expect(recarregou).not.toHaveBeenCalled();
    situacao = 'rascunho'; alerta.confirm.and.resolveTo({ isConfirmed: true } as any); await f.componentInstance.recarregar();
    expect(recarregou).toHaveBeenCalledTimes(1); expect(rascunhos.descartados).toBeTrue();
    sair(); expect(rascunhos.situacao).toBeNull();
  });

  it('a aba que fica aberta procura versão nova de tempos em tempos, até sair', () => {
    jasmine.clock().install();
    try {
      const { f } = criar(); expect(checkForUpdate).not.toHaveBeenCalled();
      jasmine.clock().tick(61 * 60 * 1000); expect(checkForUpdate).toHaveBeenCalledTimes(2);
      f.destroy(); jasmine.clock().tick(61 * 60 * 1000); expect(checkForUpdate).toHaveBeenCalledTimes(2);
    } finally { jasmine.clock().uninstall(); }
  });

  it('sem service worker não faz nada', () => {
    const { botao, chegar } = criar(false); chegar(); expect(botao('.recarregar')).toBeNull(); expect(versoes.observed).toBeFalse();
  });
});
