import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { BPAddress } from '../../../model/business-partner/business-partner';
import { EnderecoComponent } from './endereco.component';

describe('EnderecoComponent - formulário público', () => {
  for (const tipo of ['bo_ShipTo', 'bo_BillTo']) {
    it(`não mostra a localidade, que o servidor ignora por definir o frete (${tipo})`, () => {
      TestBed.configureTestingModule({ declarations: [EnderecoComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA] });
      const fixture = TestBed.createComponent(EnderecoComponent);
      const endereco = Object.assign(new BPAddress('Fazenda'), { AddressType: tipo, U_Localidade: 12 });
      fixture.componentRef.setInput('endereco', endereco); fixture.detectChanges();
      const tela: HTMLElement = fixture.nativeElement;
      expect(tela.textContent).toContain('Endereço Selecionado - Fazenda'); expect(tela.querySelector('#cep')).not.toBeNull();
      expect(tela.textContent).not.toContain('Localidade'); expect(tela.querySelector('app-localidade-search')).toBeNull();
      expect(endereco.U_Localidade).toBe(12);
    });
  }
});
