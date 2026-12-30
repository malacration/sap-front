import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of, Subject, throwError } from 'rxjs';
import { LiberacaoTravaComponent } from './liberacao-trava.component';
import { RegraPermitida, TravaOtpService } from '../../service/trava-otp.service';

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

  describe('código gerado', () => {
    let f: ComponentFixture<LiberacaoTravaComponent>;
    const tela = () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); return f.nativeElement as HTMLElement; };
    beforeEach(async () => {
      TestBed.configureTestingModule({ declarations: [LiberacaoTravaComponent], imports: [FormsModule],
        providers: [{ provide: TravaOtpService, useValue: { regrasPermitidas: () => of(regras), gerar } }] });
      f = TestBed.createComponent(LiberacaoTravaComponent); const c = f.componentInstance;
      tela(); c.regra = 'DESCONTO_CONTRATO'; c.contrato = 681; c.limite = 5; tela(); await f.whenStable(); tela();
    });
    afterEach(() => f.destroy());
    const digitar = (id: string, valor: string) => { const campo = tela().querySelector<HTMLInputElement>('#' + id); campo.value = valor; campo.dispatchEvent(new Event('input')); };

    it('mostra o contrato do código; mudar qualquer dado descarta o código', () => {
      for (const [campo, valor] of [['contrato', '682'], ['limite', '50']]) {
        f.componentInstance.contrato = 681; f.componentInstance.gerar();
        expect(tela().textContent).toContain('· contrato 681'); expect(tela().textContent).toContain('ABC123');
        digitar(campo, valor);
        expect(tela().textContent).not.toContain('ABC123'); expect(tela().textContent).not.toContain('· contrato');
      }
    });
    it('o novo vencimento começa em hoje, pela data local, mesmo à noite', () => {
      jasmine.clock().install();
      try {
        jasmine.clock().mockDate(new Date(2027, 0, 5, 23, 30));
        f.componentInstance.regra = 'INADIMPLENCIA_CONTRATO';
        expect(tela().querySelector<HTMLInputElement>('#vencimento').min).toBe('2027-01-05');
      } finally { jasmine.clock().uninstall(); }
    });
    it('resposta que chega depois de mudar o contrato não aparece', () => {
      const resposta = new Subject<any>(); gerar.and.returnValue(resposta);
      f.componentInstance.gerar(); digitar('contrato', '682');
      expect(resposta.observed).toBeFalse(); expect(f.componentInstance.carregando).toBeFalse(); expect(f.componentInstance.codigo).toBeNull();
    });
    it('o tempo acaba e nada é gerado sem clique', fakeAsync(() => {
      f.componentInstance.gerar(); tick(59000); expect(tela().querySelector('.codigo-vencido')).toBeNull();
      tick(600000);
      expect(gerar).toHaveBeenCalledTimes(1); expect(tela().querySelector('.codigo-vencido')).not.toBeNull(); expect(f.componentInstance.segundosRestantes).toBe(0);
      f.componentInstance.gerar(); expect(gerar).toHaveBeenCalledTimes(2); expect(tela().querySelector('.codigo-vencido')).toBeNull(); f.destroy();
    }));
  });
});
