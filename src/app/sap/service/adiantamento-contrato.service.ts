import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, timer } from 'rxjs';
import { exhaustMap, filter, take, timeout } from 'rxjs/operators';
import { ConfigService } from '../../core/services/config.service';

export type SituacaoOperacao = 'PENDENTE' | 'EXECUTANDO' | 'CONCLUIDO' | 'ERRO';

export interface DocumentoGerado {
  tipo: string;
  docEntry: number;
  docNum: number | null;
}

/** Operação assíncrona do contrato (vínculo, devolução de adiantamento, devolução de entrega). */
export interface OperacaoContrato {
  id: string;
  tipo: string;
  contrato: number;
  situacao: SituacaoOperacao;
  usuario: string;
  mensagem: string | null;
  documentos: DocumentoGerado[];
  /** Avisos de uma operação concluída (ex.: saldo que ficou para baixa manual). */
  avisos?: string[];
  /** Código estável de uma operação com erro (ex.: PREVIA_DIVERGENTE). */
  codigo?: string | null;
}

export interface AdiantamentoDoContrato {
  docEntry: number;
  docNum: number;
  vencimento: string;
  valor: number;
  classe: string;
  valorConsiderado: number;
  substituivel: boolean;
  motivos: string[];
  boletos: Array<{ nossoNumero: string | null; status: string | null }>;
}

export interface CandidatoVinculo {
  docEntry: number;
  docNum: number;
  data: string;
  valor: number;
  contratoAtual: number | null;
  elegivel: boolean;
  motivos: string[];
  diferenca: number;
  aviso: string | null;
}

export interface PreviaVinculo {
  contrato: number;
  statusContrato: string;
  total: number;
  saldoAtual: number;
  saldoNecessario: number;
  tolerancia: number;
  substituir: number[];
  adiantamentos: AdiantamentoDoContrato[];
  candidatos: CandidatoVinculo[];
  erros: string[];
}

export interface TituloEqualizacao {
  docEntry: number;
  docNum: number;
  vencimento: string;
  valor: number;
  classe: string;
}

/** Prévia do "Equalizar títulos financeiros": o que fica, o que é cancelado e o que é emitido. */
export interface PreviaEqualizacao {
  total: number;
  mantidos: TituloEqualizacao[];
  cancelar: TituloEqualizacao[];
  novos: Array<{ vencimento: string | number[]; valor: number }>;
  bloqueios: string[];
  /** Impressao digital da previa: volta no POST para o back recusar se os titulos mudaram. */
  assinatura?: string | null;
  /** Uma equalizacao anterior parou no meio: confirmar conclui o que faltou. */
  retomada?: boolean;
}

export interface PedidoVinculo {
  novoDocEntry: number;
  substituirDocEntries: number[];
  valorConferido: number;
}

@Injectable({ providedIn: 'root' })
export class AdiantamentoContratoService {
  url: string;

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura';
  }

  previaVinculo(contrato: number, substituir: number[]): Observable<PreviaVinculo> {
    let params = new HttpParams();
    if (substituir.length) params = params.set('substituir', substituir.join(','));
    return this.http.get<PreviaVinculo>(`${this.url}/${contrato}/adiantamentos/candidatos`, { params });
  }

  vincular(contrato: number, pedido: PedidoVinculo): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/adiantamentos/vincular`, pedido);
  }

  devolver(contrato: number, docEntry: number): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/adiantamento/${docEntry}/devolver`, {});
  }

  previaEqualizacao(contrato: number): Observable<PreviaEqualizacao> {
    return this.http.get<PreviaEqualizacao>(`${this.url}/${contrato}/adiantamentos/equalizacao/previa`);
  }

  equalizar(contrato: number, assinatura?: string | null): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${contrato}/adiantamentos/equalizar`, assinatura ? { assinatura } : {});
  }

  operacao(contrato: number, id: string): Observable<OperacaoContrato> {
    return this.http.get<OperacaoContrato>(`${this.url}/${contrato}/adiantamentos/operacoes/${encodeURIComponent(id)}`);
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
