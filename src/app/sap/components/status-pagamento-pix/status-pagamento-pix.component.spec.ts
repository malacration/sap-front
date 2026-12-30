import { TestBed } from '@angular/core/testing';
import { StatusPagamentoPixComponent } from './status-pagamento-pix.component';

describe('StatusPagamentoPixComponent', () => {
  const status = (pagamento: any) => {
    TestBed.resetTestingModule().configureTestingModule({ declarations: [StatusPagamentoPixComponent] });
    const f = TestBed.createComponent(StatusPagamentoPixComponent); f.componentInstance.pagamento = pagamento; f.detectChanges();
    const linha = f.nativeElement.querySelector('span'); return [linha.textContent.trim(), linha.className];
  };

  it('pago no banco sem baixa confirmada não aparece como "Pago"', () => {
    expect(status({ paid: true, situacaoBaixa: 'CONCILIACAO_MANUAL' })).toEqual(['Pago no banco. Precisa de conciliação manual: fale com o financeiro.', 'text-warning']);
    expect(status({ paid: true, situacaoBaixa: 'PENDENTE' })).toEqual(['Pago no banco. A baixa no SAP ainda não foi confirmada.', 'text-warning']);
    expect(status({ paid: true, situacaoBaixa: 'NAO_CONFERIDA' })).toEqual(['Pago no banco. A baixa no SAP não foi conferida aqui.', 'text-info']);
    expect(status({ paid: true, situacaoBaixa: 'BAIXADO' })).toEqual(['Pago', 'text-success']);
  });

  it('sem o campo, ou sem pagamento no banco, fica como antes', () => {
    for (const situacaoBaixa of [undefined, null]) {
      expect(status({ paid: true, situacaoBaixa })).toEqual(['Pago', 'text-success']);
      expect(status({ paid: false, situacaoBaixa })).toEqual(['Pendente', 'text-warning']);
    }
    for (const situacaoBaixa of ['PENDENTE', 'NAO_CONFERIDA']) expect(status({ paid: false, situacaoBaixa })).toEqual(['Pendente', 'text-warning']);
  });
});
