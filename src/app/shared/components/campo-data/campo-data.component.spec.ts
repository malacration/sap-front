import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { BsDatepickerDirective, BsDatepickerModule } from 'ngx-bootstrap/datepicker';
import { CampoDataComponent, DataInvalida } from './campo-data.component';

@Component({
    template: `<app-campo-data inputId="campo" [hora]="hora" [estrito]="estrito" [(ngModel)]="valor"
               (ngModelChange)="mudancas = mudancas + 1" [disabled]="desabilitado"></app-campo-data>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
class HostComponent {
  valor: string | DataInvalida | null = null;
  hora = false;
  estrito = false;
  desabilitado = false;
  mudancas = 0;
}

describe('CampoDataComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [HostComponent, CampoDataComponent],
      imports: [FormsModule, NoopAnimationsModule, BsDatepickerModule],
    }).compileComponents();
  });

  function criar(valor: string | null, hora = false, estrito = false) {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.valor = valor;
    fixture.componentInstance.hora = hora;
    fixture.componentInstance.estrito = estrito;
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    tick();
    const debug = fixture.debugElement.query(By.directive(BsDatepickerDirective));
    return {
      fixture,
      host: fixture.componentInstance,
      input: debug.nativeElement as HTMLInputElement,
      picker: debug.injector.get(BsDatepickerDirective),
    };
  }

  it('mostra a string ISO em DD/MM/AAAA sem emitir alteracao', fakeAsync(() => {
    const { host, input, fixture } = criar('2026-09-18');
    expect(input.value).toBe('18/09/2026');
    expect(input.id).toBe('campo');
    expect(host.mudancas).toBe(0);
    fixture.destroy();
  }));

  it('aceita valor com hora vindo do SAP e le no dia certo (sem voltar um dia pelo fuso)', fakeAsync(() => {
    const { input, fixture } = criar('2026-01-01T00:00:00Z');
    expect(input.value).toBe('01/01/2026');
    fixture.destroy();
  }));

  it('devolve YYYY-MM-DD ao escolher uma data', fakeAsync(() => {
    const { host, picker, fixture } = criar(null);
    picker.bsValue = new Date(2026, 8, 18, 14, 30);
    fixture.detectChanges();
    tick();
    expect(host.valor).toBe('2026-09-18');
    expect(host.mudancas).toBe(1);
    fixture.destroy();
  }));

  it('com hora devolve YYYY-MM-DDTHH:mm:00', fakeAsync(() => {
    const { host, picker, fixture } = criar(null, true);
    picker.bsValue = new Date(2026, 8, 18, 14, 30);
    fixture.detectChanges();
    tick();
    expect(host.valor).toBe('2026-09-18T14:30:00');
    fixture.destroy();
  }));

  it('limpar devolve null', fakeAsync(() => {
    const { host, fixture } = criar('2026-09-18');
    const limpar: HTMLButtonElement = fixture.nativeElement.querySelectorAll('button')[1];
    limpar.click();
    fixture.detectChanges();
    tick();
    expect(host.valor).toBeNull();
    fixture.destroy();
  }));

  it('respeita disabled', fakeAsync(() => {
    const { host, input, fixture } = criar('2026-09-18');
    host.desabilitado = true;
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(input.disabled).toBeTrue();
    fixture.nativeElement.querySelectorAll('button').forEach((b: HTMLButtonElement) => expect(b.disabled).toBeTrue());
    fixture.destroy();
  }));

  it('abre o calendario em portugues', fakeAsync(() => {
    const { picker, fixture } = criar('2026-09-18');
    picker.show();
    fixture.detectChanges();
    tick(500);
    const calendario = document.body.querySelector('bs-datepicker-container') as HTMLElement;
    expect(calendario).not.toBeNull();
    const texto = calendario.textContent!.toLowerCase();
    expect(texto).toContain('setembro');
    expect(texto).not.toContain('september');
    picker.hide();
    fixture.destroy();
    tick(500);
  }));

  function confirmarTexto(fixture: any, input: HTMLInputElement, texto: string) {
    input.value = texto;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
  }

  it('padrao (sem estrito): texto que nao e data continua virando null', fakeAsync(() => {
    const { host, input, fixture } = criar('2026-09-18');
    confirmarTexto(fixture, input, 'xx');
    expect(host.valor).toBeNull();
    fixture.destroy();
  }));

  describe('estrito', () => {
    it('texto pela metade chega como DataInvalida e continua no campo (nao vira null nem data adivinhada)', fakeAsync(() => {
      const { host, input, fixture } = criar('2026-09-18', false, true);
      confirmarTexto(fixture, input, '18/09');
      expect(host.valor).toEqual(new DataInvalida('18/09'));
      expect(input.value).toBe('18/09');
      fixture.destroy();
    }));

    // Texto com cara de ISO nunca chega como string: nao da para confundir com a data valida que o campo entrega.
    for (const texto of ['2027-03-27Tlixo', '2027-03-27', '2027-02-31', '31/02/2027', '29/02/2027']) {
      it(`"${texto}" digitado chega como DataInvalida, a cada tecla e no change`, fakeAsync(() => {
        const { host, input, fixture } = criar('2026-09-18', false, true);
        input.value = texto;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(host.valor).toEqual(new DataInvalida(texto));
        confirmarTexto(fixture, input, texto);
        expect(host.valor).toEqual(new DataInvalida(texto));
        expect(input.value).toBe(texto);
        fixture.destroy();
      }));
    }

    it('29/02 de ano bissexto e data valida', fakeAsync(() => {
      const { host, input, fixture } = criar(null, false, true);
      confirmarTexto(fixture, input, '29/02/2028');
      expect(host.valor).toBe('2028-02-29');
      fixture.destroy();
    }));

    it('valor do formulario que nao e data de verdade nao aparece "consertado" no campo', fakeAsync(() => {
      const { host, input, fixture } = criar('2027-02-31', false, true);
      expect(input.value).toBe('');
      expect(host.mudancas).toBe(0);
      fixture.destroy();
    }));

    it('data completa vira ISO a cada tecla, sem esperar o change', fakeAsync(() => {
      const { host, input, fixture } = criar('2026-09-18', false, true);
      input.value = '19/09/2026';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(host.valor).toBe('2026-09-19');
      expect(host.mudancas).toBe(1);
      input.dispatchEvent(new Event('change', { bubbles: true }));
      fixture.detectChanges();
      tick();
      expect(host.valor).toBe('2026-09-19');
      expect(host.mudancas).toBe(1);
      expect(input.value).toBe('19/09/2026');
      fixture.destroy();
    }));

    it('campo apagado e null', fakeAsync(() => {
      const { host, input, fixture } = criar('2026-09-18', false, true);
      confirmarTexto(fixture, input, '');
      expect(host.valor).toBeNull();
      fixture.destroy();
    }));

    it('escolher no calendario continua devolvendo ISO', fakeAsync(() => {
      const { host, picker, fixture } = criar(null, false, true);
      picker.bsValue = new Date(2026, 8, 18);
      fixture.detectChanges();
      tick();
      expect(host.valor).toBe('2026-09-18');
      fixture.destroy();
    }));
  });
});
