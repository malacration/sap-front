import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { of } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { ContratoRevisaoStatus, SanitizacaoContratoService } from '../../service/sanitizacao-contrato.service';
import { SanitizacaoStatusContratoComponent } from './sanitizacao-status-contrato.component';

describe('SanitizacaoStatusContratoComponent', () => {
  registerLocaleData(localePt, 'pt-BR');
  const contrato = (id: number, nomeCliente: string) => ({
    contrato: id, docNum: id, filial: 1, cliente: `C${id}`, nomeCliente, status: 'entregue', itens: [{ item: 'A', contratado: 10, entregue: 4 }],
  }) as unknown as ContratoRevisaoStatus;
  const montar = async () => {
    const service = jasmine.createSpyObj('SanitizacaoContratoService', ['previaStatus', 'aplicarStatus']);
    service.previaStatus.and.returnValue(of([contrato(31, 'Alfa'), contrato(20, 'Alfa'), contrato(12, 'Beta')]));
    service.aplicarStatus.and.callFake((id: number) => of({ contrato: id, status: 'APLICADO', mensagem: 'ok' }));
    const alerta = jasmine.createSpyObj('AlertService', ['confirm']); alerta.confirm.and.resolveTo({ isConfirmed: false });
    TestBed.configureTestingModule({ declarations: [SanitizacaoStatusContratoComponent], imports: [FormsModule],
      providers: [{ provide: SanitizacaoContratoService, useValue: service }, { provide: AlertService, useValue: alerta }] });
    const f = TestBed.createComponent(SanitizacaoStatusContratoComponent); const c = f.componentInstance;
    const ver = () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); };
    await c.verificar(); ver();
    return { c, service, alerta, ver, fora: (): string | null => f.nativeElement.querySelector('.fora-do-filtro')?.textContent.trim() ?? null,
      reabrir: f.nativeElement.querySelector('.reabrir-selecionados') as HTMLButtonElement };
  };

  it('conta ao lado do botão os selecionados que o filtro esconde', async () => {
    const { c, ver, fora } = await montar();
    c.filtro = 'alfa'; c.selecionarVisiveis(); ver(); expect(fora()).toBeNull();
    c.filtro = 'beta'; c.selecionarVisiveis(); ver(); expect(fora()).toBe('Selecionados fora do filtro: 2');
    c.filtro = 'nenhum'; ver(); expect(fora()).toBe('Selecionados fora do filtro: 3');
    c.filtro = ''; ver(); expect(fora()).toBeNull();
  });

  it('a confirmação traz o número de cada contrato, também os escondidos, e começa no Cancelar', async () => {
    const { c, service, alerta, ver, reabrir } = await montar();
    c.selecionarVisiveis(); c.filtro = 'beta'; ver();
    expect(reabrir.textContent).toContain('Reabrir contratos');
    reabrir.click();
    const [texto, botao, , cancelar, focarCancelar] = alerta.confirm.calls.mostRecent().args;
    expect(texto).toContain('Os contratos abaixo voltarão para Aberto no SAP.'); expect(texto).toContain('12, 20, 31');
    expect([botao, cancelar, focarCancelar]).toEqual(['Reabrir contratos', 'Cancelar', true]);
    await Promise.resolve(); expect(service.aplicarStatus).not.toHaveBeenCalled(); expect(c.selecionados.size).toBe(3);
  });

  it('confirmado, reabre exatamente os contratos listados; um só fala no singular', async () => {
    const { c, service, alerta } = await montar(); alerta.confirm.and.resolveTo({ isConfirmed: true });
    c.selecionarVisiveis(); c.selecionar(c.contratos[1], false); await c.reabrir([...c.selecionados]);
    expect(service.aplicarStatus.calls.allArgs().flat().sort()).toEqual([12, 31]); expect(alerta.confirm.calls.mostRecent().args[0]).toContain('12, 31');
    await c.reabrir([20]);
    expect(alerta.confirm.calls.mostRecent().args.slice(0, 2)).toEqual([jasmine.stringContaining('Reabrir o contrato 20?'), 'Reabrir contrato']);
  });
});
