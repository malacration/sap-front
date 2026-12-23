/**
 * Entradas do localStorage que pertencem a quem esta logado: `vf:<usuario>:<nome>`, em JSON com a data em `em`. Outro login no
 * mesmo navegador nao as le; elas esperam o dono ate vencer.
 */
const PREFIXO = 'vf:';
/** O tempo que o servidor lembra a chave de um pedido. */
const VALIDADE_MS = 24 * 60 * 60 * 1000;
/** Nomes usados antes de a chave levar o usuario: nao se sabe de quem sao. */
const ANTIGAS = /^(retirada|devolucao-entrega|emissao-adiantamentos):/;

/** Identificador estavel do usuario do token atual; nulo sem sessao. No Keycloak o `jti` muda a cada renovacao: nao serve. */
export function usuarioDoToken(): string | null {
  try {
    const corpo = localStorage.getItem('token').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const token = JSON.parse(atob(corpo));
    const id = token.iss ? token.sub ?? token.sap_code ?? token.preferred_username : token.jti ?? token.sub;
    return id == null || id === '' ? null : String(id);
  } catch { return null; }
}

/** O dono e lido ao abrir a tela, e nao a cada uso: no fim da sessao o token ja nao existe quando o rascunho e guardado. */
export function chaveGuardada(usuario: string | null, nome: string): string {
  return `${PREFIXO}${encodeURIComponent(usuario ?? '')}:${nome}`;
}

/** `em`: quando a chave do pedido foi criada. Passado o prazo o servidor ja a esqueceu, e repetir com ela criaria outro documento. */
export function venceu(em: number): boolean { return Date.now() - em >= VALIDADE_MS; }

/** Ao abrir o sistema: apaga o que venceu, de qualquer usuario, e as entradas sem dono. As sem data legivel ficam: a tela trata. */
export function apagarGuardadosVencidos(): void {
  try {
    Object.keys(localStorage).filter(it => ANTIGAS.test(it) || (it.startsWith(PREFIXO) && venceu(dataDe(localStorage.getItem(it)))))
      .forEach(it => localStorage.removeItem(it));
  } catch { /* sem armazenamento: nada a apagar */ }
}

function dataDe(valor: string): number {
  try { return Number(JSON.parse(valor)?.em ?? NaN); } catch { return NaN; }
}
