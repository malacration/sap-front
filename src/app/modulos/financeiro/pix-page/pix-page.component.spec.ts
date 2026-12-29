import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { PixService } from '../../../sap/service/pix.service';
import { campoMoeda, estabilizar } from '../../../shared/components/currency/campo-moeda.testing';
import { CurrencyInputComponent } from '../../../shared/components/currency/currency-input.component';
import { PixPageComponent } from './pix-page.component';

describe('PixPageComponent - valor', () => {
  it('cobra o valor que aparece no campo; esvaziado, não gera', async () => {
    const pix = { gerarPixPedido: jasmine.createSpy('gerarPixPedido').and.returnValue(of({})) };
    TestBed.configureTestingModule({ declarations: [PixPageComponent, CurrencyInputComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA], providers: [{ provide: PixService, useValue: pix }] });
    const f = TestBed.createComponent(PixPageComponent), c = f.componentInstance;
    c.parceiroCodigo = 'C1'; c.filialSelecionada = { Bplid: '2' } as any; await estabilizar(f);
    const campo = campoMoeda(f), gerar: HTMLButtonElement = f.nativeElement.querySelector('.btn-success');
    campo.digitar('50000'); campo.digitar(''); expect(campo.texto()).toBe('0,00'); expect(gerar.disabled).toBeTrue();
    campo.digitar('50000'); campo.entrarESair(); expect(campo.texto()).toBe('R$ 500,00'); expect(gerar.disabled).toBeFalse();
    gerar.click(); expect(pix.gerarPixPedido.calls.mostRecent().args[0].valor).toBe(500);
  });
});
