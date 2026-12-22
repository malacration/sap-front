import { VendaFutura } from './venda-futura';
import { FutureDeliverySales } from '../markting/future-delivery-sales';

describe('VendaFutura - listagem', () => {
  const contrato = (p: Partial<VendaFutura> = {}) => Object.assign(new VendaFutura(), p);
  const labels = (c: VendaFutura) => c.getActions().map(a => a.label);

  it('"Valor do contrato" formatado em reais', () => {
    expect(contrato({ U_valorProdutos: 1500.5 }).U_valorProdutosCurrency.replace(/\s/g, ' ')).toBe('R$ 1.500,50');
    expect(contrato().U_valorProdutosCurrency).toBe('-');
  });

  it('oferece "Ver valor entregue" antes de carregar', () => {
    expect(labels(contrato())).toEqual(['Abrir', 'Ver valor entregue']);
  });

  it('mostra o spinner enquanto carrega', () => {
    const c = contrato({ entregaLoading: true });
    expect(labels(c)).toEqual(['Abrir', 'Carregando...']);
    expect(c.getActions()[1].icon).toContain('fa-spin');
  });

  it('depois de carregar o botao some e o valor aparece', () => {
    const nota = Object.assign(new FutureDeliverySales(), { DocObjectCode: 'oInvoices', DocTotal: 100 });
    const c = contrato({ entregas: [nota] });
    expect(labels(c)).toEqual(['Abrir']);
    expect(c.valorEntregue).not.toBe('-');
  });
});

describe('VendaFutura - data de criação', () => {
  it('preserva a data UTC na minuta e no detalhe', () => {
    expect(Object.assign(new VendaFutura(), { U_dataCriacao: '2026-10-09T00:00:00Z' }).dataCriacao).toBe('09/10/2026');
  });
});
