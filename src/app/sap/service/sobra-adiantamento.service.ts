import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { SCREEN_SHOWS_ERRORS } from '../../interceptors/error.interceptor';
import { aguardarPrevia } from './aguardar-operacao';

/** Adiantamento com saldo de centavos parado depois das entregas (SobraAdiantamentoVendaFuturaController). */
export interface SobraAdiantamento {
  DocEntry: number
  DocNum: string
  Sobra: number
}

@Injectable({ providedIn: 'root' })
export class SobraAdiantamentoService {

  url = 'http://localhost:8080/contrato-venda-futura'

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura'
  }

  listar(idContrato: number): Observable<SobraAdiantamento[]> {
    return aguardarPrevia(this.http.get<SobraAdiantamento[]>(`${this.url}/${idContrato}/sobras-adiantamento`,
      { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }))
  }
}
