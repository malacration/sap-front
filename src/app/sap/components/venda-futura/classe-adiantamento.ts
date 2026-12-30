const ROTULOS: Record<string, string> = {
  ABERTO: 'Aberto', PAGO: 'Pago', PARCIAL: 'Parcialmente pago', APROPRIADO: 'Usado em entrega', DEVOLVIDO: 'Devolvido',
  CANCELADO: 'Cancelado', CREDITO_DEVOLUCAO: 'Crédito de devolução',
};

/** Nome para o usuario da classe do adiantamento (enum ClasseAdiantamento do sap-rovema). */
export function rotuloClasseAdiantamento(classe: string): string {
  return ROTULOS[classe] ?? classe;
}
