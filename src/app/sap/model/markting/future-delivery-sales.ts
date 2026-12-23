import moment from 'moment';
import { Action, ActionReturn } from "../../../shared/components/action/action.model";
import { formatCurrency } from "@angular/common";
import { DocumentTypes } from "../labels/document-types";
import { StatusTypes } from "../labels/status-types";
import { RouteLink } from "../route-link";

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

  get formattedQuantityInvoice() {
    return this.isVenda() ? this.Quantity : this.Quantity * -1;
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
   * depois) fica sem origem: so o badge.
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
  }

  /**
   * Quanto cada linha soma no entregue do contrato (devolucao negativa). Mesma regra do Contrato.entregueLiquido: por item, a
   * devolucao so conta ate a quantidade das notas que voltaram, porque ha devolucao antiga lancada em dobro (contrato 159).
   * Voltou a nota marcada (U_vf_estornada) e a que e base de uma devolucao. A devolucao sem base conciliada com a nota
   * (contrato 100) o servidor conhece e nao informa aqui: sem nenhuma nota do item que se saiba devolvida, nao ha limite.
   */
  static quantidadesEntregues(linhas: DocumentLines[]): Map<DocumentLines, number> {
    const temBase = (l: DocumentLines) => l.BaseType == 13 && l.BaseEntry != null;
    const devolucoes = linhas.filter(l => l.isDevolucao());
    const bases = new Set(devolucoes.filter(temBase).map(l => Number(l.BaseEntry)));
    const voltou = new Map<string, number>();
    linhas.filter(l => l.isVenda() && (Number(l.U_vf_estornada) === 1 || bases.has(Number(l.DocEntry))))
      .forEach(l => voltou.set(String(l.ItemCode), (voltou.get(String(l.ItemCode)) ?? 0) + l.quantidadeComSinal));

    const quantidades = new Map<DocumentLines, number>(linhas.filter(l => l.isVenda()).map(l => [l, l.quantidadeComSinal]));
    // a que tem base vem antes: traz o preco da nota, que diz a linha do contrato quando o item se repete
    [...devolucoes.filter(temBase), ...devolucoes.filter(l => !temBase(l))].forEach(l => {
      const item = String(l.ItemCode);
      const limite = voltou.get(item) ?? Infinity;
      const conta = Math.min(-l.quantidadeComSinal, limite);
      voltou.set(item, limite - conta);
      quantidades.set(l, -conta);
    });
    return quantidades;
  }

  /** Definido pelo DevolucaoEntregaComponent conforme o papel do usuario (o backend confere de novo). */
  acoesBloqueadas = false;
  static podeEmitirDevolucao = false

  getActions(): Action[] {
    const acoes: Action[] = []
    if (this.acoesBloqueadas) return acoes;
    // segunda devolucao parcial tambem passa por aqui: a nota ja estornada continua elegivel
    if(this.isVenda() && DocumentLines.podeEmitirDevolucao)
      acoes.push(new Action("Emitir devolução", new ActionReturn("emitirDevolucao", this), "fas fa-undo", "warning"))
    return acoes
  }
}
