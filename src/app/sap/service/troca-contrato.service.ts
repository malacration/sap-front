import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { SCREEN_SHOWS_ERRORS } from '../../interceptors/error.interceptor';
import { aguardarPrevia, copiaDoPedido } from './aguardar-operacao';
import { PedidoTroca } from '../model/venda/pedido-troca';
import { LiberacaoEmitida, PreviaTroca, RegraLiberacao } from '../model/venda/previa-troca';

/**
 * Troca de produtos do contrato de venda futura (TrocaContratoController) e liberacao por codigo
 * (LiberacaoContratoController). A previa roda a mesma regra do POST sem gravar.
 */
@Injectable({ providedIn: 'root' })
export class TrocaContratoService {

  url = 'http://localhost:8080/contrato-venda-futura'

  constructor(config: ConfigService, private http: HttpClient) {
    this.url = config.getHost() + '/contrato-venda-futura'
  }

  /** A tela recalcula a cada mudanca e mostra o erro no proprio quadro. */
  previa(pedido: PedidoTroca): Observable<PreviaTroca> {
    return aguardarPrevia(this.http.post<PreviaTroca>(this.url + '/troca/previa', copiaDoPedido(pedido),
      { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }))
  }

  /**
   * O alerta global abriria por cima do da tela, em vermelho mesmo quando o resultado e incerto.
   * `avisos`: o que ainda falta fazer depois da troca. O back antigo devolve so a lista de respostas, sem eles.
   */
  trocar(pedido: PedidoTroca): Observable<{ avisos?: string[] } | null> {
    return this.http.post<{ avisos?: string[] } | null>(this.url + '/troca', pedido,
      { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) })
  }

  solicitarLiberacao(docEntry: number, regra: RegraLiberacao, detalhe: string | null): Observable<void> {
    return this.http.post<void>(`${this.url}/${docEntry}/liberacao/solicitacao`, { regra, detalhe })
  }

  trocarCodigo(docEntry: number, regra: RegraLiberacao, codigo: string): Observable<LiberacaoEmitida> {
    return this.http.post<LiberacaoEmitida>(`${this.url}/${docEntry}/liberacao`, { regra, codigo })
  }

  cancelarLiberacao(docEntry: number, regra: RegraLiberacao): Observable<void> {
    return this.http.delete<void>(`${this.url}/${docEntry}/liberacao/${regra}`)
  }
}
