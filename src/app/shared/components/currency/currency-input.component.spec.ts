import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { campoMoeda, estabilizar } from './campo-moeda.testing';
import { CurrencyInputComponent } from './currency-input.component';

@Component({ template: '<app-currency-input [(ngModel)]="valor"></app-currency-input>', changeDetection: ChangeDetectionStrategy.Eager, standalone: false })
class TelaComponent { valor: number | null | undefined = null; }

describe('CurrencyInputComponent', () => {
  const montar = async (valor: number | null | undefined) => {
    TestBed.resetTestingModule().configureTestingModule({ declarations: [TelaComponent, CurrencyInputComponent], imports: [FormsModule] });
    const f = TestBed.createComponent(TelaComponent); f.componentInstance.valor = valor; await estabilizar(f);
    return { f, tela: f.componentInstance, campo: campoMoeda(f) };
  };

  it('entrar e sair sem digitar mantém e mostra o valor atual', async () => {
    for (const [valor, texto] of [[600, 'R$ 600,00'], [1234.56, 'R$ 1.234,56'], [0.5, 'R$ 0,50'], [0, '0,00'], [null, '0,00']] as [number | null, string][]) {
      const { tela, campo } = await montar(valor);
      campo.entrarESair(); campo.entrarESair();
      expect([campo.texto(), tela.valor]).withContext(texto).toEqual([texto, valor]);
    }
  });

  it('valor digitado: mostra o que envia, também depois de entrar e sair de novo', async () => {
    const { tela, campo } = await montar(600);
    campo.digitar('123456'); expect([campo.texto(), tela.valor]).toEqual(['R$ 1.234,56', 1234.56]);
    campo.entrarESair(); expect([campo.texto(), tela.valor]).toEqual(['R$ 1.234,56', 1234.56]);
  });

  it('campo esvaziado mostra e envia zero, antes e depois de sair, mesmo se já era zero', async () => {
    for (const valor of [600, 0, null]) {
      const { tela, campo } = await montar(valor);
      campo.escrever(''); expect([campo.texto(), tela.valor]).withContext(`${valor}, no campo`).toEqual(['0,00', 0]);
      campo.digitar(''); expect([campo.texto(), tela.valor]).withContext(`${valor}, ao sair`).toEqual(['0,00', 0]);
    }
  });

  it('caractere que não é número não fica no campo', async () => {
    const { tela, campo } = await montar(600);
    campo.escrever('6,00'); campo.escrever('6,00a'); expect([campo.texto(), tela.valor]).toEqual(['6,00', 6]);
  });

  it('valor trocado pela tela substitui o digitado, inclusive quando fica sem valor', async () => {
    for (const novo of [null, undefined] as (null | undefined)[]) {
      const { f, tela, campo } = await montar(1);
      campo.digitar('500'); tela.valor = novo; await estabilizar(f); campo.entrarESair();
      expect([campo.texto(), tela.valor]).toEqual(['0,00', novo]);
    }
  });
});
