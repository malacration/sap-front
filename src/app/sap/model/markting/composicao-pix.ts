/**
 * Nominal e juros do titulo, so quando somam o que o PIX cobra. PIX emitido antes de um pagamento parcial ou em outro dia cobra
 * outro valor, e a divisao de hoje nao explicaria o total.
 */
export function composicaoPix(pix: { ValorCobradoPix?: number | null; ValorTitulo?: number | null; JurosValor?: number | null } | null): { titulo: number; juros: number } | null {
  if (pix?.ValorCobradoPix == null || pix.ValorTitulo == null || !(Number(pix.JurosValor) > 0)) return null;
  const titulo = Number(pix.ValorTitulo), juros = Number(pix.JurosValor);
  return Math.abs(titulo + juros - Number(pix.ValorCobradoPix)) < 0.01 ? { titulo, juros } : null;
}
