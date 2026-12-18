import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';

export interface TravaOtpResponse {
  regra: string;
  codigo: string;
  expiraEmSegundos: number;
  contrato?: number | null;
}

/** Regra que o usuario logado pode gerar (GET /trava/regras/permitidas). */
export interface RegraPermitida {
  codigo: string;
  descricao: string | null;
  /** Regra de contrato de venda futura: o codigo vale so para o contrato informado. */
  vinculaContrato: boolean;
  /** O liberador pode informar o desconto maximo (%) liberado. */
  aceitaLimite: boolean;
  /** O liberador pode informar o novo vencimento do boleto. */
  aceitaVencimento: boolean;
  /** O liberador informa o frete por unidade aprovado (obrigatorio): a troca exige o mesmo valor. */
  aceitaFrete?: boolean;
}

export interface OpcoesOtp {
  contrato?: number | null;
  limite?: number | null;
  vencimento?: string | null;
  frete?: number | null;
}

/**
 * Solicita ao sap-service o codigo de liberacao (OTP) das travas da
 * TransactionNotification. O segredo NAO fica no front: quem calcula e o
 * backend (TravaOtpController), que restringe por papel (rules.yml:
 * liberacao_trava / admin). Em producao, quem nao tem o papel recebe 403.
 */
@Injectable({
  providedIn: 'root'
})
export class TravaOtpService {

  url = 'http://localhost:8080/trava';

  constructor(private config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/trava';
  }

  gerar(regra: string, opcoes: OpcoesOtp = {}): Observable<TravaOtpResponse> {
    let params = new HttpParams().set('regra', regra);
    if (opcoes.contrato != null) params = params.set('contrato', String(opcoes.contrato));
    if (opcoes.limite != null) params = params.set('limite', String(opcoes.limite));
    if (opcoes.vencimento) params = params.set('vencimento', opcoes.vencimento);
    if (opcoes.frete != null) params = params.set('frete', String(opcoes.frete));
    return this.http.get<TravaOtpResponse>(this.url + '/otp', { params });
  }

  /** So as regras que o papel do usuario pode gerar (o backend filtra). */
  regrasPermitidas(): Observable<RegraPermitida[]> {
    return this.http.get<RegraPermitida[]>(this.url + '/regras/permitidas');
  }
}
