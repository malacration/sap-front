/** Show business errors while keeping internal diagnostics out of user-facing messages. */
export function mensagemErroVendaFutura(err: any, padrao: string): string {
  const msg = err?.error?.mensagem ?? err?.error?.message;
  if (typeof msg !== 'string' || !msg.trim() || msg.length > 300) return padrao;
  return /no endpoint|no matching records|odbc|\/back\/|exception|\bat [a-z]+\.|java\.|org\.|sql|http\/|status code/i.test(msg) ? padrao : msg.trim();
}
