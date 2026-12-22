import Swal from 'sweetalert2';
import { AlertService } from './alert.service';

describe('AlertService - confirmações e avisos', () => {
  it('preserva quebras e identifica a ação destrutiva em português', () => {
    const fire = spyOn(Swal, 'fire').and.returnValue(Promise.resolve({} as any));
    new AlertService().confirm('Linha 1\nLinha 2', 'Cancelar contrato', true);
    const opcoes: any = fire.calls.mostRecent().args[0];
    expect(opcoes.confirmButtonText).toBe('Cancelar contrato');
    expect(opcoes.cancelButtonText).toBe('Cancelar');
    expect(opcoes.confirmButtonColor).toBe('#dc3545');
    new AlertService().confirm('Texto', 'Cancelar contrato', true, 'Voltar');
    expect((fire.calls.mostRecent().args[0] as any).cancelButtonText).toBe('Voltar');
    expect(opcoes.customClass.htmlContainer).toBe('alert-preserve-lines');
  });
  it('info e error preservam as quebras de linha', () => {
    const fire = spyOn(Swal, 'fire').and.returnValue(Promise.resolve({} as any));
    const alerta = new AlertService();
    for (const mostrar of [() => alerta.info('a\nb'), () => alerta.error('a\nb')]) {
      mostrar();
      expect((fire.calls.mostRecent().args[0] as any).customClass.htmlContainer).toBe('alert-preserve-lines');
    }
  });
  it('mostra alerta de atenção com título e ícone de aviso', () => {
    const fire = spyOn(Swal, 'fire').and.returnValue(Promise.resolve({} as any));
    new AlertService().atencao('Pendência');
    const opcoes: any = fire.calls.mostRecent().args[0];
    expect(opcoes.title).toBe('Atenção'); expect(opcoes.icon).toBe('warning');
  });
});
