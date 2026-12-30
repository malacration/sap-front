import { Injectable } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { aguardarOperacao, aguardarPrevia, copiaDoPedido } from './aguardar-operacao';
import { OperacaoContrato } from './adiantamento-contrato.service';
import { SCREEN_SHOWS_ERRORS } from '../../interceptors/error.interceptor';

export interface BloqueioDevolucao { codigo: string; mensagem: string; }
export interface LoteDevolucao { lote: string; entregue: number; devolvido: number; disponivel: number; }
export interface LinhaDevolucaoV2 {
  linha: number;
  item: string;
  descricao: string | null;
  unidade: string | null;
  entregue: number;
  devolvido: number;
  disponivel: number;
  precoUnitario: number;
  gerenciadoPorLote: boolean;
  lotes: LoteDevolucao[];
}
export interface ItensDevolucao {
  contrato: number; nota: number; notaNum: string | null; versao: string;
  linhas: LinhaDevolucaoV2[]; bloqueios: BloqueioDevolucao[];
}
export interface PedidoDevolucaoV2 {
  chave: string;
  linhas: Array<{ linha: number; item: string; quantidade: number; lotes: Array<{ lote: string; quantidade: number }> }>;
  previaEsperada?: { assinatura: string; valorDevolucao: number; valorLiberado: number };
}
export interface PreviaDevolucaoV2 {
  contrato: number; nota: number; notaNum: string | null; cliente: string; clienteNome: string | null; filial: string;
  selecao: { valorMercadoria: number; valorFrete: number; valorDevolucao: number; estimado: boolean } | null;
  apropriacao: PreviaApropriacaoDevolucao;
  bloqueios: BloqueioDevolucao[]; avisos: string[]; assinatura: string;
}

/** O que a devolução desfaz na apropriação do adiantamento (Frente A). Valores de reapropriação são estimativas. */
export interface PreviaApropriacaoDevolucao {
  situacao: 'NAO_APROPRIADA' | 'APROPRIADA' | string;
  documento: { docEntry: number; docNum: string | null; data: string | null; valor: number } | null;
  adiantamentos: Array<{ docEntry: number; docNum: string | null; valorSacado: number }>;
  extras: Array<{ tipo: 'SOBRA' | 'SPREAD' | string; transId: number; valor: number }>;
  valorLiberado: number;
  valorReapropriado: number;
  valorDisponivelOutrasNotas: number;
  dataLancamentoCancelamento: string;
}

/** Devolução que o portal gravou no SAP e não terminou, de qualquer usuário ou navegador. */
export interface DevolucaoAConcluir { docEntry: number; docNum: string | null; }

/** Devolução de nota de entrega de venda futura pelo portal (DevolucaoEntregaVendaFuturaController). */
@Injectable({ providedIn: 'root' })
export class DevolucaoEntregaService {
  url: string;
  /** O modal mostra o proprio erro, amigavel; sem isso o alerta global empilhava o texto tecnico do endpoint. */
  private erroNaTela = (contexto = new HttpContext()) => ({ context: contexto.set(SCREEN_SHOWS_ERRORS, true) });

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura';
  }

  itens(contrato: number, nota: number): Observable<ItensDevolucao> {
    return aguardarPrevia(this.http.get<ItensDevolucao>(`${this.url}/${contrato}/entregas/${nota}/devolucao/itens`, this.erroNaTela()));
  }

  previaSelecao(contrato: number, nota: number, pedido: PedidoDevolucaoV2): Observable<PreviaDevolucaoV2> {
    return aguardarPrevia(this.http.post<PreviaDevolucaoV2>(`${this.url}/${contrato}/entregas/${nota}/devolucao/previa`, copiaDoPedido(pedido), this.erroNaTela()));
  }

  devolverV2(contrato: number, nota: number, pedido: PedidoDevolucaoV2, contexto?: HttpContext): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/entregas/${nota}/devolucoes`, pedido, this.erroNaTela(contexto));
  }

  /** Nulo (204) = nenhuma por concluir. Vem também enquanto a primeira execução ainda trabalha. */
  pendente(contrato: number, nota: number): Observable<DevolucaoAConcluir | null> {
    return aguardarPrevia(this.http.get<DevolucaoAConcluir | null>(`${this.url}/${contrato}/entregas/${nota}/devolucao/pendente`, this.erroNaTela()));
  }

  /** Termina a que já foi gravada; nunca emite outra. */
  concluir(contrato: number, nota: number, contexto?: HttpContext): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/entregas/${nota}/devolucao/concluir`, null, this.erroNaTela(contexto));
  }

  operacao(contrato: number, id: string): Observable<OperacaoContrato> {
    return this.http.get<OperacaoContrato>(`${this.url}/${contrato}/entregas/operacoes/${encodeURIComponent(id)}`, this.erroNaTela());
  }

  /** Consulta a operação até ela terminar (CONCLUIDO ou ERRO); desiste depois de `limiteMs`. */
  aguardar(contrato: number, inicial: OperacaoContrato, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
    return aguardarOperacao(() => this.operacao(contrato, inicial.id), intervaloMs, limiteMs);
  }
}
