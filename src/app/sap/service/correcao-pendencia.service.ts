import { Injectable } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable, timer } from 'rxjs';
import { exhaustMap, filter, take, timeout } from 'rxjs/operators';
import { ConfigService } from '../../core/services/config.service';
import { SILENT_ERRORS } from '../../interceptors/error.interceptor';
import { OperacaoContrato } from './adiantamento-contrato.service';

export type SituacaoCorrecao = 'PRONTA' | 'AGUARDANDO' | 'DIVERGENTE' | 'INCOMPLETA' | 'APLICADA';
export interface CorrecaoPendencia {
  id: string; classe: string; titulo: string; contrato: number; documento: string; valor: number;
  situacao: SituacaoCorrecao; passos: string[]; divergencias: string[]; observacao: string | null;
  /** Correções do mesmo contrato a aplicar antes (situação AGUARDANDO). */
  aguarda: string[];
}
export interface PreviaCorrecoes { habilitada: boolean; data: string; impedimento: string | null; itens: CorrecaoPendencia[]; }

/** Correção das pendências da lista fixa do backend (CorrecaoPendenciaController). A tela mostra o próprio erro. */
@Injectable({ providedIn: 'root' })
export class CorrecaoPendenciaService {
  private url = this.config.getHost() + '/correcao-pendencias';
  private silencioso = () => ({ context: new HttpContext().set(SILENT_ERRORS, true) });
  constructor(private config: ConfigService, private http: HttpClient) {}

  previa(): Observable<PreviaCorrecoes> { return this.http.get<PreviaCorrecoes>(this.url + '/previa', this.silencioso()); }

  aplicar(id: string): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${encodeURIComponent(id)}/aplicar`, {}, this.silencioso());
  }

  /** Consulta a operação até ela terminar; desiste depois de `limiteMs`. */
  aguardar(id: string, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
    return timer(0, intervaloMs).pipe(
      exhaustMap(() => this.http.get<OperacaoContrato>(`${this.url}/${encodeURIComponent(id)}/operacao`, this.silencioso())),
      filter(op => op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO'),
      take(1),
      timeout(limiteMs),
    );
  }
}
