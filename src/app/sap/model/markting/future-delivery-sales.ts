import moment from 'moment';
import { Action, ActionReturn } from "../../../shared/components/action/action.model";
import { formatCurrency } from "@angular/common";
import { DocumentTypes } from "../labels/document-types";
import { StatusTypes } from "../labels/status-types";
import { RouteLink } from "../route-link";

/** Quanto de cada item da nota de entrega ja voltou, somadas as linhas do mesmo item. */
export interface DevolvidoDaNota {
  itens: { item: string; faturado: number; devolvido: number; disponivel: number }[];
  /** Nao sobrou nada para devolver em nenhum item. */
  completo: boolean;
}

export class FutureDeliverySales {

  getActions(): Action[] {
    return [];
  }

  DocEntry: number;
  DocNum: number;
  SequenceSerial: number;
  DocDate: string;
  DocTotal: number;
  DocumentLines: DocumentLines[];
  DocObjectCode : string
  U_vf_estornada: number = 0;
  devolvido?: DevolvidoDaNota | null;

  get formattedDocDate() {
    return moment.utc(this.DocDate).format('DD/MM/YYYY');
  }

  get totalCurrency() {
    return formatCurrency(this.DocTotal, 'pt', 'R$');
  }
}

//tela interna que abre cada tipo de documento das abas de Pedidos e Entregas (mesmas rotas
//do TIPO_ROTA do mapa de relacoes). Tipo fora do mapa fica sem link, so o DocNum cru.
const ROTA_POR_TIPO_DOCUMENTO: { [docObjectCode: string]: string } = {
  oQuotations: '/venda/cotacao',
  oOrders: '/venda/pedidos-venda',
  oInvoices: '/financeiro/notas-fiscais',
  oCreditNotes: '/financeiro/devolucoes',
};

const escapeHtml = (valor: unknown): string =>
  String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const formatarQuantidade = (valor: number): string =>
  valor.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

export type AcaoDevolucao = 'Emitir' | 'Retomar' | 'Conferir';

export class DocumentLines {
  DocEntry: number;
  SequenceSerial: number;
  LineNum: number;
  BaseType: number;
  BaseEntry: number;
  BaseLine: number;
  /** Devolucao: numero da nota de saida de origem (preenchido por anotarDevolucoes). */
  notaOrigemDevolucao: number | string = null;
  /** Nota de saida: quanto desta linha ja voltou em devolucoes (preenchido por anotarDevolucoes). */
  quantidadeDevolvida = 0;
  DocNum: number;
  ItemCode: number;
  DocObjectCode: string
  ItemDescription: string;
  U_preco_negociado: number;
  Quantity: number;
  LineTotal: number;
  LineTotalDesonerado: number;
  DocDate: string;
  DocumentStatus : string
  U_vf_estornada: number = 0;
  /** Da nota inteira. Nulo = nao se aplica ou o servidor nao conseguiu ler; nunca quer dizer que nada voltou. */
  devolvido?: DevolvidoDaNota | null;
  /** Ha uma devolucao desta nota a retomar neste navegador (preenchido pela tela do contrato). */
  devolucaoPendente = false;

  get labelDocumentType(){
    return DocumentTypes[this.DocObjectCode as keyof typeof DocumentTypes];
  }

  get documentRouterLink(): RouteLink | number {
    const rota = ROTA_POR_TIPO_DOCUMENTO[this.DocObjectCode];
    if (!rota)
      return this.DocNum;

    return new RouteLink(
      this.DocNum?.toString(),
      rota,
      { id: this.DocEntry }
    );
  }

  get documentStatus(){
    return StatusTypes[this.DocumentStatus as keyof typeof StatusTypes];
  }

  get quantityCurrency() {
    return formatCurrency(this.Quantity, 'pt', '');
  }

  get precoNegociadoCurrency() {
    return formatCurrency(this.U_preco_negociado, 'pt', 'R$');
  }

  // O desonerado so vem calculado do backend nos endpoints de venda futura; sem ele o liquido
  // da linha e o proprio LineTotal. O fallback e obrigatorio porque formatCurrency de
  // undefined/null renderiza "R$ ∞" (o simbolo de infinito do locale).
  get totalLinhaCurrency() {
    const total = this.LineTotalDesonerado ?? this.LineTotal;
    return total == null ? '-' : formatCurrency(total, 'pt', 'R$');
  }

  get formattedDocDate() {
    return moment.utc(this.DocDate).format('DD/MM/YYYY');
  }

  isVenda() : boolean{
    return  this.DocObjectCode == "oInvoices"
  }

  /** Toda a quantidade da nota ja voltou. Sem a leitura do servidor e false: quem emite a devolucao confere de novo. */
  get notaDevolvida(): boolean {
    return this.isVenda() && this.devolvido?.completo === true;
  }

  isDevolucao(): boolean {
    return this.DocObjectCode == 'oCreditNotes';
  }

  /** Quantidade com sinal (devolucao negativa) e em numero: o Service Layer manda "10.0". */
  get quantidadeComSinal(): number {
    const quantidade = Number(String(this.Quantity ?? 0).replace(',', '.')) || 0;
    return this.isDevolucao() ? -quantidade : quantidade;
  }

  /** Coluna "Entregue" das abas Pedidos/Entregas: "10" em vez de "10.0", e o saldo da nota ja devolvida. */
  get quantidadeHtml(): string {
    const quantidade = this.quantidadeComSinal;
    let html = escapeHtml(formatarQuantidade(quantidade));
    if (this.isVenda() && this.quantidadeDevolvida > 0) {
      const saldo = quantidade - this.quantidadeDevolvida;
      html += `<small class="d-block text-muted text-nowrap">Devolvido: ${escapeHtml(formatarQuantidade(this.quantidadeDevolvida))}` +
        ` / Saldo: ${escapeHtml(formatarQuantidade(saldo))}</small>`;
    }
    return html;
  }

  /** Tipo de nota com destaque para a devolucao e a nota de saida de origem. */
  get tipoDocumentoHtml(): string {
    const label = escapeHtml(this.labelDocumentType ?? this.DocObjectCode ?? '');
    if (this.notaDevolvida)
      return `${label}<small class="d-block text-muted text-nowrap">Nota já devolvida</small>`;
    if (!this.isDevolucao())
      return label;
    const origem = this.notaOrigemDevolucao != null
      ? `<small class="d-block text-muted text-nowrap">Devolução da NF ${escapeHtml(this.notaOrigemDevolucao)}</small>`
      : '';
    return `<span class="badge badge-warning">Devolução</span>${origem}`;
  }

  get precoCurrency(): string {
    return this.U_preco_negociado == null || (this.isDevolucao() && Number(this.U_preco_negociado) === 0) ? '-' : formatCurrency(this.U_preco_negociado, 'pt', 'R$');
  }

  /**
   * Liga cada linha de devolucao a nota de saida de origem (BaseType 13 = nota fiscal de saida) e
   * soma, em cada linha de nota de saida, o que ja voltou. Devolucao sem base (avulsa, vinculada
   * depois) fica sem origem: so o badge. O devolvido que o servidor manda por item inclui as avulsas e vale mais que
   * essa soma; com o item em varias linhas e so parte devolvida, nao da para saber de qual linha, e fica a soma.
   */
  static anotarDevolucoes(linhas: DocumentLines[]): void {
    linhas.filter(l => l.isVenda()).forEach(l => l.quantidadeDevolvida = 0);
    linhas.filter(l => l.isDevolucao()).forEach(devolucao => {
      if (devolucao.BaseType != 13 || devolucao.BaseEntry == null)
        return;
      const linhasDaNota = linhas.filter(l => l.isVenda() && l.DocEntry == devolucao.BaseEntry);
      const nota = linhasDaNota[0];
      if (!nota)
        return;
      devolucao.notaOrigemDevolucao = nota.SequenceSerial ?? nota.DocNum;
      const linha = linhasDaNota.find(l => l.LineNum == devolucao.BaseLine) ?? (linhasDaNota.length == 1 ? nota : null);
      if (linha)
        linha.quantidadeDevolvida += Math.abs(devolucao.quantidadeComSinal);
    });
    linhas.filter(l => l.isVenda() && l.devolvido).forEach(linha => {
      const doItem = linhas.filter(l => l.isVenda() && l.DocEntry == linha.DocEntry && l.ItemCode == linha.ItemCode);
      const item = linha.devolvido.itens.find(it => it.item === String(linha.ItemCode));
      if (linha.notaDevolvida) linha.quantidadeDevolvida = linha.quantidadeComSinal;
      else if (item && doItem.length === 1) linha.quantidadeDevolvida = Number(item.devolvido);
    });
  }

  /** Definido pelo DevolucaoEntregaComponent conforme o papel do usuario (o backend confere de novo). */
  acoesBloqueadas = false;
  static podeEmitirDevolucao = false

  /** O verbo do botao, que o titulo do dialogo repete. */
  get acaoDevolucao(): AcaoDevolucao {
    return !this.notaDevolvida ? 'Emitir' : this.devolucaoPendente ? 'Retomar' : 'Conferir';
  }

  getActions(): Action[] {
    const acoes: Action[] = []
    if (this.acoesBloqueadas) return acoes;
    // segunda devolucao parcial tambem passa por aqui: a nota ja estornada continua elegivel
    // nota toda devolvida so abre para terminar uma devolucao gravada pela metade; se ha uma, so a tela dela pergunta ao SAP
    if(this.isVenda() && DocumentLines.podeEmitirDevolucao)
      acoes.push(new Action(`${this.acaoDevolucao} devolução`, new ActionReturn("emitirDevolucao", this), "fas fa-undo", "warning"))
    return acoes
  }
}
