import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';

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

  listar(idContrato: number): Observable<EventoContrato[]> {
    return this.http.get<EventoContrato[]>(`${this.url}/${idContrato}/historico`)
  }
}
