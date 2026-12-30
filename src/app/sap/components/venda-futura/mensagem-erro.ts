import { AlertService } from '../../../shared/service/alert.service';

/**
 * Show business errors while keeping internal diagnostics out of user-facing messages.
 * The server uses `mensagem` or `message`, depending on the handler that answered.
 */
export function mensagemErroVendaFutura(err: any, padrao: string): string {
  const msg = err?.error?.mensagem || err?.error?.message;
  if (typeof msg !== 'string' || !msg.trim() || msg.length > 300) return padrao;
  return /no endpoint|no matching records|odbc|\/back\/|exception|\bat [a-z]+\.|java\.|org\.|sql|http\/|status code/i.test(msg) ? padrao : msg.trim();
}

/** O texto do servidor sem filtro, em qualquer das duas chaves; nulo quando nao veio (ex.: resposta vazia do proxy). */
export function textoDoServidor(err: any): string | null {
  const texto = err?.error?.mensagem || err?.error?.message;
  return typeof texto === 'string' && texto.trim() ? texto : null;
}

/** O interceptor ja avisa ou leva ao login: outro alerta da tela abriria por cima. */
export function semSessao(err: any): boolean {
  return err?.status === 401;
}

/**
 * O pedido de uma operacao falhou antes de ela aparecer. Recusa (4xx) mostra o motivo; 5xx ou falta de resposta nao diz se
 * ela entrou na fila. O 401 e do interceptor. Devolve se o resultado ficou incerto.
 */
export function avisarFalhaNoEnvio(alerta: Pick<AlertService, 'atencao'>, err: any, recusa: string): boolean {
  const status = err?.status;
  if (semSessao(err)) return false;
  if (status >= 400 && status < 500) {
    alerta.atencao(textoDoServidor(err) ?? (status === 403 ? 'Você não tem permissão para esta operação.' : recusa));
    return false;
  }
  alerta.atencao('A operação pode ter sido enfileirada: confira os adiantamentos do contrato antes de repetir.', 'Resultado não confirmado');
  return true;
}

/**
 * Gravacao que respondeu erro sem dizer se terminou: queda ou limite do proxy. Um 500 com `mensagem` nao e incerto, e
 * assim que chega a recusa do proprio SAP.
 */
export function envioIncerto(err: any): boolean {
  const codigo = err?.error?.codigo;
  if (codigo === 'NADA_GRAVADO') return false;
  const status = err?.status;
  return codigo === 'RESULTADO_INCERTO' || codigo === 'RESULTADO_DESCONHECIDO' || !status || status === 502 || status === 504 ||
    (status >= 500 && !err?.error?.mensagem);
}
