import { of, throwError } from 'rxjs';
import { LiberacaoTravaComponent } from './liberacao-trava.component';
import { RegraPermitida } from '../../service/trava-otp.service';

describe('LiberacaoTravaComponent - regras permitidas e regras de contrato', () => {

  const regras: RegraPermitida[] = [
    { codigo: 'CUSTO', descricao: 'Custo', vinculaContrato: false, aceitaLimite: false, aceitaVencimento: false },
    { codigo: 'INADIMPLENCIA_CONTRATO', descricao: 'Inadimplencia', vinculaContrato: true, aceitaLimite: false, aceitaVencimento: true },
    { codigo: 'DESCONTO_CONTRATO', descricao: 'Desconto', vinculaContrato: true, aceitaLimite: true, aceitaVencimento: false },
    { codigo: 'FRETE_TROCA', descricao: 'Frete', vinculaContrato: true, aceitaLimite: false, aceitaVencimento: false, aceitaFrete: true },
  ];
  let gerar: jasmine.Spy;
  let component: LiberacaoTravaComponent;

  beforeEach(() => {
    gerar = jasmine.createSpy('gerar').and.returnValue(of({ regra: 'X', codigo: 'ABC123', expiraEmSegundos: 60 }));
    component = new LiberacaoTravaComponent({ regrasPermitidas: () => of(regras), gerar } as any);
    component.ngOnInit();
  });

  afterEach(() => component.ngOnDestroy());

  it('usa so as regras permitidas e seleciona a primeira quando a padrao nao vem', () => {
    expect(component.regras.length).toEqual(4);
    expect(component.regra).toEqual('CUSTO');
  });

  it('regra comum gera sem contrato', () => {
    component.gerar();
    expect(gerar).toHaveBeenCalledWith('CUSTO', {});
    expect(component.codigo).toEqual('ABC123');
  });

  it('regra de contrato exige o numero do contrato', () => {
    component.regra = 'INADIMPLENCIA_CONTRATO';
    component.mudouRegra();
    component.gerar();
    expect(gerar).not.toHaveBeenCalled();
    expect(component.erro).toContain('contrato');
  });

  it('inadimplencia leva o novo vencimento e nao o limite', () => {
    component.regra = 'INADIMPLENCIA_CONTRATO';
    component.contrato = 658;
    component.limite = 10;
    component.vencimento = '2026-12-30';
    component.gerar();
    expect(gerar).toHaveBeenCalledWith('INADIMPLENCIA_CONTRATO', { contrato: 658, limite: null, vencimento: '2026-12-30', frete: null });
  });

  it('desconto leva o limite e recusa limite fora de 0..100', () => {
    component.regra = 'DESCONTO_CONTRATO';
    component.contrato = 658;
    component.limite = 150;
    component.gerar();
    expect(gerar).not.toHaveBeenCalled();
    component.limite = null;
    component.gerar();
    expect(gerar).not.toHaveBeenCalled();
    expect(component.erro).toContain('desconto maximo');
    component.limite = 17;
    component.gerar();
    expect(gerar).toHaveBeenCalledWith('DESCONTO_CONTRATO', { contrato: 658, limite: 17, vencimento: null, frete: null });
  });

  it('frete exige o valor aprovado por unidade', () => {
    component.regra = 'FRETE_TROCA';
    component.mudouRegra();
    component.contrato = 658;
    component.gerar();
    expect(gerar).not.toHaveBeenCalled();
    expect(component.erro).toContain('frete');
    component.frete = 30;
    component.gerar();
    expect(gerar).toHaveBeenCalledWith('FRETE_TROCA', { contrato: 658, limite: null, vencimento: null, frete: 30 });
  });

  it('trocar de regra descarta o codigo anterior', () => {
    component.gerar();
    component.regra = 'DESCONTO_CONTRATO';
    component.mudouRegra();
    expect(component.codigo).toBeNull();
  });

  it('mostra a mensagem do backend em 400', () => {
    gerar.and.returnValue(throwError(() => ({ status: 400, error: { mensagem: 'Contrato 1 nao encontrado' } })));
    component.gerar();
    expect(component.erro).toEqual('Contrato 1 nao encontrado');
  });
});
