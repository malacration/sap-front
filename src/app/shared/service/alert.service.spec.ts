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

describe('AlertService - conferência ao digitar (diálogo real)', () => {
  const validar = (valor: string) => valor.trim().length < 10 ? `Faltam caracteres (agora: ${valor.trim().length})` : null;
  const aberto = async (inputValue = '') => {
    let abriu: () => void; const espera = new Promise<void>(r => abriu = r);
    const abrir = Swal.fire.bind(Swal);
    spyOn(Swal, 'fire').and.callFake(((o: any) => abrir({ ...o, didOpen: (e: any) => { o.didOpen(e); abriu(); } })) as any);
    const resposta = new AlertService().confirmWithInput('Texto', 'textarea', { inputValue }, validar);
    await espera;
    const campo = Swal.getInput()!;
    return { resposta, digitar: (texto: string) => { campo.value = texto; campo.dispatchEvent(new Event('input', { bubbles: true })); } };
  };
  const erro = () => { const m = Swal.getValidationMessage()!; return getComputedStyle(m).display === 'none' ? '' : m.textContent; };
  const desligado = () => Swal.getConfirmButton()!.disabled;
  // o fechamento e animado: ate terminar, o dialogo cobre a pagina do proximo teste (elementFromPoint achava o dialogo)
  afterEach(async () => {
    Swal.close();
    for (let i = 0; i < 100 && document.querySelector('.swal2-container'); i++) await new Promise(r => setTimeout(r, 20));
    expect(document.querySelector('.swal2-container')).toBeNull();
  });

  it('confirm: com focarCancelar o foco começa no cancelar; sem ele, continua no confirmar', async () => {
    let abriu: () => void; const abrir = Swal.fire.bind(Swal);
    spyOn(Swal, 'fire').and.callFake(((o: any) => abrir({ ...o, didOpen: () => abriu() })) as any);
    for (const [focar, botao] of [[true, () => Swal.getCancelButton()], [undefined, () => Swal.getConfirmButton()]] as const) {
      const espera = new Promise<void>(r => abriu = r); new AlertService().confirm('Texto', 'Reabrir contratos', false, 'Cancelar', focar);
      await espera; await new Promise(r => setTimeout(r)); expect(document.activeElement).toBe(botao());
    }
  });
  it('abre com o botão desligado e sem erro; o erro acompanha o texto e some quando ele serve', async () => {
    const { resposta, digitar } = await aberto();
    expect(desligado()).toBeTrue(); expect(erro()).toBe('');
    digitar('curto'); expect(desligado()).toBeTrue(); expect(erro()).toContain('agora: 5');
    digitar('curto mas'); expect(erro()).toContain('agora: 9');
    digitar('texto suficiente'); expect(desligado()).toBeFalse(); expect(erro()).toBe('');
    digitar(''); expect(desligado()).toBeTrue(); expect(erro()).toBe('');
    digitar('texto suficiente'); Swal.clickConfirm();
    expect((await resposta).value).toBe('texto suficiente');
  });
  it('rascunho que já serve abre com o botão ligado', async () => {
    await aberto('rascunho anterior'); expect(desligado()).toBeFalse(); expect(erro()).toBe('');
  });
});
