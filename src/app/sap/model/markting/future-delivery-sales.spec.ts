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

describe('DocumentLines - devolvido por nota, do servidor', () => {
  const nota = (ItemCode: string, Quantity: string, devolvido: any, extra = {}) => Object.assign(new DocumentLines(),
    { DocObjectCode: 'oInvoices', DocEntry: 58665, ItemCode, Quantity, devolvido, ...extra }) as DocumentLines;
  const item = (codigo: string, faturado: number, devolvido: number) => ({ item: codigo, faturado, devolvido, disponivel: faturado - devolvido });
  const acoes = (l: DocumentLines) => l.getActions().map(a => a.label);
  beforeEach(() => DocumentLines.podeEmitirDevolucao = true);
  afterEach(() => DocumentLines.podeEmitirDevolucao = false);

  it('nota toda devolvida sem documento base: diz isso, mostra o devolvido e só oferece conferir se a devolução terminou', () => {
    const l = nota('PAC1', '200.0', { itens: [item('PAC1', 200, 200)], completo: true });
    DocumentLines.anotarDevolucoes([l]);
    expect(l.tipoDocumentoHtml).toContain('Nota já devolvida'); expect(l.quantidadeHtml).toContain('Devolvido: 200 / Saldo: 0');
    expect(acoes(l)).toEqual(['Conferir devolução']);
    DocumentLines.podeEmitirDevolucao = false; expect(acoes(l)).toEqual([]); DocumentLines.podeEmitirDevolucao = true;
    l.devolucaoPendente = true; expect(acoes(l)).toEqual(['Retomar devolução']);
  });
  it('parte devolvida ou leitura sem resposta mantém a ação', () => {
    const parcial = nota('PAC1', '200', { itens: [item('PAC1', 200, 50)], completo: false });
    const semLeitura = nota('PAC1', '200', null, { DocEntry: 2 });
    DocumentLines.anotarDevolucoes([parcial, semLeitura]);
    expect(parcial.quantidadeHtml).toContain('Devolvido: 50 / Saldo: 150'); expect(semLeitura.quantidadeHtml).toBe('200');
    for (const l of [parcial, semLeitura]) { expect(acoes(l)).toEqual(['Emitir devolução']); expect(l.tipoDocumentoHtml).not.toContain('já devolvida'); }
  });
  it('item em duas linhas: não reparte a parte devolvida por conta própria; completa vale para as duas', () => {
    const linhas = (devolvido: any) => { const ls = [nota('A', '10', devolvido, { LineNum: 0 }), nota('A', '5', devolvido, { LineNum: 1 })]; DocumentLines.anotarDevolucoes(ls); return ls.map(l => l.quantidadeDevolvida); };
    expect(linhas({ itens: [item('A', 15, 12)], completo: false })).toEqual([0, 0]);
    expect(linhas({ itens: [item('A', 15, 15)], completo: true })).toEqual([10, 5]);
  });
});

describe('Ações e preço de documentos', () => {
  it('oculta ações bloqueadas e não exibe preço zero de devolução', () => {
    const linha = Object.assign(new DocumentLines(), { DocObjectCode: 'oCreditNotes', U_preco_negociado: 0, acoesBloqueadas: true });
    expect(linha.precoCurrency).toBe('-'); expect(linha.getActions()).toEqual([]);
  });
});
