import { composicaoPix } from './composicao-pix';
import { PixAdiantamento } from './pix-adiantamento';

describe('valor cobrado pelo PIX', () => {
  it('só divide em nominal e juros quando a soma é o que o PIX cobra', () => {
    expect(composicaoPix({ ValorCobradoPix: 102.35, ValorTitulo: 100, JurosValor: 2.35 })).toEqual({ titulo: 100, juros: 2.35 });
    expect(composicaoPix({ ValorCobradoPix: 60, ValorTitulo: 100, JurosValor: 2.35 })).toBeNull();
    expect(composicaoPix({ ValorCobradoPix: 100, ValorTitulo: 100, JurosValor: 0 })).toBeNull();
    expect(composicaoPix({ ValorTitulo: 100, JurosValor: 2.35 })).toBeNull();
    expect(composicaoPix(null)).toBeNull();
  });

  it('PIX do pedido: sem o valor cobrado não mostra o total, nem no link', () => {
    const pix = Object.assign(new PixAdiantamento(), { ValorTotal: 100, Total: 100, U_QrCodePix: 'qr', U_pix_due_date: '2026-12-30' });
    const doLink = () => JSON.parse(atob(String(pix.pixLinkUrl).split('?d=')[1]));
    expect(pix.valorPix).toBe('-'); expect('valor' in doLink()).toBeFalse();
    pix.ValorCobradoPix = 60;
    expect(pix.valorPix).toContain('60,00'); expect(doLink().valor).toBe(60);
  });
});
