import { LinhaItem, VendaFutura } from './venda-futura';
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

describe('VendaFutura - saldo por item', () => {
  const linha = (LineId: number, U_itemCode: string, U_quantity: number) => Object.assign(new LinhaItem(), { LineId, U_itemCode, U_quantity });
  const saldo = (item: string, contratado: number, entregue: number, reservado = 0) => ({ item, contratado, entregue, reservado, aEntregar: contratado - entregue });
  const textos = (l: LinhaItem) => [l.quantidadeEntregue, l.quantidadeDisponivel];

  it('liga o saldo às linhas, chegue ele antes ou depois delas', () => {
    for (const saldoAntes of [true, false]) {
      const c = new VendaFutura(); const linhas = [linha(0, 'A', 10), linha(1, 'B', 5)];
      if (saldoAntes) c.definirSaldo([saldo('A', 10, 7), saldo('B', 5, 5)]);
      c.definirItens(linhas);
      if (!saldoAntes) c.definirSaldo([saldo('A', 10, 7), saldo('B', 5, 5)]);
      expect(linhas.map(textos)).toEqual([['7', '3'], ['5', '0']]); expect(linhas.map(l => l.qtdDisponivel)).toEqual([3, 0]);
      expect(c.temItemRepetido).toBeFalse();
    }
  });
  it('sem saldo lido mostra traço, não zero, e não libera quantidade', () => {
    const c = new VendaFutura(); const linhas = [linha(0, 'A', 10), linha(1, 'B', 5)]; c.definirItens(linhas);
    expect(linhas.map(textos)).toEqual([['—', '—'], ['—', '—']]);
    c.definirSaldo([saldo('A', 10, 0)]);
    expect(textos(linhas[1])).toEqual(['—', '—']); expect(linhas[1].qtdDisponivel).toBe(0);
    c.definirSaldo(null); expect(textos(linhas[0])).toEqual(['—', '—']);
  });
  it('item em duas linhas: o saldo é do item, dito em cada linha, e nenhuma aceita mais que o contratado nela', () => {
    const c = new VendaFutura(); const linhas = [linha(0, 'A', 10), linha(1, 'A', 4)]; c.definirItens(linhas);
    c.definirSaldo([saldo('A', 14, 6)]);
    expect(linhas.map(textos)).toEqual([['6 (total do item)', '8 (total do item)'], ['6 (total do item)', '8 (total do item)']]);
    expect(linhas.map(l => l.qtdDisponivel)).toEqual([8, 4]); expect(c.temItemRepetido).toBeTrue();
  });
  it('entregue a mais mostra 0; o reservado só desconta da retirada', () => {
    const c = new VendaFutura(); const linhas = [linha(0, 'A', 10), linha(1, 'B', 1)]; c.definirItens(linhas);
    c.definirSaldo([saldo('A', 10, 12), { item: 'B', contratado: 1, entregue: 0.7, reservado: 0.1, aEntregar: 0.3 }]);
    expect(textos(linhas[0])).toEqual(['12', '0']); expect(linhas[0].saldoRetiradaItem).toBe(0);
    expect(linhas[1].qtdDisponivel).toBe(0.3); expect(linhas[1].saldoRetiradaItem).toBe(0.2);
  });
});

describe('VendaFutura - data de criação', () => {
  it('preserva a data UTC na minuta e no detalhe', () => {
    expect(Object.assign(new VendaFutura(), { U_dataCriacao: '2026-10-09T00:00:00Z' }).dataCriacao).toBe('09/10/2026');
  });
});
