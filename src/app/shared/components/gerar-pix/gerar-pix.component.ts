import { Component, EventEmitter, Input, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { PixGeradoItem, PixPedidoRequest, PixService, SaldoPixPedido } from '../../../sap/service/pix.service';
import { ModalComponent } from '../modal/modal.component';
import { DocumentList } from '../../../sap/model/markting/document-list';
import { Branch } from '../../../sap/model/branch';
import { Icons } from '../../icons';

type Etapa = 'selecao' | 'loading' | 'resultado' | 'erro';
type TipoPagamento = 'total' | 'parcial';
import { composicaoPix } from '../../../sap/model/markting/composicao-pix';

@Component({
    selector: 'app-gerar-pix',
    templateUrl: './gerar-pix.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class GerarPixComponent {
  readonly icons = Icons;

  @Input() pedido?: DocumentList;

  @Output() pixGerado = new EventEmitter<void>();

  @ViewChild('modal') modal: ModalComponent;

  etapa: Etapa = 'selecao';
  /** Lido a cada abertura: é o valor total e o teto do PIX de um pedido. */
  saldo: SaldoPixPedido | null = null;
  tipoPagamento: TipoPagamento = 'total';
  valorParcial: number | null = null;
  valorStandalone: number | null = null;
  filialSelecionada: Branch | null = null;
  parceiroCodigo: string | null = null;
  parceiroNome: string | null = null;
  pixData: PixGeradoItem | null = null;
  copiado = false;

  constructor(private pixService: PixService) {}

  get modoPedido(): boolean {
    return !!this.pedido;
  }

  openModal(saldo: SaldoPixPedido | null = null) {
    this.saldo = saldo;
    this.selecionarTipo('total');
    this.etapa = 'selecao';
    this.pixData = null;
    this.copiado = false;
    this.modal.openModal();
  }

  selecionarTipo(tipo: TipoPagamento) {
    this.tipoPagamento = tipo;
    this.valorParcial = tipo === 'parcial' ? this.saldo?.valorDisponivel : null;
  }

  onFilialChange(branch: Branch) {
    this.filialSelecionada = branch;
  }

  onParceiroChange(parceiro: any) {
    this.parceiroCodigo = parceiro?.CardCode ?? null;
    this.parceiroNome = parceiro?.CardName ?? null;
  }

  gerar() {
    const request: PixPedidoRequest = {
      cardCode: this.modoPedido ? this.pedido.CardCode : this.parceiroCodigo,
      valor: this.resolverValor(),
      idFilial: this.modoPedido ? this.pedido.BPL_IDAssignedToInvoice : Number(this.filialSelecionada.Bplid),
      documentTypes: this.pedido?.DocObjectCode
    };

    if (this.modoPedido && this.pedido.DocEntry != null) {
      request.docEntry = this.pedido.DocEntry;
    }

    this.etapa = 'loading';
    this.copiado = false;

    this.pixService.gerarPixPedido(request).subscribe({
      next: (res) => {
        this.pixData = res;
        this.etapa = 'resultado';
        this.pixGerado.emit();
      },
      error: err => {
        // recusa do pedido, com o motivo já no alerta global: fecha, para o próximo clique ler o saldo de novo
        if (this.modoPedido && err?.status >= 400 && err.status < 500 && err.error) this.modal.closeModal();
        else this.etapa = 'erro';
      },
    });
  }

  private resolverValor(): number {
    if (this.modoPedido) {
      return this.tipoPagamento === 'total' ? this.saldo.valorDisponivel : this.valorParcial;
    }
    return this.valorStandalone;
  }

  copiar() {
    if (this.pixData?.U_QrCodePix) {
      navigator.clipboard.writeText(this.pixData.U_QrCodePix);
      this.copiado = true;
    }
  }

  abrirLinkCliente() {
    if (!this.pixData) return;
    const payload = {
      qrCode: this.pixData.U_QrCodePix,
      valor: this.pixData.ValorCobradoPix ?? undefined,
      vencimento: this.pixData.U_pix_due_date ?? this.pixData.DueDate,
    };
    const encoded = btoa(JSON.stringify(payload));
    window.open(`${window.location.origin}/pix-link?d=${encoded}`, '_blank');
  }

  voltar() {
    // no pedido, voltar à seleção usaria o saldo de antes do erro
    if (this.modoPedido) { this.modal.closeModal(); return; }
    this.etapa = 'selecao';
    this.pixData = null;
  }

  get gerarDesabilitado(): boolean {
    if (this.modoPedido) {
      if (!(this.saldo?.valorDisponivel > 0)) return true;
      return this.tipoPagamento === 'parcial' &&
        !(this.valorParcial > 0 && this.valorParcial <= this.saldo.valorDisponivel);
    }
    return !this.parceiroCodigo ||
      this.valorStandalone == null || this.valorStandalone <= 0 ||
      this.filialSelecionada == null;
  }

  readonly composicaoPix = composicaoPix;
}
