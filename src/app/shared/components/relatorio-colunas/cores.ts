const HEX = /^#[0-9a-fA-F]{6}$/;

export function corValida(cor: string | null | undefined): cor is string {
  return !!cor && HEX.test(cor);
}

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Texto preto ou branco, o de maior contraste sobre o fundo `hex`. */
export function corTexto(hex: string): string {
  const l = luminancia(hex);
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? '#000000' : '#ffffff';
}

/** Fundo suave para celulas: a cor a 15%, texto escuro continua legivel. */
export function fundoSuave(hex: string): string {
  return hex + '26';
}
