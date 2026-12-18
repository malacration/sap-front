import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, timer } from 'rxjs';
import { filter, switchMap, take, timeout } from 'rxjs/operators';
import { ConfigService } from '../../core/services/config.service';
import { OperacaoContrato } from './adiantamento-contrato.service';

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
  apropriacao: { valorLiberado: number };
  bloqueios: BloqueioDevolucao[]; avisos: string[]; assinatura: string;
}

/** Devolução de nota de entrega de venda futura pelo portal (DevolucaoEntregaVendaFuturaController). */
@Injectable({ providedIn: 'root' })
export class DevolucaoEntregaService {
  url: string;

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura';
  }

  previa(contrato: number, nota: number): Observable<PreviaDevolucaoEntrega> {
    return this.http.get<PreviaDevolucaoEntrega>(`${this.url}/${contrato}/entregas/${nota}/devolucao/previa`);
  }

  itens(contrato: number, nota: number): Observable<ItensDevolucao> {
    return this.http.get<ItensDevolucao>(`${this.url}/${contrato}/entregas/${nota}/devolucao/itens`);
  }

  previaSelecao(contrato: number, nota: number, pedido: PedidoDevolucaoV2): Observable<PreviaDevolucaoV2> {
    return this.http.post<PreviaDevolucaoV2>(`${this.url}/${contrato}/entregas/${nota}/devolucao/previa`, pedido);
  }

  devolverV2(contrato: number, nota: number, pedido: PedidoDevolucaoV2): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/entregas/${nota}/devolucoes`, pedido);
  }

  devolver(contrato: number, nota: number, pedido: PedidoDevolucaoEntrega): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/entregas/${nota}/devolucoes`, pedido);
  }

  operacao(contrato: number, id: string): Observable<OperacaoContrato> {
    return this.http.get<OperacaoContrato>(`${this.url}/${contrato}/entregas/operacoes/${encodeURIComponent(id)}`);
  }

  /** Consulta a operação até ela terminar (CONCLUIDO ou ERRO); desiste depois de `limiteMs`. */
  aguardar(contrato: number, inicial: OperacaoContrato, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
    return timer(0, intervaloMs).pipe(
      switchMap(() => this.operacao(contrato, inicial.id)),
      filter(op => op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO'),
      take(1),
      timeout(limiteMs),
    );
  }
}
