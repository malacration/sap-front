import {
  analisar, aparar, avaliar, calcularLinha, compilar, formatadorCasas, formatarResultado, LIMITES, normalizarFormula, ordemTopologica, referenciasEm,
  usadaPor, validarCalculadas, ResultadoCalculo,
} from './formula';
import { CATALOGO_NECESSIDADE_PADRAO } from '../../../modulos/necessidade-producao/modelos/necessidade-producao.model';
import vetores from '../../../../testing/fixtures/formulas-vetores.json';
import { CalculadaLayout } from './relatorio-colunas.model';

const calc = (id: string, formula: string, nome = id.toUpperCase()): CalculadaLayout => ({ id, nome, formula, cor: null, casas: 2 });

/** Avalia uma formula sobre valores fixos. */
function resolve(formula: string, campos: Record<string, number | string | null> = {}): ResultadoCalculo {
  const r = analisar(formula);
  if (!('no' in r)) throw new Error(r.erro);
  return calcularLinha(compilar([calc('c_x', formula)]), (id) => campos[id]).get('c_x')!;
}

describe('formula: parser e avaliador', () => {
  it('precedencia, parenteses e unario', () => {
    expect(resolve('1 + 2 * 3')).toBe(7);
    expect(resolve('(1 + 2) * 3')).toBe(9);
    expect(resolve('10 - 4 - 3')).toBe(3);
    expect(resolve('8 / 2 / 2')).toBe(2);
    expect(resolve('-3 + 5')).toBe(2);
    expect(resolve('--3')).toBe(3);
    expect(resolve('2 * -3')).toBe(-6);
    expect(resolve('-(1 + 2)')).toBe(-3);
  });

  it('campos fixos e decimais com virgula ou ponto', () => {
    expect(resolve('{estoque} - {pedido}', { estoque: 10, pedido: 4 })).toBe(6);
    expect((analisar('1,5 * 2') as any).codigo).toBe('SINTAXE'); // o editor troca , por . antes de guardar
    expect(resolve('1.5 * 2')).toBe(3);
    expect(normalizarFormula('{a} * 1,5 + 2,25')).toBe('{a} * 1.5 + 2.25');
    expect(normalizarFormula('1, 5')).toBe('1, 5');
  });

  it('erros de calculo viram marcador, nunca 0', () => {
    expect(resolve('1 / 0')).toEqual({ erro: 'DIV_ZERO' });
    expect(resolve('{a} / {b}', { a: 0, b: 0 })).toEqual({ erro: 'DIV_ZERO' });
    expect(resolve('{a} + 1', { a: null })).toEqual({ erro: 'SEM_VALOR' });
    expect(resolve('{a} + 1', {})).toEqual({ erro: 'SEM_VALOR' });
    expect(resolve('{a} + 1', { a: 'abc' })).toEqual({ erro: 'NAO_NUMERICO' });
    expect(resolve('{a} * {a} * {a}', { a: 1e200 })).toEqual({ erro: 'NAO_FINITO' });
    expect(resolve('0 * {a}', { a: 5 })).toBe(0);
    expect(Object.is(resolve('-0 + 0') as number, -0)).toBeFalse();
  });

  it('formulas invalidas dizem o que falta', () => {
    const erro = (f: string) => (analisar(f) as { erro: string }).erro;
    expect(erro('')).toContain('Escreva');
    expect(erro('1 +')).toContain('Esperava');
    expect(erro('(1 + 2')).toContain('falta ")"');
    expect(erro('1 + 2)')).toContain('sem abrir');
    expect(erro('1 2')).toContain('operador');
    expect(erro('{a} {b}')).toContain('operador');
    expect(erro('1 * * 2')).toContain('Esperava');
    expect(erro('1 $ 2')).toContain('Caractere inválido');
    expect(erro('{a + 1')).toContain('falta "}"');
    expect(erro('{a b}')).toContain('Referência inválida');
    expect(erro('{}')).toContain('Referência');
    expect(erro('()')).toContain('Esperava');
  });

  it('limites: tamanho, elementos e aninhamento', () => {
    expect(analisar('1'.repeat(LIMITES.formula + 1))).toEqual(jasmine.objectContaining({ erro: jasmine.stringContaining('caracteres'), codigo: 'LIMITE' }));
    expect(analisar(Array(51).fill('1').join(' + '))).toEqual(jasmine.objectContaining({ erro: jasmine.stringContaining('elementos'), codigo: 'LIMITE' }));
    expect('no' in analisar(Array(50).fill('1').join(' + '))).toBeTrue();
    const aninhado = (n: number) => '('.repeat(n) + '1' + ')'.repeat(n);
    expect('no' in analisar(aninhado(LIMITES.profundidade))).toBeTrue();
    expect(analisar(aninhado(LIMITES.profundidade + 1))).toEqual(jasmine.objectContaining({ erro: jasmine.stringContaining('Aninhamento'), codigo: 'LIMITE' }));
  });

  it('nunca executa texto: so le o que o leitor entrega', () => {
    const lidos: string[] = [];
    const r = analisar('{constructor} + {__proto__}');
    expect('no' in r).toBeTrue();
    const res = avaliar((r as any).no, (id) => (lidos.push(id), { erro: 'SEM_VALOR' }));
    expect(res).toEqual({ erro: 'SEM_VALOR' });
    expect(lidos).toEqual(['constructor']);
  });

  it('formata no padrao pt-BR com as casas pedidas', () => {
    expect(formatarResultado(1234.5, 2)).toBe('1.234,50');
    expect(formatarResultado(1234.567, 0)).toBe('1.235');
    expect(formatarResultado(0.12345, 4)).toBe('0,1235');
    expect(formatarResultado({ erro: 'DIV_ZERO' }, 2)).toBe('—');
  });
});

describe('formula: dependencias entre colunas calculadas', () => {
  it('calcula em ordem topologica, mesmo com a dependente listada antes', () => {
    const cols = [calc('c_b', '{c_a} * 2'), calc('c_a', '{estoque} + 1')];
    expect(ordemTopologica(compilar(cols))).toEqual(['c_a', 'c_b']);
    const r = calcularLinha(compilar(cols), (id) => (id == 'estoque' ? 4 : undefined));
    expect(r.get('c_a')).toBe(5);
    expect(r.get('c_b')).toBe(10);
  });

  it('erro numa coluna vira DEPENDENCIA nas que dependem dela', () => {
    const cols = [calc('c_a', '1 / {estoque}'), calc('c_b', '{c_a} + 1')];
    const r = calcularLinha(compilar(cols), () => 0);
    expect(r.get('c_a')).toEqual({ erro: 'DIV_ZERO' });
    expect(r.get('c_b')).toEqual({ erro: 'DEPENDENCIA' });
  });

  it('ciclo nao trava e vira DEPENDENCIA', () => {
    const cols = [calc('c_a', '{c_b} + 1'), calc('c_b', '{c_a} + 1'), calc('c_c', '{c_a}')];
    const r = calcularLinha(compilar(cols), () => 1);
    ['c_a', 'c_b', 'c_c'].forEach((id) => expect(r.get(id)).toEqual({ erro: 'DEPENDENCIA' }));
  });

  it('usadaPor lista quem referencia a coluna', () => {
    const cols = [calc('c_a', '1'), calc('c_b', '{c_a} + 1'), calc('c_c', '{c_a} * 2'), calc('c_d', '5')];
    expect(usadaPor(cols, 'c_a').map((it) => it.id)).toEqual(['c_b', 'c_c']);
    expect(usadaPor(cols, 'c_d')).toEqual([]);
    expect(referenciasEm('{a} + {b} * {a} +')).toEqual(['a', 'b']);
  });
});

describe('formula: validacao', () => {
  const quantidades = [{ id: 'estoque', rotulo: 'Estoque' }, { id: 'pedido', rotulo: 'Pedido' }];
  const valida = (cols: CalculadaLayout[]) => validarCalculadas(cols, quantidades, ['Produto', 'Estoque', 'Pedido']);
  const msgs = (cols: CalculadaLayout[], id: string) => valida(cols).porColuna.get(id) ?? [];

  it('formula boa e valida', () => {
    expect(valida([calc('c_a', '{estoque} - {pedido}', 'Saldo')]).valido).toBeTrue();
    expect(valida([]).valido).toBeTrue();
  });

  it('referencia desconhecida', () => {
    expect(msgs([calc('c_a', '{nada} + 1')], 'c_a')).toEqual(['Campo desconhecido: {nada}.']);
  });

  it('ciclo mostra o caminho com os nomes', () => {
    const cols = [calc('c_a', '{c_b} + 1', 'Alfa'), calc('c_b', '{c_a} + 1', 'Beta')];
    expect(msgs(cols, 'c_a')[0]).toBe('Referência circular: Alfa → Beta → Alfa.');
    expect(msgs(cols, 'c_b')[0]).toContain('Referência circular');
    expect(msgs([calc('c_a', '{c_a} + 1', 'Alfa')], 'c_a')[0]).toBe('Referência circular: Alfa → Alfa.');
  });

  it('divisao por zero constante, direta ou por conta', () => {
    expect(msgs([calc('c_a', '{estoque} / 0')], 'c_a')[0]).toContain('sempre 0');
    expect(msgs([calc('c_a', '{estoque} / (2 - 2)')], 'c_a')[0]).toContain('sempre 0');
    expect(msgs([calc('c_a', '{estoque} / {pedido}')], 'c_a')).toEqual([]);
  });

  it('nome: obrigatorio, tamanho, repetido, igual a rotulo do catalogo', () => {
    expect(msgs([calc('c_a', '1', '  ')], 'c_a')[0]).toContain('nome');
    expect(msgs([calc('c_a', '1', 'x'.repeat(41))], 'c_a')[0]).toContain('40');
    expect(msgs([calc('c_a', '1', 'Saldo'), calc('c_b', '1', 'saldo')], 'c_b')[0]).toContain('outra coluna calculada');
    expect(msgs([calc('c_a', '1', 'ESTOQUE')], 'c_a')[0]).toContain('coluna do relatório');
    expect(msgs([calc('c_a', '1', 'Produto')], 'c_a')[0]).toContain('coluna do relatório');
  });

  it('limites: 20 colunas e cadeia de 10', () => {
    const muitas = Array.from({ length: 21 }, (_, i) => calc('c_' + i, '1', 'N' + i));
    expect(valida(muitas).geral[0]).toContain('20');
    const cadeia = (n: number) => Array.from({ length: n }, (_, i) => calc('c_' + i, i ? `{c_${i - 1}} + 1` : '1', 'N' + i));
    expect(valida(cadeia(10)).valido).toBeTrue();
    expect(valida(cadeia(11)).valido).toBeFalse();
    expect(msgs(cadeia(11), 'c_10')[0]).toContain('máximo 10');
  });

  it('formula vazia ou invalida bloqueia', () => {
    expect(valida([calc('c_a', '')]).valido).toBeFalse();
    expect(valida([calc('c_a', '(1 +')]).valido).toBeFalse();
  });
});

/** Vetores compartilhados com o backend (src/testing/fixtures/formulas-vetores.json, copia de sap-service-necessidade-formulas). */
describe('formula: vetores compartilhados com o backend', () => {
  const quantidades = vetores.catalogo.quantidade.map((id) => ({ id, rotulo: id }));
  const reservados = ['Produto', ...CATALOGO_NECESSIDADE_PADRAO.campos.map((it) => it.rotulo)];
  const montar = (cs: { id: string; nome: string; formula: string }[]): CalculadaLayout[] => cs.map((it) => ({ ...it, cor: null, casas: 2 }));

  it('o arquivo traz os casos esperados', () => {
    expect(vetores.validacao.length).toBe(112);
    expect(vetores.avaliacao.length).toBe(41);
    expect(vetores.nomes.length).toBe(35);
  });

  (vetores.validacao as any[]).forEach((caso, i) => {
    it(`validacao #${i + 1}: ${caso.descricao}`, () => {
      const r = validarCalculadas(montar(caso.calculadas), quantidades, reservados);
      if (caso.valido) {
        expect([...r.porColuna.entries(), ...r.geral]).toEqual([]);
        expect(r.valido).toBeTrue();
      } else {
        expect(r.valido).toBeFalse();
        expect([...r.codigos]).toEqual([caso.erro]);
      }
    });
  });

  (vetores.avaliacao as any[]).forEach((caso, i) => {
    it(`avaliacao #${i + 1}: ${caso.descricao}`, () => {
      const r = calcularLinha(compilar(montar(caso.calculadas)), (id) => caso.valores[id]).get(caso.alvo)!;
      if ('erro' in caso) expect(r).toEqual({ erro: caso.erro });
      else {
        expect(typeof r).toBe('number');
        expect(Math.abs((r as number) - caso.resultado)).toBeLessThan(1e-9);
      }
    });
  });

  (vetores.nomes as any[]).forEach((caso, i) => {
    it(`nome #${i + 1}: ${caso.descricao} (${JSON.stringify(caso.nome)})`, () => {
      const r = validarCalculadas(montar([{ id: 'c_aaaaaaaa', nome: caso.nome, formula: '1' }]), quantidades, reservados);
      expect(r.valido).toBe(caso.valido);
    });
  });
});

describe('formula: caracteres que o backend recusa', () => {
  const quantidades = [{ id: 'estoque', rotulo: 'Estoque' }];
  const col = (nome: string, formula = '1'): CalculadaLayout => ({ id: 'c_aaaaaaaa', nome, formula, cor: null, casas: 2 });

  it('U+FEFF nao e espaco na formula; os espacos comuns, incluindo NBSP e quebra de linha, continuam', () => {
    expect((analisar('1 +\uFEFF 2') as any).codigo).toBe('SINTAXE');
    expect((analisar('\uFEFF') as any).codigo).toBe('SINTAXE');
    expect('no' in analisar('1\u00A0+\n2\t')).toBeTrue();
  });

  it('nome com controle C0 ou C1 (U+0085) e recusado', () => {
    ['a\u0000b', 'a\u001fb', 'a\u007fb', 'a\u0085b', 'a\u009fb'].forEach((nome) => {
      expect(validarCalculadas([col(nome)], quantidades, []).codigos.has('NOME')).withContext(JSON.stringify(nome)).toBeTrue();
    });
    expect(validarCalculadas([col('Saldo\u00A0final')], quantidades, []).valido).toBeTrue();
  });

  it('formatador reaproveitado por numero de casas', () => {
    expect(formatadorCasas(2)).toBe(formatadorCasas(2));
    expect(formatadorCasas(2)).not.toBe(formatadorCasas(3));
    expect(formatadorCasas(99)).toBe(formatadorCasas(4));
  });
});

describe('formula: conjunto ESPACO do backend', () => {
  const espacos = ['\u0009', '\u000A', '\u000B', '\u000C', '\u000D', '\u0020', '\u00A0', '\u1680', '\u2000', '\u2005', '\u200A', '\u2028', '\u2029', '\u202F', '\u205F', '\u3000'];
  const naoEspacos = ['\uFEFF', '\u200B', '\u200D', '\u0085', '\u001C', '\u001F', '\u180E', '\u00AD', '\u0000'];

  it('cada caractere do conjunto e espaco entre tokens e so-espaco e formula vazia', () => {
    espacos.forEach((e) => {
      expect('no' in analisar(`1${e}+${e}2`)).withContext(JSON.stringify(e)).toBeTrue();
      expect((analisar(e) as any).erro).toBe('Escreva a fórmula.');
    });
  });

  it('qualquer outro caractere fora dos tokens e SINTAXE', () => {
    naoEspacos.forEach((e) => {
      expect((analisar(`1${e}+ 2`) as any).codigo).withContext(JSON.stringify(e)).toBe('SINTAXE');
    });
  });

  it('aparar remove so o conjunto ESPACO, nas pontas', () => {
    expect(aparar('\u3000\u00A0 Saldo \u2028')).toBe('Saldo');
    expect(aparar('\uFEFFSaldo')).toBe('\uFEFFSaldo');
    expect(aparar('a\u00A0b')).toBe('a\u00A0b');
  });

  it('500 caracteres contam em unidades UTF-16', () => {
    expect((analisar('1'.repeat(500)) as any).codigo).toBeUndefined();
    expect((analisar('1'.repeat(501)) as any).codigo).toBe('LIMITE');
  });

  it('nome: emoji conta 2 unidades, nome aparado antes de comparar com reservados', () => {
    const quantidades = [{ id: 'estoque', rotulo: 'Estoque' }];
    const col = (nome: string): CalculadaLayout => ({ id: 'c_aaaaaaaa', nome, formula: '1', cor: null, casas: 2 });
    expect(validarCalculadas([col('x'.repeat(38) + '😀')], quantidades, []).valido).toBeTrue();
    expect(validarCalculadas([col('x'.repeat(39) + '😀')], quantidades, []).valido).toBeFalse();
    expect(validarCalculadas([col('\u3000estoque\u00A0')], quantidades, ['Estoque']).valido).toBeFalse();
    expect(validarCalculadas([col('Sal\u2029do')], quantidades, []).valido).toBeFalse();
  });
});
