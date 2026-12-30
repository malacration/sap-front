import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { PixPagamentoStatus } from '../../service/pix.service';

/** Resposta da consulta manual de um PIX: o mesmo conteúdo nos diálogos do contrato, do pedido e das contas a receber. */
@Component({
    selector: 'app-status-pagamento-pix',
    templateUrl: './status-pagamento-pix.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class StatusPagamentoPixComponent {
  @Input() pagamento: PixPagamentoStatus;

  /** Pago no banco sem baixa confirmada não é "Pago". Sem `situacaoBaixa` (servidor anterior ao campo) fica "Pago": lá a consulta já fez ou conferiu a baixa. */
  get situacao(): { texto: string; classe: string } {
    if (!this.pagamento.paid) return { texto: 'Pendente', classe: 'text-warning' };
    switch (this.pagamento.situacaoBaixa) {
      case 'CONCILIACAO_MANUAL':
        return { texto: 'Pago no banco. Precisa de conciliação manual: fale com o financeiro.', classe: 'text-warning' };
      case 'PENDENTE':
        return { texto: 'Pago no banco. A baixa no SAP ainda não foi confirmada.', classe: 'text-warning' };
      case 'NAO_CONFERIDA':
        return { texto: 'Pago no banco. A baixa no SAP não foi conferida aqui.', classe: 'text-info' };
      default:
        return { texto: 'Pago', classe: 'text-success' };
    }
  }
}
