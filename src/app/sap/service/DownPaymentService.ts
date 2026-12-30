import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';

export interface BoletoVf {
  DocEntry: number;
  DocNum: string;
  DocDueDate: string;
  DocTotal: string;
  DocStatus: 'O' | 'C';
  InstallmentId: number;
  U_QrCodePix?: string;
  U_pix_textContent?: string;
  U_pix_link?: string;
  U_pix_reference?: string;
  U_pix_due_date?: string;
  U_pix_proxima_consulta_em?: string;
  U_pix_consultar_ate?: string;
  Devolucao?: string;
  Recebimento?: string;
  StatusPagamento?: 'DEVOLVIDO' | 'CREDITO_DEVOLUCAO' | 'PAGO' | 'PARCIAL' | 'ABERTO' | null;
  PaidToDate?: number;
  TaxaJurosMoraPercent?: number;
  JurosValor?: number;
  ValorTitulo?: number;
  ValorTotal?: number;
}

/** Boleto no banco (BankPlus) de um adiantamento do contrato. */
export interface BoletoBanco {
  id: number;
  adiantamento: number;
  adiantamentoNum: number | null;
  parcela: number | null;
  nossoNumero: string | null;
  vencimento: string | null;
  valor: number | null;
  status: string | null;
  situacao: string | null;
  ocorrencia: string | null;
  adiantamentoDesfeito: boolean;
  /** Adiantamento devolvido/cancelado no SAP com o boleto ainda no banco. */
  alerta: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class DownPaymentService {

  url = 'http://localhost:8080/down-payment';

  constructor(private config: ConfigService, private hppCliente: HttpClient) {
    this.url = config.getHost() + '/down-payment';
  }

  getByContrato(id: number): Observable<BoletoVf[]> {
    return this.hppCliente.get<BoletoVf[]>(`${this.url}/contrato-venda-futura/${id}`);
  }

  getBoletosBanco(id: number): Observable<BoletoBanco[]> {
    return this.hppCliente.get<BoletoBanco[]>(`${this.url}/contrato-venda-futura/${id}`, { params: { banco: 'true' } });
  }

  gerarPixContrato(contratoId: number, comJuros: boolean = true): Observable<BoletoVf[]> {
    return this.hppCliente.post<BoletoVf[]>(
      `${this.url}/contrato-venda-futura/${contratoId}/pix?juros=${comJuros}`,
      {}
    );
  }
}
