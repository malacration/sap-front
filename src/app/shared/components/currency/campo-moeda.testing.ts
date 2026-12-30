import { ComponentFixture } from '@angular/core/testing';

/** Usa o campo de moeda como a pessoa usa. Para os specs das telas que têm o campo. */
export function campoMoeda(f: ComponentFixture<unknown>, seletor = 'app-currency-input') {
  const campo: HTMLInputElement = f.nativeElement.querySelector(`${seletor} input`);
  const evento = (nome: string) => { campo.dispatchEvent(new Event(nome)); f.detectChanges(); };
  return {
    texto: () => campo.value.replace(/\s/g, ' '),
    entrarESair: () => { evento('focus'); evento('blur'); },
    digitar: (texto: string) => { evento('focus'); campo.value = texto; evento('input'); evento('blur'); },
    /** Sem sair do campo. */
    escrever: (texto: string) => { campo.value = texto; evento('input'); },
  };
}

/** O ngModel escreve no campo em um microtask. */
export async function estabilizar(f: ComponentFixture<unknown>): Promise<void> {
  f.detectChanges(); await f.whenStable(); f.detectChanges();
}
