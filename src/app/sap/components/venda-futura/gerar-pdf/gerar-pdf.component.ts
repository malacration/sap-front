import { Component, Input, ElementRef, ViewChild, OnChanges, OnDestroy, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { NegociacaoContrato, VendaFuturaService } from '../../../service/venda-futura.service';
import { PdfService } from '../../../service/pdf.service';
import { AlertService } from '../../../../shared/service/alert.service';
import { mensagemErroVendaFutura } from '../mensagem-erro';

@Component({
    selector: 'app-gerar-pdf',
    templateUrl: './gerar-pdf.component.html',
    styleUrls: ['./gerar-pdf.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class GerarPdfComponent implements OnChanges, OnDestroy {

  @Input() vendaFutura: VendaFutura;
  @ViewChild('pdfContent', { static: false }) pdfContent: ElementRef;

  /** Forma e parcelamento vem do pedido de origem (o contrato nao guarda a forma); documento e entrega, do cadastro do cliente. */
  negociacao: NegociacaoContrato = null
  carregandoNegociacao = false
  erroNegociacao = false
  motivoErro = ''
  /** Quem nao tem acesso ao contrato nao ganha nada tentando de novo. */
  semAcesso = false
  /** resposta de um contrato anterior que chegar atrasada nao pode entrar na minuta do atual */
  private consulta = 0

  constructor(private vendaFuturaService: VendaFuturaService, private pdfService: PdfService,
              private alert: AlertService) {
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['vendaFutura']) {
      this.carregaNegociacao()
    }
  }

  /** O cadastro nao veio, mas o pagamento vale: a tela avisa que endereco e CPF/CNPJ saem em branco. */
  get erroCliente(): boolean {
    return !!this.negociacao && !this.negociacao.cliente
  }

  static readonly BRANCO = '______________________'
  static readonly AVISO_SEM_NEGOCIACAO = 'Forma de pagamento, parcelamento, endereço e CPF/CNPJ '
    + 'vão sair em branco na minuta, para preencher à mão. Baixar mesmo assim?'

  private leituraNegociacao: Subscription

  ngOnDestroy(): void {
    this.leituraNegociacao?.unsubscribe()
  }

  carregaNegociacao(): void {
    this.leituraNegociacao?.unsubscribe()
    const consulta = ++this.consulta
    this.negociacao = null
    this.erroNegociacao = false
    this.motivoErro = ''
    this.semAcesso = false
    const docEntry = this.vendaFutura?.DocEntry
    if (docEntry == null) {
      this.carregandoNegociacao = false
      return
    }
    this.carregandoNegociacao = true
    this.leituraNegociacao = this.vendaFuturaService.negociacao(docEntry).subscribe({
      next: negociacao => {
        if (consulta != this.consulta) return
        this.negociacao = negociacao
        this.carregandoNegociacao = false
      },
      error: err => {
        if (consulta != this.consulta) return
        this.erroNegociacao = true
        this.semAcesso = err?.status === 403
        this.motivoErro = mensagemErroVendaFutura(err, this.semAcesso ? 'Você não tem acesso aos dados deste contrato.'
          : 'Não foi possível carregar os dados do contrato.')
        this.carregandoNegociacao = false
      }
    })
  }

  //falha na busca sai como linha em branco, para nao parecer que o pedido nao tem o dado
  get formaPagamentoTexto(): string {
    if (this.carregandoNegociacao) return 'carregando...'
    if (this.erroNegociacao) return GerarPdfComponent.BRANCO
    return this.negociacao?.formaPagamento || 'Não informada'
  }

  get parcelamentoTexto(): string {
    if (this.carregandoNegociacao) return 'carregando...'
    if (this.erroNegociacao) return GerarPdfComponent.BRANCO
    const quantidade = this.negociacao?.quantidadeParcelas
    if (!quantidade) return 'Não informado'
    const parcelas = quantidade == 1 ? '1 parcela' : `${quantidade} parcelas`
    const condicao = this.negociacao?.condicaoPagamento
    return condicao ? `${parcelas} (${condicao})` : parcelas
  }

  gerandoPdf = false

  get nomeArquivo(): string {
    const numero = this.vendaFutura?.DocEntry ?? ''
    const cliente = this.vendaFutura?.U_cardName ?? ''
    return PdfService.nomeArquivo(`Minuta de contrato ${numero} - ${cliente}`) + '.pdf'
  }

  /** Baixa a minuta como PDF (antes abria o HTML numa aba para imprimir). */
  async baixarPdf(): Promise<void> {
    if (this.gerandoPdf)
      return
    if (!this.pdfContent?.nativeElement) {
      this.alert.error('A minuta ainda não foi montada na tela. Abra o preview e tente novamente.')
      return;
    }
    if (this.carregandoNegociacao) {
      this.alert.error('Aguarde carregar os dados do contrato antes de baixar a minuta.')
      return;
    }
    if (this.erroNegociacao) {
      const contratoConfirmado = this.vendaFutura?.DocEntry
      const resposta = await this.alert.confirm(`${this.motivoErro}\n${GerarPdfComponent.AVISO_SEM_NEGOCIACAO}`)
      if (!resposta?.isConfirmed)
        return;
      //enquanto o alerta estava aberto o contrato pode ter trocado: a confirmacao vale so para aquele
      if (this.vendaFutura?.DocEntry != contratoConfirmado || this.carregandoNegociacao || this.gerandoPdf)
        return;
    }
    this.gerandoPdf = true
    try {
      //minuta para assinar: sempre numa pagina so
      await this.pdfService.baixarPdfPaginado(this.pdfContent.nativeElement, this.nomeArquivo, true)
    } catch (e) {
      //sem isso a falha so ia para o console e o botao "nao fazia nada"
      console.error('Falha ao gerar o PDF da minuta', e)
      this.alert.error('Não foi possível gerar o PDF: ' + (e?.message || e))
    } finally {
      this.gerandoPdf = false
    }
  }
}
