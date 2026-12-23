import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { aguardarPrevia } from './aguardar-operacao';
import { SCREEN_SHOWS_ERRORS } from '../../interceptors/error.interceptor';

/**
 * Linha do historico do contrato de venda futura (GET /contrato-venda-futura/{id}/historico).
 * `usuario` (o login, as vezes o CPF) so vem para admin; data e hora no fuso do negocio.
 */
export interface EventoContrato {
  tipo: string
  descricao: string
  nome?: string
  usuario?: string
  email?: string
  data?: string
  hora?: string
  docTipo?: string
  docEntry?: number
  docNum?: number
  valor?: number
  freteAntes?: number
  freteDepois?: number
  detalhe?: string
}

@Injectable({ providedIn: 'root' })
export class HistoricoContratoService {

  url = 'http://localhost:8080/contrato-venda-futura'

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura'
  }

  /** A aba mostra o proprio erro, inclusive a falta de permissao. */
  listar(idContrato: number): Observable<EventoContrato[]> {
    return aguardarPrevia(this.http.get<EventoContrato[]>(`${this.url}/${idContrato}/historico`,
      { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }))
  }
}
