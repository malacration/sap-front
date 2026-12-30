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
import { ReplaceFilial } from '../../../utils/replaceFilial';

/** GET /contrato-venda-futura/{id}/saldo: uma entrada por codigo de item, com as linhas dele somadas. */
export interface SaldoItemContrato {
  item: string;
  contratado: number;
  /** Liquido de devolucao. */
  entregue: number;
  /** Em cotacao ou pedido de retirada aberto; nao inclui retirada que ainda espera autorizacao. */
  reservado: number;
  /** Em retirada que ainda espera autorizacao. Nulo = o servidor nao conseguiu ler, para todos os itens de uma vez; nunca zero. */
  aguardandoAutorizacao?: number | null;
  /** contratado - entregue; negativo quando foi entregue a mais. */
  aEntregar: number;
}

/** Fonte unica dos status: filtro, lista e contrato aberto. A cor de cada um e a classe status-contrato--<status>, em styles.scss. */
export const STATUS_CONTRATO = [
  { valor: 'aberto', rotulo: 'Aberto' }, { valor: 'entregue', rotulo: 'Entregue' }, { valor: 'concluido', rotulo: 'Concluído' },
  { valor: 'cancelado', rotulo: 'Cancelado' },
] as const;

export interface SituacaoContrato {
  status: string;
  statusClasse: string;
  avisos: Array<{ texto: string; icone: string; urgente?: true }>;
  /** Vazio = sem problema. */
  tituloProblemas: string;
  problemas: string[];
  outros: string[];
  naoConferido: boolean;
}

/** HTML da celula da tabela: o leitor de tela diz o motivo no lugar do traco. */
const NADA_A_ENTREGAR = '<span aria-hidden="true">—</span><span class="sr-only">Nada a entregar: contrato cancelado</span>';

const emReais = (valor: number | string | null | undefined): string =>
  valor == null || valor === '' ? '-' : formatCurrency(Number(valor), 'pt', 'R$');

/** Tira o ruido da subtracao em ponto flutuante; a quantidade do SAP tem 6 casas. */
const quantidadePositiva = (valor: number): number => Math.max(0, Number(valor.toFixed(6)));
/** Texto porque a tabela deixa em branco o numero 0; traco = saldo desconhecido. */
const textoEntregue = (saldo: SaldoItemContrato | null): string => saldo ? saldo.entregue.toString() : '—';
const textoDisponivel = (saldo: SaldoItemContrato | null): string => saldo ? quantidadePositiva(saldo.aEntregar).toString() : '—';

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
    return emReais(this.U_valorProdutos);
  }

  SalesEmployeeName: string;
  OrderDocNum: string;
  Bplname: string;
  TotalProdutosCalculado: number;

  /** So na linha da lista. */
  Entregue?: number;
  /** Nulo no contrato cancelado. */
  AEntregar?: number | null;
  Desbalanceado?: boolean;
  TituloVencido?: boolean;
  Problemas?: string[] | null;

  entregas: Array<FutureDeliverySales> = null;
  itensLoading = false;

  /** Nulo enquanto nao foi lido ou se a leitura falhou: nunca tratar como saldo zero. */
  saldo: SaldoItemContrato[] | null = null;
  /** Aba Produtos: as linhas e, depois das de um item repetido, o total dele. */
  produtos: Array<LinhaItem | TotalItemContrato> = [];

  /** As linhas e o saldo chegam em qualquer ordem. */
  definirItens(itens: LinhaItem[]): void { this.AR_CF_LINHACollection = itens; this.ligarSaldo(); }
  definirSaldo(saldo: SaldoItemContrato[] | null): void { this.saldo = saldo; this.ligarSaldo(); }

  /** As retiradas que esperam autorizacao nao foram lidas: o saldo pode ser menor, e quem mostra o saldo da retirada avisa. */
  get autorizacoesDesconhecidas(): boolean { return (this.saldo ?? []).some(it => it.aguardandoAutorizacao == null); }

  /** Cotacao, pedido ou retirada esperando autorizacao em qualquer item. false nao garante que nao haja: quem decide e a previa da troca. */
  get temRetiradaPendente(): boolean { return (this.saldo ?? []).some(it => it.reservado > 0 || it.aguardandoAutorizacao > 0); }

  /** Nome de um item escolhido na retirada ou na troca, pela linha do contrato de onde saiu. */
  descricaoDoItem(item: ItemRetirada): string {
    return this.AR_CF_LINHACollection?.find(it => it.LineId === item.LineId)?.descricaoNaLista ?? item.descricao;
  }

  private ligarSaldo(): void {
    // Pela linha do contrato, e nao pela ordem da resposta: o "linha N" precisa ser o mesmo do historico da troca, no servidor.
    this.AR_CF_LINHACollection = this.AR_CF_LINHACollection && [...this.AR_CF_LINHACollection].sort((a, b) => (a.LineId ?? -1) - (b.LineId ?? -1));
    const porItem = new Map<string, LinhaItem[]>();
    (this.AR_CF_LINHACollection ?? []).forEach(it => porItem.set(it.U_itemCode, [...(porItem.get(it.U_itemCode) ?? []), it]));
    this.produtos = [...porItem].flatMap(([item, linhas]) => {
      linhas.forEach((linha, i) => {
        linha.posicaoNoItem = i + 1;
        linha.saldo = this.saldo?.find(it => it.item === item) ?? null;
        linha.itemRepetido = linhas.length > 1;
      });
      return linhas.length > 1 ? [...linhas, new TotalItemContrato(linhas)] : linhas;
    });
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

  getActions(): Action[] {
    return [new Action('Abrir', new ActionReturn('selected', this), 'fas fa-external-link-alt')];
  }

  /** Notas de entrega menos devolucoes, com o frete delas. */
  get entregueCurrency(): string { return emReais(this.Entregue); }
  /** O que falta entregar pelo preco negociado, sem frete. */
  get aEntregarCurrency(): string { return this.U_status === 'cancelado' ? NADA_A_ENTREGAR : emReais(this.AEntregar); }

  /** Coluna "Situação": o status, os avisos e, por extenso, cada problema. */
  get situacao(): SituacaoContrato {
    const problemas = this.Problemas ?? [];
    // com tres ou mais, um a vista basta: a linha nao pode crescer com a quantidade
    const aVista = problemas.length > 2 ? 1 : 2;
    return {
      status: this.statusLabel,
      statusClasse: this.statusClasse,
      avisos: [
        ...(this.TituloVencido ? [{ texto: 'Título vencido', icone: 'fa-calendar-times', urgente: true as const }] : []),
        ...(this.Desbalanceado ? [{ texto: 'Desbalanceado', icone: 'fa-balance-scale' }] : []),
      ],
      tituloProblemas: !problemas.length ? '' : problemas.length === 1 ? '1 problema' : `${problemas.length} problemas`,
      problemas: problemas.slice(0, aVista),
      outros: problemas.slice(aVista),
      // nulo = o servidor nao conseguiu conferir; undefined = contrato que nao veio da lista
      naoConferido: this.Problemas === null,
    };
  }

  get statusLabel(): string {
    return STATUS_CONTRATO.find(it => it.valor === this.U_status)?.rotulo ?? this.U_status;
  }

  get statusClasse(): string {
    return `status-contrato status-contrato--${this.U_status}`;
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

/** Linha de total da aba Produtos. O saldo e do item: com ele em varias linhas, nao da para dizer quanto e de cada uma. */
export class TotalItemContrato {
  readonly U_itemCode: string;
  readonly U_description: string;
  readonly U_quantity: number;
  readonly quantidadeEntregue: string;
  readonly quantidadeDisponivel: string;

  constructor(linhas: LinhaItem[]) {
    this.U_itemCode = linhas[0].U_itemCode;
    this.U_description = `<strong>Total do item</strong> (${linhas.length} linhas)`;
    this.U_quantity = quantidadePositiva(linhas.reduce((s, it) => s + Number(it.U_quantity), 0));
    this.quantidadeEntregue = textoEntregue(linhas[0].saldo);
    this.quantidadeDisponivel = textoDisponivel(linhas[0].saldo);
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
  /** Saldo do ITEM no contrato, igual em todas as linhas dele. Nulo = nao se sabe. */
  saldo: SaldoItemContrato | null = null;
  itemRepetido = false;
  /** 1, 2...: ordem do LineId entre as linhas do mesmo item, a mesma da aba Produtos e do historico da troca. */
  posicaoNoItem = 1;

  get total() {
    return this.U_precoNegociado * this.U_quantity;
  }

  /** O maximo que a linha aceita: o que falta entregar do item, ate a quantidade contratada nela. */
  get qtdDisponivel(): number { return Math.min(this.U_quantity, this.saldoAEntregarItem); }

  /** O que a troca pode tirar do item. */
  get saldoAEntregarItem(): number { return this.saldo ? quantidadePositiva(this.saldo.aEntregar) : 0; }

  /** O que sobra de um saldo do item depois do que ja foi escolhido nele, por qualquer linha. */
  sobra(saldoDoItem: number, escolhidos: ItemRetirada[]): number {
    return quantidadePositiva(saldoDoItem - escolhidos.filter(it => it.itemCode === this.U_itemCode).reduce((s, it) => s + Number(it.quantidade), 0));
  }

  /** Quanto esta linha ainda aceita: o que sobra do item, ate o contratado nela. */
  maximo(saldoDoItem: number, escolhidos: ItemRetirada[]): number {
    return Math.min(this.U_quantity, this.sobra(saldoDoItem, escolhidos));
  }

  /** Recusa de quantidade acima do maximo quando quem limita e a linha, e o item ainda tem saldo nas outras. Nulo = quem limita e o item. */
  erroLimiteDaLinha(saldoDoItem: number, escolhidos: ItemRetirada[]): string | null {
    return this.itemRepetido && this.U_quantity < this.sobra(saldoDoItem, escolhidos)
      ? `A quantidade supera o máximo desta linha (${this.U_quantity}).` : null;
  }

  foiEscolhida(escolhidos: ItemRetirada[]): boolean {
    return escolhidos.some(it => it.itemCode === this.U_itemCode && it.LineId === this.LineId);
  }

  /**
   * O que ainda pode ser retirado do item: desconta tambem o que ja esta em outra retirada, aberta ou esperando autorizacao.
   * Sem saber destas (nulo) e so um teto: ver VendaFutura.autorizacoesDesconhecidas; o servidor confere de novo ao gravar.
   */
  get saldoRetiradaItem(): number {
    return this.saldo ? quantidadePositiva(this.saldo.aEntregar - this.saldo.reservado - (this.saldo.aguardandoAutorizacao ?? 0)) : 0;
  }

  /** Falta entregar, mas outras retiradas ja tomaram tudo: diz quais. Nulo = ainda ha o que retirar, ou nada falta entregar. */
  get motivoSemRetirada(): string | null {
    if (!this.qtdDisponivel || this.saldoRetiradaItem > 0) return null;
    if (!(this.saldo.aguardandoAutorizacao > 0)) return 'reservado em retiradas/pedidos abertos';
    return this.saldo.reservado > 0 ? 'reservado em retiradas/pedidos abertos e em retiradas aguardando autorização'
      : 'reservado em retiradas aguardando autorização';
  }

  get totalCurrency() {
    return formatCurrency(this.total, 'pt', 'R$');
  }

  get precoNegociadoCurrency() {
    return formatCurrency(this.U_precoNegociado, 'pt', 'R$');
  }

  /** Vazio no item repetido: o saldo aparece uma vez so, em TotalItemContrato. */
  get quantidadeDisponivel(): string {
    return this.itemRepetido ? '' : textoDisponivel(this.saldo);
  }

  get quantidadeEntregue() {
    return this.itemRepetido ? '' : textoEntregue(this.saldo);
  }

  /** Com o item em varias linhas a descricao e a mesma: a posicao e o preco dizem qual e. */
  get descricaoNaLista(): string {
    return this.itemRepetido ? `${this.U_description} (linha ${this.posicaoNoItem}, ${this.precoNegociadoCurrency})` : this.U_description;
  }

  /** Nos seletores de retirada e troca. No item repetido o numero e o maximo da linha, nao o saldo do item. */
  rotuloComMaximo(maximo: number): string {
    return `${this.descricaoNaLista} - ${this.itemRepetido ? 'Máximo nesta linha' : 'Qtd'}: ${maximo}`;
  }
}
