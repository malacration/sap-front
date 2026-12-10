import { convertToParamMap } from '@angular/router';
import { filtroDetalhe, queryParamsDetalhe } from './necessidade-producao-detalhe.component';

describe('filtroDetalhe (link da nova aba)', () => {
  it('ida e volta: faixa, filiais e depositos viajam na query string', () => {
    const filtro = { itemCode: 'A', detalhe: 'EM_PRODUCAO' as const, filiais: [11], depositos: ['500.01'], itemDe: 'PAC1', itemAte: 'PAC9' };
    const params = convertToParamMap(queryParamsDetalhe(filtro, 'Racao A') as any);
    expect(filtroDetalhe(params)).toEqual(filtro);
  });

  it('link com so um limite da faixa: descarta os dois', () => {
    const params = convertToParamMap({ itemCode: 'A', detalhe: 'PEDIDO', itemDe: 'PAC1' });
    expect(filtroDetalhe(params)).toEqual({ itemCode: 'A', detalhe: 'PEDIDO', filiais: [] });
  });

  it('sem faixa nem depositos nao inventa nada', () => {
    const params = convertToParamMap({ itemCode: 'A', detalhe: 'PEDIDO' });
    expect(filtroDetalhe(params)).toEqual({ itemCode: 'A', detalhe: 'PEDIDO', filiais: [] });
  });
});
