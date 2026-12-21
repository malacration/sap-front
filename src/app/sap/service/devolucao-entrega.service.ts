import { Injectable } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable, timer } from 'rxjs';
import { exhaustMap, filter, take, timeout } from 'rxjs/operators';
import { ConfigService } from '../../core/services/config.service';
import { OperacaoContrato } from './adiantamento-contrato.service';
import { SILENT_ERRORS } from '../../interceptors/error.interceptor';

export interface LinhaDevolucaoEntrega {
  linha: number;
  item: string;
  descricao: string | null;
  unidade: string | null;
  entregue: number;
  devolvido: number;
  disponivel: number;
  precoUnitario: number;
  lotes: number;
}

export interface PreviaDevolucaoEntrega {
  contrato: number;
  nota: number;
  notaNum: string | null;
  cliente: string;
  clienteNome: string | null;
  filial: string;
  totalNota: number;
  linhas: LinhaDevolucaoEntrega[];
  bloqueios: string[];
}

export interface PedidoDevolucaoEntrega {
  chave: string;
  linhas: Array<{ linha: number; quantidade: number }>;
}

export interface BloqueioDevolucao { codigo: string; mensagem: string; }
export interface LoteDevolucao { lote: string; entregue: number; devolvido: number; disponivel: number; }
export interface LinhaDevolucaoV2 extends Omit<LinhaDevolucaoEntrega, 'lotes'> {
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

/** Devolução de nota de entrega de venda futura pelo portal (DevolucaoEntregaVendaFuturaController). */
@Injectable({ providedIn: 'root' })
export class DevolucaoEntregaService {
  url: string;
  /** O modal mostra o proprio erro, amigavel; sem isso o alerta global empilhava o texto tecnico do endpoint. */
  private silencioso = () => ({ context: new HttpContext().set(SILENT_ERRORS, true) });

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura';
  }

  previa(contrato: number, nota: number): Observable<PreviaDevolucaoEntrega> {
    return this.http.get<PreviaDevolucaoEntrega>(`${this.url}/${contrato}/entregas/${nota}/devolucao/previa`);
  }

  itens(contrato: number, nota: number): Observable<ItensDevolucao> {
    return this.http.get<ItensDevolucao>(`${this.url}/${contrato}/entregas/${nota}/devolucao/itens`, this.silencioso());
  }

  previaSelecao(contrato: number, nota: number, pedido: PedidoDevolucaoV2): Observable<PreviaDevolucaoV2> {
    return this.http.post<PreviaDevolucaoV2>(`${this.url}/${contrato}/entregas/${nota}/devolucao/previa`, pedido, this.silencioso());
  }

  devolverV2(contrato: number, nota: number, pedido: PedidoDevolucaoV2): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/entregas/${nota}/devolucoes`, pedido, this.silencioso());
  }

  devolver(contrato: number, nota: number, pedido: PedidoDevolucaoEntrega): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/entregas/${nota}/devolucoes`, pedido);
  }

  operacao(contrato: number, id: string): Observable<OperacaoContrato> {
    return this.http.get<OperacaoContrato>(`${this.url}/${contrato}/entregas/operacoes/${encodeURIComponent(id)}`, this.silencioso());
  }

  /** Consulta a operação até ela terminar (CONCLUIDO ou ERRO); desiste depois de `limiteMs`. */
  aguardar(contrato: number, inicial: OperacaoContrato, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
    return timer(0, intervaloMs).pipe(
      // exhaustMap: uma consulta lenta termina antes da proxima (switchMap a cancelava a cada intervalo)
      exhaustMap(() => this.operacao(contrato, inicial.id)),
      filter(op => op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO'),
      take(1),
      timeout(limiteMs),
    );
  }
}
