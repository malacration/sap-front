import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, Observable, of, Subject, throwError } from 'rxjs';
import { UsuarioAtualService } from '../../../../modulos/sap-shared/_services/usuario-atual.service';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { AdiantamentoContratoService } from '../../../service/adiantamento-contrato.service';
import { DownPaymentService } from '../../../service/DownPaymentService';
import { FutureDeliverySalesService } from '../../../service/FutureDeliverySales.service';
import { PixService } from '../../../service/pix.service';
import { ResumoContrato, VendaFuturaService } from '../../../service/venda-futura.service';
import { VendaFuturaSingleComponent } from '../single/single.component';
import { ResumoContratoComponent } from './resumo-contrato.component';

const resumo = (campos: Partial<ResumoContrato> = {}): ResumoContrato => ({
  contrato: 1, situacao: 'BALANCEADO', total: 12850, frete: 350, entregue: 2570, aEntregar: 10000, freteAEntregar: 280,
  adiantamentos: 12850, recebido: 5000, diferenca: 0, entregueSemCobertura: 0, diferencaDasNotas: 0, ...campos,
});
const texto = (e: Element | null) => e?.textContent.replace(/\s+/g, ' ').trim();

describe('ResumoContratoComponent', () => {
  let getResumo: jasmine.Spy<(id: number) => Observable<ResumoContrato>>;

  function montar(...respostas: Observable<ResumoContrato>[]) {
    getResumo = jasmine.createSpy('getResumo').and.returnValues(...respostas);
    TestBed.configureTestingModule({ declarations: [ResumoContratoComponent], imports: [CommonModule],
      providers: [{ provide: VendaFuturaService, useValue: { getResumo } }] });
    const f = TestBed.createComponent(ResumoContratoComponent);
    const tela: HTMLElement = f.nativeElement;
    f.componentRef.setInput('contrato', 1);
    f.detectChanges();
    return { f, tela, ler: (seletor: string) => texto(tela.querySelector(seletor)) };
  }

  it('balanceado: discreto, com os quatro valores e o frete como parte do total', () => {
    const { tela, ler } = montar(of(resumo()));
    expect(ler('.situacao')).toBe('Contrato balanceado');
    expect(tela.querySelector('.resumo-desbalanceado')).toBeNull();
    expect(['.total', '.adiantamentos', '.entregue', '.a-entregar'].map(ler)).toEqual(['R$ 12.850,00', 'R$ 12.850,00', 'R$ 2.570,00', 'R$ 10.000,00']);
    const nomes = [...tela.querySelectorAll('dt')].map(texto);
    expect(nomes).toEqual(['Valor total do contrato inclui R$ 350,00 de frete', 'Total em adiantamentos R$ 5.000,00 já pagos',
      'Total entregue com o frete das notas', 'A entregar em produtos, mais R$ 280,00 de frete']);
    expect(tela.querySelector('.nota')).toBeNull();
  });

  it('faltam e sobram: texto, ícone e destaque', () => {
    for (const [situacao, frase] of [['FALTAM', 'Faltam R$ 1.234,56 em adiantamentos'], ['SOBRAM', 'Sobram R$ 1.234,56 em adiantamentos']] as const) {
      const { tela, ler } = montar(of(resumo({ situacao, diferenca: 1234.56 })));
      expect(ler('.situacao')).toBe(frase);
      expect(tela.querySelector('.resumo-desbalanceado .situacao .fa-balance-scale')).not.toBeNull();
      TestBed.resetTestingModule();
    }
  });

  it('cancelado: nada a entregar, sem comparação', () => {
    const { tela, ler } = montar(of(resumo({ situacao: 'CANCELADO', aEntregar: null, freteAEntregar: null, diferenca: null, entregueSemCobertura: null, diferencaDasNotas: null })));
    expect(ler('.situacao')).toBe('Contrato cancelado: nada a entregar');
    expect(ler('.a-entregar')).toBe('—Nada a entregar');
    expect(tela.querySelector('.resumo-desbalanceado')).toBeNull();
    expect(tela.querySelector('.nota')).toBeNull();
  });

  it('sem nada entregue não fala do frete das notas', () => {
    const { tela } = montar(of(resumo({ entregue: 0 })));
    expect([...tela.querySelectorAll('dt')].map(texto)[2]).toBe('Total entregue');
  });

  it('sem frete e sem adiantamento pago', () => {
    const { tela } = montar(of(resumo({ frete: 0, freteAEntregar: 0, recebido: 0 })));
    expect([...tela.querySelectorAll('dt')].map(texto)).toEqual(['Valor total do contrato sem frete', 'Total em adiantamentos nada pago ainda', 'Total entregue', 'A entregar']);
  });

  it('avisa entrega sem cobertura e explica a conta que não fecha, sem virar desbalanceamento', () => {
    const { tela, ler } = montar(of(resumo({ entregueSemCobertura: 621.67, diferencaDasNotas: -621.67 })));
    expect(ler('.sem-cobertura')).toBe('Já foram entregues R$ 621,67 a mais do que os adiantamentos cobrem.');
    expect(ler('.diferenca-das-notas')).toContain('dá R$ 621,67 a mais que o total');
    expect(tela.querySelector('.resumo-desbalanceado')).toBeNull();
    TestBed.resetTestingModule();
    expect(montar(of(resumo({ diferencaDasNotas: 38925 }))).ler('.diferenca-das-notas')).toContain('dá R$ 38.925,00 a menos que o total');
  });

  it('carregando e com falha não há valor nenhum; tentar de novo traz', () => {
    const primeira = new Subject<ResumoContrato>();
    const { f, tela, ler } = montar(primeira, of(resumo()));
    expect(ler('.situacao')).toContain('Carregando');
    expect(tela.querySelector('.resumo').getAttribute('aria-busy')).toBe('true');
    expect(tela.textContent).not.toContain('R$');
    primeira.error({ status: 503 });
    f.detectChanges();
    expect(ler('.situacao')).toContain('Não foi possível carregar');
    expect(tela.textContent).not.toContain('R$');
    tela.querySelector<HTMLButtonElement>('.tentar-resumo').click();
    f.detectChanges();
    expect(ler('.total')).toBe('R$ 12.850,00');
  });

  it('resposta que não é o resumo deste contrato é falha', () => {
    for (const outra of [{ DocEntry: 1, U_valorFrete: 10 }, resumo({ contrato: 2 }), null]) {
      expect(montar(of(outra as ResumoContrato)).ler('.situacao')).toContain('Não foi possível');
      TestBed.resetTestingModule();
    }
  });

  it('trocar de contrato tira os valores na hora e descarta a resposta atrasada', () => {
    const segundo = new Subject<ResumoContrato>(); const terceiro = new Subject<ResumoContrato>();
    const { f, tela, ler } = montar(of(resumo()), segundo, terceiro);
    f.componentRef.setInput('contrato', 2); f.detectChanges();
    expect(tela.textContent).not.toContain('R$');
    f.componentRef.setInput('contrato', 3); f.detectChanges();
    expect(segundo.observed).toBeFalse();
    terceiro.next(resumo({ contrato: 3, total: 30 })); f.detectChanges();
    expect(ler('.total')).toBe('R$ 30,00');
    f.destroy();
    expect(terceiro.observed).toBeFalse();
    expect(getResumo.calls.allArgs()).toEqual([[1], [2], [3]]);
  });
});

describe('ResumoContratoComponent no contrato aberto', () => {
  function abrir() {
    const getResumo = jasmine.createSpy('getResumo').and.callFake((id: number) => of(resumo({ contrato: id })));
    const get = jasmine.createSpy('get').and.callFake((id: string): Observable<any> => of(contrato(Number(id))));
    const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry, U_status: 'aberto', U_valorFrete: 350 });
    TestBed.configureTestingModule({
      declarations: [VendaFuturaSingleComponent, ResumoContratoComponent], imports: [CommonModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: AuthService, useValue: { hasRole: () => false } },
        { provide: DownPaymentService, useValue: { getBoletosBanco: () => of([]), getByContrato: () => of([]) } },
        { provide: FutureDeliverySalesService, useValue: { getPedidosByContrato: () => of([]) } },
        { provide: VendaFuturaService, useValue: { get, getResumo, getAllItens: () => of([]), getEntregas: () => of([]),
          getSaldo: () => of([{ item: 'P1', contratado: 1, entregue: 0, reservado: 0, aEntregar: 1 }]) } },
        ...[AlertService, PixService, AdiantamentoContratoService, UsuarioAtualService].map(provide => ({ provide, useValue: {} })),
      ],
    });
    const f = TestBed.createComponent(VendaFuturaSingleComponent);
    f.componentRef.setInput('selected', contrato(7));
    f.detectChanges();
    return { f, c: f.componentInstance as any, tela: f.nativeElement as HTMLElement, getResumo, get };
  }

  it('lê uma vez ao abrir e substitui as linhas de frete e total', () => {
    const { tela, getResumo } = abrir();
    expect(getResumo.calls.allArgs()).toEqual([[7]]);
    const nomes = [...tela.querySelectorAll('dl.row dt')].map(texto);
    expect(nomes).toContain('Data de Criação:');
    expect(nomes.filter(it => /frete|valor/i.test(it))).toEqual([]);
    expect(texto(tela.querySelector('app-resumo-contrato .total'))).toBe('R$ 12.850,00');
  });

  it('recarregar o contrato tira os valores até reler, também quando a releitura falha', () => {
    const { f, c, tela, getResumo, get } = abrir();
    const relido = new Subject<any>();
    get.and.returnValue(relido);
    c.recarregar(); f.detectChanges();
    expect(tela.querySelector('app-resumo-contrato').textContent).not.toContain('R$');
    expect(getResumo).toHaveBeenCalledTimes(1);
    relido.error({ status: 500 }); f.detectChanges();
    expect(getResumo).toHaveBeenCalledTimes(2);
    expect(texto(tela.querySelector('app-resumo-contrato .total'))).toBe('R$ 12.850,00');
  });

  it('equalizar, devolver e consultar pagamento, que só releem os adiantamentos, releem o resumo uma vez', () => {
    const { c, getResumo } = abrir();
    c.atualizarAdiantamentos(7, true);
    expect(getResumo).toHaveBeenCalledTimes(2);
    c.atualizarAdiantamentos(7, false);
    expect(getResumo).toHaveBeenCalledTimes(3);
    c.downPaymentService.getByContrato = () => NEVER;
    c.carregarBoletos();
    c.recarregarBoletosBackground();
    expect(getResumo).toHaveBeenCalledTimes(5);
    // resultado de outro contrato não mexe neste
    c.atualizarAdiantamentos(8, true);
    expect(getResumo).toHaveBeenCalledTimes(5);
  });

  it('falha do resumo não derruba o resto da tela', () => {
    const { f, c, tela, getResumo } = abrir();
    getResumo.and.returnValue(throwError(() => ({ status: 503 })));
    c.recarregar(); f.detectChanges();
    expect(tela.querySelector('.tentar-resumo')).not.toBeNull();
    expect(c.erroContrato).toBeFalse();
    expect(tela.querySelector('.erro-contrato')).toBeNull();
  });
});
