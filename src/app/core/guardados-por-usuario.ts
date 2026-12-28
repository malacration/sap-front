/**
 * Entradas do localStorage que pertencem a quem esta logado: `vf:<usuario>:<nome>`, em JSON com a data em `em`. Outro login no
 * mesmo navegador nao as le; elas esperam o dono ate vencer.
 */
const PREFIXO = 'vf:';
/** O tempo que o servidor lembra a chave de um pedido. */
const VALIDADE_MS = 24 * 60 * 60 * 1000;
/** Por quanto tempo fica o aviso de um envio incerto que venceu. */
const AVISO_MS = 30 * VALIDADE_MS;
/** Nomes usados antes de a chave levar o usuario: nao se sabe de quem sao. */
const ANTIGAS = /^(retirada|devolucao-entrega|emissao-adiantamentos):/;

/**
 * Identificador estavel do usuario do token atual; nulo sem sessao. No Keycloak o `jti` muda a cada renovacao: nao serve. No token
 * interno ele e o numero no SAP, e vendedor e colaborador tem numeracoes separadas: so com o `origin` diz quem e.
 */
export function usuarioDoToken(): string | null {
  try {
    const corpo = localStorage.getItem('token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const token = JSON.parse(atob(corpo));
    const id = token.iss ? token.sub ?? token.sap_code ?? token.preferred_username : token.jti ?? token.sub;
    if (id == null || id === '') return null;
    return !token.iss && token.origin ? `${token.origin}:${id}` : String(id);
  } catch { return null; }
}

/** A devolucao de entrega gravada fica marcada no SAP: a chave dela continua valendo depois do prazo do servidor. */
const SEM_PRAZO = /^vf:[^:]*:devolucao-entrega:/;

/** O dono e lido ao abrir a tela, e nao a cada uso: no fim da sessao o token ja nao existe quando o rascunho e guardado. */
export function chaveGuardada(usuario: string | null, nome: string): string {
  return `${PREFIXO}${encodeURIComponent(usuario ?? '')}:${nome}`;
}

/** `em`: quando a chave do pedido foi criada. Passado o prazo o servidor ja a esqueceu, e repetir com ela criaria outro documento. */
export function venceu(em: number): boolean { return Date.now() - em >= VALIDADE_MS; }

/** As entradas legiveis cujo nome comeca com `nome`, das mais antigas para as mais novas. */
export function guardadasCom<T extends { em: number }>(usuario: string | null, nome: string): Array<{ entrada: string; valor: T }> {
  try {
    const inicio = chaveGuardada(usuario, nome);
    return Object.keys(localStorage).filter(it => it.startsWith(inicio)).map(entrada => ({ entrada, valor: ler(entrada) as T }))
      .filter(it => Number.isFinite(it.valor?.em)).sort((a, b) => a.valor.em - b.valor.em);
  } catch { return []; }
}

/**
 * Ao abrir o sistema: apaga o que venceu, de qualquer usuario, menos as devolucoes de entrega que ainda tem a chave, e as entradas sem dono. As sem data legivel ficam: a tela trata.
 * De um envio `incerto` sobra so a data, para a tela avisar o dono; se ele nao abrir o contrato, ela tambem sai depois de um tempo.
 */
export function apagarGuardadosVencidos(): void {
  try {
    for (const entrada of Object.keys(localStorage)) {
      if (ANTIGAS.test(entrada)) { localStorage.removeItem(entrada); continue; }
      if (SEM_PRAZO.test(entrada)) {
        // so a data, deixada pela limpeza antiga: sem a chave nao ha o que retomar
        const devolucao = ler(entrada);
        if (devolucao && !devolucao.chave) localStorage.removeItem(entrada);
        continue;
      }
      const valor = entrada.startsWith(PREFIXO) ? ler(entrada) : null;
      if (!valor || !venceu(Number(valor.em ?? NaN))) continue;
      if (valor.incerto && Date.now() - valor.em < AVISO_MS) localStorage.setItem(entrada, JSON.stringify({ em: valor.em, incerto: true }));
      else localStorage.removeItem(entrada);
    }
  } catch { /* sem armazenamento: nada a apagar */ }
}

/** A entrada existe e passou do prazo; ilegivel ou sem data nao conta como vencida. */
export function entradaVenceu(entrada: string): boolean { return venceu(Number(ler(entrada)?.em ?? NaN)); }

function ler(entrada: string): any {
  try { return JSON.parse(localStorage.getItem(entrada)); } catch { return null; }
}
