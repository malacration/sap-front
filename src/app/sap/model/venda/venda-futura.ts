import { formatCurrency } from '@angular/common';
import moment from 'moment';
import {
  Action,
  ActionReturn,
} from '../../../shared/components/action/action.model';
import { PedidoRetirada } from './pedido-retirada';
import { RouteLink } from '../route-link';
import { ItemRetirada } from './item-retirada';
import {
  DocumentLines,
  FutureDeliverySales,
} from '../markting/future-delivery-sales';
import Big from 'big.js';
import { ReplaceFilial } from '../../../utils/replaceFilial';

export class VendaFutura {
  U_orderDocEntry: number;
  U_cardCode: string;
  AR_CF_LINHACollection: LinhaItem[] = Array();
  U_vendedor: number;
  U_cardName: string;
  U_valorFrete: number;
  //Localidade de entrega negociada. Nula em contrato criado antes dessa funcionalidade: a
  //retirada segue normal, mas a troca exige atribuir antes de recalcular o frete.
  U_Localidade: number;
  //Regiao que valia na assinatura - historico, nunca entra em calculo.
  U_RegiaoCode: string;
  //Condicao de pagamento (GroupNum) do pedido original - define o desconto/juros dos produtos
  //novos na troca. Nula em contrato antigo: preenchida sob demanda ao abrir a troca.
  U_condicaoPagamento: number;
  //so exibicao, preenchido pelo back no GET do contrato
  CondicaoPagamentoNome: string;

  /** "76 - VF 3X"; so o codigo se o nome nao veio. */
  get condicaoPagamentoLabel(): string {
    if (this.U_condicaoPagamento == null)
      return 'Não informada (será preenchida ao abrir a troca)';
    //-1 (a vista) pode nao ter linha no OCTG, entao o nome nao vem da listagem
    const nome = this.CondicaoPagamentoNome || (this.U_condicaoPagamento == -1 ? 'À vista' : null);
    return nome ? this.U_condicaoPagamento + ' - ' + nome : String(this.U_condicaoPagamento);
  }
  DocEntry: number;
  U_dataCriacao: string;
  DocNum: number;
  U_filial;
  U_status;
  U_valorProdutos;

  /** Valor dos produtos negociados no contrato (a coluna "Valor do contrato" da listagem). */
  get U_valorProdutosCurrency() {
    return this.U_valorProdutos == null || this.U_valorProdutos === ''
      ? '-'
      : formatCurrency(Number(this.U_valorProdutos), 'pt', 'R$');
  }

  SalesEmployeeName: string;
  OrderDocNum: string;
  Bplname: string;
  TotalProdutosCalculado: number;

  entregas: Array<FutureDeliverySales> = null;
  entregaLoading = false;
  itensLoading = false;

  routerLinkPn(): RouteLink {
    return new RouteLink(
      this.U_cardName,
      '/clientes/parceiro-negocio/' + this.U_cardCode
    );
  }

  routerLinkContrato(): RouteLink {
    return new RouteLink(
      this.DocEntry?.toString(),
      '/venda/venda-futura',
      { id: this.DocEntry }
    );
  }

  routerLinkPedidoOrigem(): RouteLink {
    return new RouteLink(
      this.OrderDocNum || this.U_orderDocEntry?.toString() || '',
      '/venda/pedidos-venda',
      { id: this.U_orderDocEntry }
    );
  }

  isVerEntregas(): boolean {
    return !this.entregaLoading;
  }

  /**
   * O valor entregue custa duas consultas ao Service Layer por contrato, entao so carrega sob
   * demanda. Depois de carregado o botao some: o valor ja esta na coluna "Valor Entregue".
   */
  getActions(): Action[] {
    const acoes: Action[] = [
      new Action(
        'Abrir',
        new ActionReturn('selected', this),
        'fas fa-external-link-alt'
      ),
    ];
    if (this.entregaLoading)
      acoes.push(new Action(
        'Carregando...',
        new ActionReturn('none', this),
        'fa-solid fa-spinner fa-spin'
      ));
    else if (this.entregas == null)
      acoes.push(new Action(
        'Ver valor entregue',
        new ActionReturn('carregaEntregas', this),
        'fas fa-truck'
      ));
    return acoes;
  }

  get valorEntregue() {
    // .filter(it => it.DocObjectCode == 'oInvoices')
    if (this.entregas)
      return formatCurrency(
        this.entregas.reduce(
          (acc, value) =>
            value.DocObjectCode == 'oInvoices'
              ? acc.plus(new Big(value.DocTotal))
              : acc.minus(new Big(value.DocTotal)),
          new Big(0)
        ),
        'pt',
        'R$'
      );
    else return '-';
  }

  get statusLabel(): string {
    const labels: Record<string, string> = {
      aberto: 'Aberto',
      entregue: 'Entregue',
      cancelado: 'Cancelado',
      concluido: 'Concluído',
    };
    return labels[this.U_status] ?? this.U_status;
  }

  get dataCriacao() {
    return moment.utc(this.U_dataCriacao).format('DD/MM/YYYY');
  }

  get filialFormatada(): string {
    return ReplaceFilial.limparFilial(this.Bplname);
  }

  get totalCurrency() {
    return formatCurrency(
      this.U_valorFrete + this.totalProdutos
        ? this.totalProdutos+this.U_valorFrete
        : this.TotalProdutosCalculado,
      'pt',
      'R$'
    );
  }

  /**
   * @deprecated The method should not be used use totalCurrency em vez disso
   */
  get totalCurrencyContratoVenda() {
    return this.totalCurrency;
  }

  get frete() {
    return formatCurrency(this.U_valorFrete, 'pt', 'R$');
  }

  get TotalProdutosCalculadoCurrency() {
    return this.totalProdutos
      ? this.totalProdutos
      : this.TotalProdutosCalculado;
  }

  get produtosCurrency() {
    return this.totalProdutos;
  }

  get totalProdutos() {
    if (this.AR_CF_LINHACollection)
      return this.AR_CF_LINHACollection?.reduce((acc, it) => acc + it.total, 0);
    else return undefined;
  }

  getPedidoRetirada(itens: Array<ItemRetirada>, dataEntrega: Date, shipToCode: string = null) {
    return new PedidoRetirada(this.DocEntry, itens, dataEntrega, shipToCode);
  }
}

export class LinhaItem {
  U_itemCode: string;
  U_description: string;
  U_precoNegociado: number;
  U_quantity: number;
  U_precoBase: number;
  U_desconto: number;
  U_comissao: number;
  U_MeasureUnit: string;
  LineId: number;
  VisOrder: number;
  entregue: number = 0;
  produtoEntregueLoading: boolean = false;

  get total() {
    return this.U_precoNegociado * this.U_quantity;
  }

  get qtdDisponivel(): number {
    return this.U_quantity - this.entregue;
  }

  get totalCurrency() {
    return formatCurrency(this.total, 'pt', 'R$');
  }

  get precoNegociadoCurrency() {
    return formatCurrency(this.U_precoNegociado, 'pt', 'R$');
  }

  /** Texto para a tabela, que deixa em branco o numero 0. */
  get quantidadeDisponivel(): string {
    return this.qtdDisponivel.toString();
  }

  get quantidadeEntregue() {
    return this.produtoEntregueLoading
      ? 'Carregando...'
      : this.entregue.toString();
  }
}
