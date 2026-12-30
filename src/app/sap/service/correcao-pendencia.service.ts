import { Injectable } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { SCREEN_SHOWS_ERRORS } from '../../interceptors/error.interceptor';
import { OperacaoContrato } from './adiantamento-contrato.service';
import { aguardarOperacao } from './aguardar-operacao';

export type SituacaoCorrecao = 'PRONTA' | 'AGUARDANDO' | 'DIVERGENTE' | 'INCOMPLETA' | 'APLICADA';
export interface CorrecaoPendencia {
  id: string; classe: string; titulo: string; contrato: number; documento: string; valor: number;
  situacao: SituacaoCorrecao; passos: string[]; divergencias: string[]; observacao: string | null;
  /** Correções do mesmo contrato a aplicar antes (situação AGUARDANDO). */
  aguarda: string[];
}
export interface PreviaCorrecoes { habilitada: boolean; data: string; impedimento: string | null; itens: CorrecaoPendencia[]; }

export interface DecisaoContrato { contrato: number; motivo: string | null; nome: string | null; data: string | null; hora: string | null; }
/**
 * Contrato fora das rotinas automáticas: espera a decisão de um admin ou tem correção feita à mão no SAP.
 * `liberado`: não falta nada, e pode ser true sem decisão.
 */
export interface ContratoExcluido {
  contrato: number; motivo: string; documentos: { tipo: string; docEntry: number; docNum: string }[];
  decisao: DecisaoContrato | null; correcoesPendentes: string[]; liberado: boolean;
  /** As pendentes que um admin pode aceitar como feitas à mão no SAP. */
  correcoesDivergentes: string[];
  /** Terminadas no SAP, sem nada a fazer: falta só a linha do histórico, que as rotinas gravam. Até lá `liberado` é false. */
  correcoesSemRegistro?: string[];
  /** Correção da lista que resolve o contrato, no lugar de uma decisão escrita. O servidor antigo não manda. */
  resolvidoPor?: string | null;
  /** Fica fora das rotinas para sempre, por decisão já tomada: o servidor recusa outra decisão e também aceitar correção. */
  mantidoFora?: boolean | null;
  /** Notas e devoluções que as rotinas estão pulando agora. */
  documentosPulados: number;
}

/** Correção das pendências da lista fixa do backend (CorrecaoPendenciaController). A tela mostra o próprio erro. */
@Injectable({ providedIn: 'root' })
export class CorrecaoPendenciaService {
  private url = this.config.getHost() + '/correcao-pendencias';
  private erroNaTela = () => ({ context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) });
  constructor(private config: ConfigService, private http: HttpClient) {}

  previa(): Observable<PreviaCorrecoes> { return this.http.get<PreviaCorrecoes>(this.url + '/previa', this.erroNaTela()); }

  contratosExcluidos(): Observable<ContratoExcluido[]> {
    return this.http.get<ContratoExcluido[]>(this.url + '/contratos-excluidos', this.erroNaTela());
  }

  /** Só enfileira; acompanhe com aguardarDecisao. Repetir é seguro: a decisão não entra duas vezes. */
  liberarContrato(contrato: number, motivo: string, resolvidasAMao: string[] = []): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/contratos-excluidos/${contrato}/liberar`,
      resolvidasAMao.length ? { motivo, resolvidasAMao } : { motivo }, this.erroNaTela());
  }

  /** Consulta o registro da decisão até ele terminar; a decisão gravada vem em contratosExcluidos(). */
  aguardarDecisao(contrato: number, operacao: string, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
    return aguardarOperacao(() => this.http.get<OperacaoContrato>(
      `${this.url}/contratos-excluidos/${contrato}/operacoes/${encodeURIComponent(operacao)}`, this.erroNaTela()), intervaloMs, limiteMs);
  }

  aplicar(id: string): Observable<OperacaoContrato> {
    return this.http.post<OperacaoContrato>(`${this.url}/${encodeURIComponent(id)}/aplicar`, {}, this.erroNaTela());
  }

  /** Consulta a operação até ela terminar; desiste depois de `limiteMs`. */
  aguardar(id: string, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
    return aguardarOperacao(() => this.http.get<OperacaoContrato>(
      `${this.url}/${encodeURIComponent(id)}/operacao`, this.erroNaTela()), intervaloMs, limiteMs);
  }
}
