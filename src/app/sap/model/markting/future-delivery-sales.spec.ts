import { DocumentLines, FutureDeliverySales } from './future-delivery-sales';

// A data de emissao e um dia de calendario, sem hora: nao pode variar com o fuso do navegador.
describe('formattedDocDate', () => {
  const datas = [
    ['meia-noite UTC', '2026-11-09T00:00:00Z', '09/11/2026'],
    ['so a data', '2026-11-09', '09/11/2026'],
  ];

  datas.forEach(([nome, entrada, esperado]) => {
    it(`FutureDeliverySales mostra ${esperado} (${nome})`, () => {
      const doc = Object.assign(new FutureDeliverySales(), { DocDate: entrada });
      expect(doc.formattedDocDate).toBe(esperado);
    });

    it(`DocumentLines mostra ${esperado} (${nome})`, () => {
      const linha = Object.assign(new DocumentLines(), { DocDate: entrada });
      expect(linha.formattedDocDate).toBe(esperado);
    });
  });
});

describe('DocumentLines - devolucoes na aba Entregas', () => {
  const linha = (p: Partial<DocumentLines>) => Object.assign(new DocumentLines(), p);

  it('quantidade em pt-BR, sem o ".0" do Service Layer, e devolucao negativa', () => {
    expect(linha({ DocObjectCode: 'oInvoices', Quantity: '10.0' as any }).quantidadeHtml).toBe('10');
    expect(linha({ DocObjectCode: 'oInvoices', Quantity: '2.5' as any }).quantidadeHtml).toBe('2,5');
    expect(linha({ DocObjectCode: 'oCreditNotes', Quantity: '3.0' as any }).quantidadeHtml).toBe('-3');
  });

  it('pedido (aba Pedidos) mostra a quantidade positiva', () => {
    expect(linha({ DocObjectCode: 'oOrders', Quantity: '4.0' as any }).quantidadeComSinal).toBe(4);
  });

  it('preco em reais e "-" sem preco', () => {
    expect(linha({ U_preco_negociado: 125 }).precoCurrency.replace(/\s/g, ' ')).toBe('R$ 125,00');
    expect(linha({}).precoCurrency).toBe('-');
  });

  it('liga a devolucao a nota de origem e mostra devolvido/saldo na nota', () => {
    const nota = linha({ DocObjectCode: 'oInvoices', DocEntry: 50, DocNum: 900, SequenceSerial: 3808, LineNum: 0, Quantity: '10.0' as any });
    const devolucao = linha({ DocObjectCode: 'oCreditNotes', DocEntry: 70, BaseType: 13, BaseEntry: 50, BaseLine: 0, Quantity: '3.0' as any });
    DocumentLines.anotarDevolucoes([nota, devolucao]);

    expect(devolucao.notaOrigemDevolucao).toBe(3808);
    expect(devolucao.tipoDocumentoHtml).toContain('badge-warning');
    expect(devolucao.tipoDocumentoHtml).toContain('Devolução da NF 3808');
    expect(nota.quantidadeDevolvida).toBe(3);
    expect(nota.quantidadeHtml).toContain('Devolvido: 3 / Saldo: 7');
  });

  it('soma so na linha de base quando a nota tem varias linhas', () => {
    const l0 = linha({ DocObjectCode: 'oInvoices', DocEntry: 50, DocNum: 900, LineNum: 0, Quantity: '10' as any });
    const l1 = linha({ DocObjectCode: 'oInvoices', DocEntry: 50, DocNum: 900, LineNum: 1, Quantity: '5' as any });
    const dev = linha({ DocObjectCode: 'oCreditNotes', BaseType: 13, BaseEntry: 50, BaseLine: 1, Quantity: '2' as any });
    DocumentLines.anotarDevolucoes([l0, l1, dev]);
    expect(l0.quantidadeDevolvida).toBe(0);
    expect(l1.quantidadeDevolvida).toBe(2);
    expect(dev.notaOrigemDevolucao).toBe(900);
  });

  it('devolucao avulsa (sem base) fica so com o badge, nota sem "Devolvido"', () => {
    const nota = linha({ DocObjectCode: 'oInvoices', DocEntry: 50, Quantity: '10' as any });
    const dev = linha({ DocObjectCode: 'oCreditNotes', Quantity: '1' as any });
    DocumentLines.anotarDevolucoes([nota, dev]);
    expect(dev.tipoDocumentoHtml).not.toContain('Devolução da NF');
    expect(nota.quantidadeHtml).toBe('10');
  });
});

describe('DocumentLines - quantidade entregue do contrato', () => {
  const nota = (DocEntry: number, Quantity: any, extra: any = {}) =>
    Object.assign(new DocumentLines(), { DocObjectCode: 'oInvoices', DocEntry, ItemCode: 'A', Quantity, ...extra });
  const devolucao = (Quantity: any, BaseEntry: number = null, extra: any = {}) =>
    Object.assign(new DocumentLines(), { DocObjectCode: 'oCreditNotes', ItemCode: 'A', Quantity, BaseEntry, BaseType: BaseEntry ? 13 : -1, ...extra });
  const entregue = (...linhas: DocumentLines[]) =>
    [...DocumentLines.quantidadesEntregues(linhas).values()].reduce((s, q) => s + q, 0);

  it('devolução lançada em dobro conta uma vez, na ordem que vier (contrato 159)', () => {
    const linhas = [devolucao('311.0'), nota(1, '311.0', { U_vf_estornada: 1 }), devolucao('311.0', 1), nota(2, '311.0')];
    expect(entregue(...linhas)).toBe(311); expect(entregue(...linhas.reverse())).toBe(311);
  });
  it('nota que voltou sem estar marcada conta pela base; a parcial desconta só o que voltou', () => {
    expect(entregue(nota(1, 160), devolucao(160, 1), nota(2, 160))).toBe(160);
    expect(entregue(nota(1, 10), devolucao(3, 1))).toBe(7);
  });
  it('só com devolução sem base, sem nota que se saiba devolvida, desconta tudo (contrato 100)', () => {
    expect(entregue(nota(1, 50), nota(2, 50), devolucao(50))).toBe(50);
  });
  it('o limite é por item', () => {
    const b = { ItemCode: 'B' };
    expect(entregue(nota(1, 10), devolucao(10, 1), devolucao(10), nota(2, 5, b), devolucao(2, 2, b))).toBe(3);
  });
});

describe('Ações e preço de documentos', () => {
  it('oculta ações bloqueadas e não exibe preço zero de devolução', () => {
    const linha = Object.assign(new DocumentLines(), { DocObjectCode: 'oCreditNotes', U_preco_negociado: 0, acoesBloqueadas: true });
    expect(linha.precoCurrency).toBe('-'); expect(linha.getActions()).toEqual([]);
  });
});
