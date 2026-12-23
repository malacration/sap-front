/**
 * Entradas do localStorage que pertencem a quem esta logado: `vf:<usuario>:<nome>`. Outro login no mesmo navegador nao as le,
 * e as dos outros usuarios sao apagadas quando ele entra.
 */
const PREFIXO = 'vf:';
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

/** Ao entrar: apaga o que outros usuarios deixaram neste navegador. Sem sessao nao apaga nada. */
export function apagarGuardadosDeOutros(): void {
  const usuario = usuarioDoToken();
  if (usuario == null) return;
  try {
    const minhas = chaveGuardada(usuario, '');
    Object.keys(localStorage).filter(it => ANTIGAS.test(it) || (it.startsWith(PREFIXO) && !it.startsWith(minhas)))
      .forEach(it => localStorage.removeItem(it));
  } catch { /* sem armazenamento: nada a apagar */ }
}
