import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DualListBoxComponent } from './dual-list-box.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { OrdemCarregamentoService } from '../../service/ordem-carregamento.service';

describe('DualListBoxComponent - utilizacao', () => {
  function render(linha: any) {
    TestBed.configureTestingModule({
      declarations: [DualListBoxComponent],
      imports: [CommonModule, FormsModule],
      providers: [{ provide: AlertService, useValue: {} }, { provide: OrdemCarregamentoService, useValue: {} }],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(DualListBoxComponent);
    fixture.componentInstance.availableItems = [{ ...linha }];
    fixture.componentInstance.selectedItems = [{ ...linha, DocEntry: 2, DocNum: 2 }];
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelectorAll('.item-details');
  }
  const base = { DocEntry: 1, DocNum: 1, CardCode: 'C1', ItemCode: 'I1', Dscription: 'Item', Quantity: 1, Weight1: 1, DistribSum: 0 };

  it('mostra o nome da utilizacao nas duas listas e nunca o codigo', () => {
    const linhas = render({ ...base, Usage: 17, UsageName: 'Venda de mercadoria' });
    expect(linhas.length).toBe(2);
    linhas.forEach(l => {
      expect(l.textContent).toContain('Utilização: Venda de mercadoria');
      expect(l.textContent).not.toContain('17');
    });
  });

  it('omite a utilizacao quando nao vem nome', () => {
    render({ ...base, UsageName: null }).forEach(l => expect(l.textContent).not.toContain('Utilização'));
  });
});

describe('DualListBoxComponent - data de lancamento', () => {
  function textoGrupo(DocDate: any) {
    TestBed.configureTestingModule({
      declarations: [DualListBoxComponent],
      imports: [CommonModule, FormsModule],
      providers: [{ provide: AlertService, useValue: {} }, { provide: OrdemCarregamentoService, useValue: {} }],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const fixture = TestBed.createComponent(DualListBoxComponent);
    fixture.componentInstance.selectedItems = [{ DocEntry: 2, DocNum: 2, CardCode: 'C1', ItemCode: 'I1', Quantity: 1, Weight1: 1, DocDate } as any];
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).textContent;
  }

  it('nao mostra data ausente ou epoch', () => {
    [undefined, null, 0, '1970-01-01', '1970-01-01T00:00:00.000+00:00'].forEach(d => {
      TestBed.resetTestingModule();
      expect(textoGrupo(d)).not.toContain('Data de lançamento');
    });
  });

  it('mostra data valida', () => {
    expect(textoGrupo('2026-12-01')).toContain('Data de lançamento: 01/12/2026');
  });
});
