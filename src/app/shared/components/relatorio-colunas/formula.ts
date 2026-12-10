import { CalculadaLayout } from './relatorio-colunas.model';

/**
 * Formulas das colunas calculadas: parser proprio da gramatica do backend (que valida de novo no PUT).
 *   expr := term (('+'|'-') term)*   term := unary (('*'|'/') unary)*
 *   unary := '-' unary | primary     primary := NUMBER | '{' id '}' | '(' expr ')'
 * Nunca interpreta o texto como codigo e nunca le a linha por uma chave arbitraria: so o ledor recebido.
 */

export type ErroCalculo = 'DIV_ZERO' | 'SEM_VALOR' | 'NAO_NUMERICO' | 'NAO_FINITO' | 'DEPENDENCIA';
export type ResultadoCalculo = number | { erro: ErroCalculo };

/** Codigos de validacao do backend (vetores compartilhados). NOME cobre as regras de nome, que o backend trata a parte. */
export type CodigoValidacao = 'SINTAXE' | 'PARENTESES' | 'REF_DESCONHECIDA' | 'CICLO' | 'DIV_ZERO_CONSTANTE' | 'LIMITE' | 'NOME';

export const LIMITES = { calculadas: 20, formula: 500, tokens: 100, profundidade: 20, cadeia: 10, nome: 40, casas: 4 };

export const MENSAGEM_ERRO: Record<ErroCalculo, string> = {
  DIV_ZERO: 'Divisão por zero',
  SEM_VALOR: 'Algum campo da fórmula está sem valor',
  NAO_NUMERICO: 'Algum campo da fórmula não é numérico',
  NAO_FINITO: 'O resultado não é um número válido',
  DEPENDENCIA: 'Depende de uma coluna calculada com erro',
};

export function ehErro(r: ResultadoCalculo | undefined): r is { erro: ErroCalculo } {
  return typeof r == 'object' && r !== null;
}

/** Editor aceita "1,5"; o que se guarda usa ponto. Mesmo tamanho: o cursor nao se mexe. */
export function normalizarFormula(texto: string): string {
  return texto.replace(/(\d),(?=\d)/g, '$1.');
}

// ---------- tokens ----------

export type Token =
  | { k: 'num'; texto: string; v: number; pos: number }
  | { k: 'ref'; texto: string; id: string; pos: number }
  | { k: 'op'; texto: string; pos: number }
  | { k: 'abre' | 'fecha'; texto: string; pos: number }
  | { k: 'x'; texto: string; pos: number; msg: string };

/**
 * ESPACO, igual ao backend (vetores.json _regras.espacos): U+0009..U+000D, U+0020, U+00A0, U+1680, U+2000..U+200A,
 * U+2028, U+2029, U+202F, U+205F, U+3000. Nao usar \s (inclui U+FEFF). Tambem e o que o trim do nome remove.
 */
const ESPACO = '\\u0009-\\u000D\\u0020\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000';
const RE_SO_ESPACO = new RegExp(`^[${ESPACO}]*$`);
const RE_PONTAS = new RegExp(`^[${ESPACO}]+|[${ESPACO}]+$`, 'g');

/** trim() com o conjunto ESPACO. */
export function aparar(texto: string): string {
  return texto.replace(RE_PONTAS, '');
}

/** Tolerante: o que nao reconhece vira token 'x', para a tela poder mostrar a formula mesmo invalida. */
export function tokenizar(formula: string): Token[] {
  const tokens: Token[] = [];
  const re = new RegExp('[' + ESPACO + ']+|(\\d+(?:\\.\\d+)?)|\\{([A-Za-z0-9_]+)\\}|([+\\-*/])|([()])|(\\{[^}]*(?:\\}|$))|([\\s\\S])', 'gy');
  let m: RegExpExecArray | null;
  while ((m = re.exec(formula)) !== null) {
    const pos = m.index;
    if (m[1] !== undefined) tokens.push({ k: 'num', texto: m[1], v: Number(m[1]), pos });
    else if (m[2] !== undefined) tokens.push({ k: 'ref', texto: m[0], id: m[2], pos });
    else if (m[3] !== undefined) tokens.push({ k: 'op', texto: m[3], pos });
    else if (m[4] !== undefined) tokens.push({ k: m[4] == '(' ? 'abre' : 'fecha', texto: m[4], pos });
    else if (m[5] !== undefined)
      tokens.push({ k: 'x', texto: m[5], pos, msg: m[5].endsWith('}') ? 'Referência inválida: use {campo} com letras, números ou _.' : 'Referência sem fechar: falta "}".' });
    else if (m[6] !== undefined) tokens.push({ k: 'x', texto: m[6], pos, msg: `Caractere inválido "${m[6]}".` });
    if (m[0].length == 0) re.lastIndex++;
  }
  return tokens;
}

// ---------- parser ----------

export type No =
  | { t: 'num'; v: number }
  | { t: 'ref'; id: string }
  | { t: 'neg'; e: No }
  | { t: 'bin'; op: '+' | '-' | '*' | '/'; l: No; r: No };

export type ParseResultado = { no: No; refs: string[] } | { erro: string; codigo: CodigoValidacao };

export function analisar(formula: string): ParseResultado {
  const tokens = tokenizar(formula);
  if (RE_SO_ESPACO.test(formula)) return { erro: 'Escreva a fórmula.', codigo: 'SINTAXE' };
  if (formula.length > LIMITES.formula) return { erro: `A fórmula passa de ${LIMITES.formula} caracteres.`, codigo: 'LIMITE' };
  const ruim = tokens.find((it) => it.k == 'x');
  if (ruim && ruim.k == 'x') return { erro: ruim.msg, codigo: 'SINTAXE' };
  if (tokens.length > LIMITES.tokens) return { erro: `A fórmula passa de ${LIMITES.tokens} elementos (${tokens.length}).`, codigo: 'LIMITE' };

  let i = 0;
  const refs: string[] = [];
  const falha = (msg: string, codigo: CodigoValidacao = 'SINTAXE'): never => {
    throw new ErroSintaxe(msg, codigo);
  };
  const descreve = (t: Token | undefined) => (t ? `"${t.texto}"` : 'o fim da fórmula');
  const profundo = (): never => falha(`Aninhamento acima de ${LIMITES.profundidade} níveis.`, 'LIMITE');

  const expr = (prof: number): No => {
    let no = termo(prof);
    while (tokens[i]?.k == 'op' && (tokens[i].texto == '+' || tokens[i].texto == '-')) {
      const op = tokens[i++].texto as '+' | '-';
      no = { t: 'bin', op, l: no, r: termo(prof) };
    }
    return no;
  };
  const termo = (prof: number): No => {
    let no = unario(prof);
    while (tokens[i]?.k == 'op' && (tokens[i].texto == '*' || tokens[i].texto == '/')) {
      const op = tokens[i++].texto as '*' | '/';
      no = { t: 'bin', op, l: no, r: unario(prof) };
    }
    return no;
  };
  const unario = (prof: number): No => {
    const t = tokens[i];
    if (t?.k == 'op' && t.texto == '-') {
      if (prof + 1 > LIMITES.profundidade) profundo();
      i++;
      return { t: 'neg', e: unario(prof + 1) };
    }
    return primario(prof);
  };
  const primario = (prof: number): No => {
    const t = tokens[i];
    if (t?.k == 'num') {
      i++;
      return { t: 'num', v: t.v };
    }
    if (t?.k == 'ref') {
      i++;
      refs.push(t.id);
      return { t: 'ref', id: t.id };
    }
    if (t?.k == 'abre') {
      if (prof + 1 > LIMITES.profundidade) profundo();
      i++;
      const no = expr(prof + 1);
      if (tokens[i]?.k != 'fecha') {
        // Acabou a formula: falta fechar. Senao falta um operador antes do que veio.
        if (!tokens[i]) falha('Parêntese sem fechar: falta ")".', 'PARENTESES');
        falha(`Faltou um operador (+ - * /) antes de ${descreve(tokens[i])}.`);
      }
      i++;
      return no;
    }
    return falha(`Esperava um número, um campo ou "(" antes de ${descreve(t)}.`);
  };

  try {
    const no = expr(0);
    if (i < tokens.length) {
      const t = tokens[i];
      return t.k == 'fecha'
        ? { erro: 'Parêntese ")" sem abrir.', codigo: 'PARENTESES' }
        : { erro: `Faltou um operador (+ - * /) antes de ${descreve(t)}.`, codigo: 'SINTAXE' };
    }
    return { no, refs: [...new Set(refs)] };
  } catch (e) {
    if (e instanceof ErroSintaxe) return { erro: e.message, codigo: e.codigo };
    throw e;
  }
}

class ErroSintaxe extends Error {
  constructor(msg: string, readonly codigo: CodigoValidacao) {
    super(msg);
  }
}

/** Valor da subarvore sem referencias; null se depende de campo. */
function constante(no: No): number | null {
  switch (no.t) {
    case 'num':
      return no.v;
    case 'ref':
      return null;
    case 'neg': {
      const v = constante(no.e);
      return v === null ? null : -v;
    }
    case 'bin': {
      const l = constante(no.l);
      const r = constante(no.r);
      if (l === null || r === null) return null;
      return no.op == '+' ? l + r : no.op == '-' ? l - r : no.op == '*' ? l * r : r == 0 ? null : l / r;
    }
  }
}

function divideConstanteZero(no: No): boolean {
  switch (no.t) {
    case 'neg':
      return divideConstanteZero(no.e);
    case 'bin':
      return (no.op == '/' && constante(no.r) === 0) || divideConstanteZero(no.l) || divideConstanteZero(no.r);
    default:
      return false;
  }
}

// ---------- avaliacao ----------

export function avaliar(no: No, valor: (id: string) => ResultadoCalculo): ResultadoCalculo {
  switch (no.t) {
    case 'num':
      return finito(no.v);
    case 'ref':
      return valor(no.id);
    case 'neg': {
      const v = avaliar(no.e, valor);
      return ehErro(v) ? v : finito(-v);
    }
    case 'bin': {
      const l = avaliar(no.l, valor);
      if (ehErro(l)) return l;
      const r = avaliar(no.r, valor);
      if (ehErro(r)) return r;
      if (no.op == '/' && r == 0) return { erro: 'DIV_ZERO' };
      return finito(no.op == '+' ? l + r : no.op == '-' ? l - r : no.op == '*' ? l * r : l / r);
    }
  }
}

function finito(n: number): ResultadoCalculo {
  return Number.isFinite(n) ? n + 0 : { erro: 'NAO_FINITO' }; // n + 0: -0 vira 0
}

/** Valor cru da linha -> numero ou erro. Nunca 0 por falta de valor. */
export function valorDeCampo(v: number | string | null | undefined): ResultadoCalculo {
  if (v === null || v === undefined || v === '') return { erro: 'SEM_VALOR' };
  const n = typeof v == 'number' ? v : Number(v);
  if (typeof v == 'string' && Number.isNaN(n)) return { erro: 'NAO_NUMERICO' };
  return Number.isFinite(n) ? n : { erro: 'NAO_FINITO' };
}

export interface Compilada {
  coluna: CalculadaLayout;
  no: No | null;
  refs: string[];
}

export function compilar(calculadas: CalculadaLayout[]): Compilada[] {
  return calculadas.map((coluna) => {
    const r = analisar(coluna.formula ?? '');
    return 'no' in r ? { coluna, no: r.no, refs: r.refs } : { coluna, no: null, refs: referenciasEm(coluna.formula ?? '') };
  });
}

/** Referencias {id} do texto, mesmo de formula invalida (para saber quem usa quem). */
export function referenciasEm(formula: string): string[] {
  return [...new Set(tokenizar(formula).flatMap((it) => (it.k == 'ref' ? [it.id] : [])))];
}

/** Ordem em que as colunas podem ser calculadas (dependencias antes). Colunas num ciclo ficam de fora. */
export function ordemTopologica(compiladas: Compilada[]): string[] {
  const porId = new Map(compiladas.map((it) => [it.coluna.id, it]));
  const ordem: string[] = [];
  const estado = new Map<string, 1 | 2 | 3>(); // 1 = visitando, 2 = pronta, 3 = em ciclo ou depende de um
  const visita = (id: string): boolean => {
    const atual = estado.get(id);
    if (atual) return atual == 2;
    estado.set(id, 1);
    let ok = true;
    for (const dep of porId.get(id)?.refs ?? []) if (porId.has(dep) && !visita(dep)) ok = false;
    estado.set(id, ok ? 2 : 3);
    if (ok) ordem.push(id);
    return ok;
  };
  compiladas.forEach((it) => visita(it.coluna.id));
  return ordem;
}

/** Resultado de cada coluna calculada para UMA linha. `ler` devolve o valor cru de um campo fixo. */
export function calcularLinha(
  compiladas: Compilada[],
  ler: (id: string) => number | string | null | undefined,
  ordem: string[] = ordemTopologica(compiladas)
): Map<string, ResultadoCalculo> {
  const porId = new Map(compiladas.map((it) => [it.coluna.id, it]));
  const resultados = new Map<string, ResultadoCalculo>();
  const valor = (id: string): ResultadoCalculo => {
    if (porId.has(id)) {
      const r = resultados.get(id);
      return r === undefined || ehErro(r) ? { erro: 'DEPENDENCIA' } : r;
    }
    return valorDeCampo(ler(id));
  };
  ordem.forEach((id) => {
    const c = porId.get(id)!;
    resultados.set(id, c.no ? avaliar(c.no, valor) : { erro: 'NAO_NUMERICO' });
  });
  compiladas.forEach((it) => {
    if (!resultados.has(it.coluna.id)) resultados.set(it.coluna.id, { erro: 'DEPENDENCIA' });
  });
  return resultados;
}

const FORMATADORES = new Map<number, Intl.NumberFormat>();

/** Um Intl.NumberFormat por numero de casas: criar um por celula, a cada deteccao de mudancas, era o custo. */
export function formatadorCasas(casas: number): Intl.NumberFormat {
  const c = Math.min(LIMITES.casas, Math.max(0, Math.trunc(casas) || 0));
  let f = FORMATADORES.get(c);
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c });
    FORMATADORES.set(c, f);
  }
  return f;
}

export function formatarResultado(r: ResultadoCalculo | undefined, casas: number): string {
  if (r === undefined || ehErro(r)) return '—';
  return formatadorCasas(casas).format(r);
}

// ---------- validacao ----------

export interface ValidacaoCalculadas {
  porColuna: Map<string, string[]>;
  geral: string[];
  /** Codigos (do backend) de tudo que falhou, para teste e para o chamador distinguir o tipo. */
  codigos: Set<CodigoValidacao>;
  /** Colunas cuja FORMULA (nao o nome) tem erro: a previa nao avalia essas. */
  formulaInvalida: Set<string>;
  valido: boolean;
}

/**
 * Espelha as regras do backend. `quantidades` = campos QUANTIDADE do catalogo; `rotulosReservados` = rotulos que o
 * nome de uma calculada nao pode repetir.
 */
export function validarCalculadas(
  calculadas: CalculadaLayout[],
  quantidades: { id: string; rotulo: string }[],
  rotulosReservados: string[]
): ValidacaoCalculadas {
  const porColuna = new Map<string, string[]>();
  const geral: string[] = [];
  const codigos = new Set<CodigoValidacao>();
  const formulaInvalida = new Set<string>();
  const erro = (id: string, msg: string, codigo: CodigoValidacao) => {
    codigos.add(codigo);
    if (codigo != 'NOME') formulaInvalida.add(id);
    porColuna.set(id, [...(porColuna.get(id) ?? []), msg]);
  };
  if (calculadas.length > LIMITES.calculadas) {
    geral.push(`No máximo ${LIMITES.calculadas} colunas calculadas.`);
    codigos.add('LIMITE');
  }

  const fixos = new Set(quantidades.map((it) => it.id));
  const ids = new Set(calculadas.map((it) => it.id));
  const reservados = new Set(rotulosReservados.map((it) => aparar(it).toLowerCase()));
  const compiladas = compilar(calculadas);
  const nomeDe = (id: string) => calculadas.find((it) => it.id == id)?.nome ? aparar(calculadas.find((it) => it.id == id)!.nome) || '(sem nome)' : '(sem nome)';

  const nomes = new Map<string, number>();
  calculadas.forEach((c) => nomes.set(aparar(c.nome ?? '').toLowerCase(), (nomes.get(aparar(c.nome ?? '').toLowerCase()) ?? 0) + 1));
  compiladas.forEach(({ coluna: c, no, refs }) => {
    const nome = aparar(c.nome ?? '');
    if (!nome) erro(c.id, 'Dê um nome à coluna.', 'NOME');
    else if (nome.length > LIMITES.nome) erro(c.id, `O nome passa de ${LIMITES.nome} caracteres.`, 'NOME');
    else if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(nome)) erro(c.id, 'O nome não pode ter caracteres de controle, invisíveis ou quebra de linha.', 'NOME');
    else if ((nomes.get(nome.toLowerCase()) ?? 0) > 1) erro(c.id, 'Já existe outra coluna calculada com este nome.', 'NOME');
    else if (reservados.has(nome.toLowerCase())) erro(c.id, 'Este nome é de uma coluna do relatório. Escolha outro.', 'NOME');

    const r = analisar(c.formula ?? '');
    if ('erro' in r) erro(c.id, r.erro, r.codigo);
    refs.forEach((ref) => {
      if (!fixos.has(ref) && !ids.has(ref)) erro(c.id, `Campo desconhecido: {${ref}}.`, 'REF_DESCONHECIDA');
    });
    if (no && divideConstanteZero(no)) erro(c.id, 'Divisão por zero: o divisor da fórmula é sempre 0.', 'DIV_ZERO_CONSTANTE');
  });

  // ciclos (com o caminho) e tamanho da cadeia
  const porId = new Map(compiladas.map((it) => [it.coluna.id, it]));
  const cicloVisto = new Set<string>();
  const caminho: string[] = [];
  const noCaminho = new Set<string>();
  const busca = (id: string): void => {
    if (noCaminho.has(id)) {
      const ciclo = [...caminho.slice(caminho.indexOf(id)), id];
      const chave = [...ciclo.slice(0, -1)].sort().join('|');
      if (!cicloVisto.has(chave)) {
        cicloVisto.add(chave);
        const texto = ciclo.map(nomeDe).join(' → ');
        ciclo.slice(0, -1).forEach((it) => erro(it, `Referência circular: ${texto}.`, 'CICLO'));
      }
      return;
    }
    if (cicloVisto.has('feito|' + id)) return;
    caminho.push(id);
    noCaminho.add(id);
    (porId.get(id)?.refs ?? []).filter((it) => porId.has(it)).forEach(busca);
    caminho.pop();
    noCaminho.delete(id);
    cicloVisto.add('feito|' + id);
  };
  compiladas.forEach((it) => busca(it.coluna.id));

  const ordem = new Set(ordemTopologica(compiladas));
  const cadeia = new Map<string, number>();
  const tamanho = (id: string): number => {
    if (!cadeia.has(id)) cadeia.set(id, 1 + Math.max(0, ...(porId.get(id)?.refs ?? []).filter((it) => ordem.has(it)).map(tamanho)));
    return cadeia.get(id)!;
  };
  ordem.forEach((id) => {
    if (tamanho(id) > LIMITES.cadeia) erro(id, `Cadeia de ${tamanho(id)} colunas calculadas dependendo uma da outra (máximo ${LIMITES.cadeia}).`, 'LIMITE');
  });

  return { porColuna, geral, codigos, formulaInvalida, valido: geral.length == 0 && porColuna.size == 0 };
}

/** Quem usa a coluna `id` numa formula. */
export function usadaPor(calculadas: CalculadaLayout[], id: string): CalculadaLayout[] {
  return calculadas.filter((it) => it.id != id && referenciasEm(it.formula ?? '').includes(id));
}

/** id novo "c_" + 8 caracteres base36. */
export function novoIdCalculada(): string {
  const bytes = new Uint8Array(8);
  (globalThis.crypto ?? { getRandomValues: (a: Uint8Array) => a.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(bytes);
  return 'c_' + [...bytes].map((b) => (b % 36).toString(36)).join('');
}
