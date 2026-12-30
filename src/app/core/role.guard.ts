import { CanActivateFn, Route, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService } from '../shared/service/auth.service';
import { OfflineContextService } from './offline/offline-context.service';
import { PermissoesApiService } from './permissoes-api.service';
import { apisDaRota, flagsDaRota } from './route-flags';

/** O guard espera a resposta das permissoes no maximo isto (F5 e login, quando ela ainda nao chegou). */
const ESPERA_PERMISSOES_MS = 4000;

type RotaComData = Parameters<typeof flagsDaRota>[0];

/** Papeis de quem usa o app; offline e sem token, os gravados na sessao. */
export function papeisAtuais(authService: AuthService, offline: OfflineContextService): Set<string> {
  const papeis = new Set(authService.getRoles());
  if (papeis.size === 0 && offline.canEnterOfflineRoutes) {
    for (const r of offline.snapshot.session?.roles ?? []) {
      papeis.add(r);
    }
  }
  return papeis;
}

const excluida = (route: RotaComData, papeis: Set<string>) => flagsDaRota(route, 'role-not').some(r => papeis.has(r));

/** A decisao do roleGuard, com o que ja se sabe agora. Quem oferece um link usa a mesma (RotaAcessivelService). */
export function rotaLiberada(route: RotaComData, papeis: Set<string>, permissoes: PermissoesApiService): boolean {
  if (excluida(route, papeis)) {
    return false;
  }
  const apis = apisDaRota(route);
  const resposta = permissoes.ativo && apis.length > 0 ? permissoes.permitido(apis) : undefined;
  if (resposta !== undefined) {
    return resposta;
  }
  const exigidas = flagsDaRota(route, 'role');
  return exigidas.length === 0 || papeis.has('admin') || exigidas.some(r => papeis.has(r));
}

/** A rota passa por este guard? */
export const usaRoleGuard = (route: Route) => (route.canActivate ?? []).includes(roleGuard);

/**
 * Rota restrita por papel. Le os "role:X" do `data` da rota (que aqui e um array)
 * e libera se o usuario for `admin` (superusuario) ou tiver QUALQUER um dos papeis
 * exigidos. Sem "role:" no data -> libera (opt-in). E conveniencia de navegacao;
 * o backend tambem exige o papel (rules.yml + RoleBasedAuthorizationFilter).
 *
 * "role-not:X" e o inverso: libera todo mundo MENOS quem tem o papel X (ex.: Relatorios
 * fica aberto a todos os papeis internos, menos o usuario externo `business_partner`).
 *
 * "api:metodo:/url" (com a flag menuPorPermissao): a rota abre se o backend disser que o usuario
 * pode chamar essa URL (PermissoesApiService), e o "role:" so vale quando nao ha resposta.
 * O "role-not:" vale sempre.
 *
 * Usar junto do authGuard: `canActivate: [authGuard, roleGuard]` (authGuard garante
 * login/estado; roleGuard checa papel). Espelha o adminGuard, mas parametrizado
 * pelos papeis declarados na rota.
 *
 * Offline: sem token valido o AuthService nao retorna papeis. Quando ha sessao
 * offline valida (canEnterOfflineRoutes), usamos os papeis gravados na sessao —
 * senao as rotas de venda offline (que carregam "role:") redirecionariam pra /home.
 */
export const roleGuard: CanActivateFn = async (route) => {
  const authService = inject(AuthService);
  const offline = inject(OfflineContextService);
  const permissoes = inject(PermissoesApiService);
  const router = inject(Router);
  const negado = () => router.createUrlTree(['/home']);

  // routeConfig.data (array bruto) com fallback para Object.values: ver route-flags.ts.
  const apis = apisDaRota(route);
  if (flagsDaRota(route, 'role').length === 0 && flagsDaRota(route, 'role-not').length === 0 && apis.length === 0) {
    return true;
  }

  const papeis = papeisAtuais(authService, offline);
  if (permissoes.ativo && apis.length > 0 && !excluida(route, papeis)) {
    await permissoes.whenReady(ESPERA_PERMISSOES_MS);
  }
  return rotaLiberada(route, papeis, permissoes) ? true : negado();
};
