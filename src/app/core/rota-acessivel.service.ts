import { Injectable } from '@angular/core';
import { Route, Router, Routes } from '@angular/router';
import { Observable } from 'rxjs';
import { AuthService } from '../shared/service/auth.service';
import { OfflineContextService } from './offline/offline-context.service';
import { PermissoesApiService } from './permissoes-api.service';
import { ACOES_DE_TELA, AcaoDeTela } from './route-flags';
import { papeisAtuais, rotaLiberada, usaRoleGuard } from './role.guard';

/**
 * Diz se quem usa o app pode abrir uma tela, com a mesma decisao do roleGuard. Serve para nao oferecer um link que
 * cairia em /home sem explicacao; quem barra continua sendo o guard (e o backend).
 */
@Injectable({ providedIn: 'root' })
export class RotaAcessivelService {

  constructor(private router: Router, private auth: AuthService, private offline: OfflineContextService,
              private permissoes: PermissoesApiService) {}

  /** Chegou outra resposta de permissoes: o que `podeAbrir` disse antes pode ter mudado. */
  get mudou$(): Observable<void> {
    return this.permissoes.changes$;
  }

  /** Caminho sem rota conhecida conta como acessivel: aqui so se esconde o que o guard barraria com certeza. */
  podeAbrir(caminho: string): boolean {
    const partes = caminho.split(/[?#]/)[0].split('/').filter(p => p !== '');
    const rotas = this.acharRotas(this.router.config, partes)?.filter(usaRoleGuard) ?? [];
    if (rotas.length === 0) {
      return true;
    }
    const papeis = papeisAtuais(this.auth, this.offline);
    return rotas.every(rota => rotaLiberada(rota, papeis, this.permissoes));
  }

  /** Mostra o botao? Quem barra de fato e o backend. */
  podeFazer(acao: AcaoDeTela): boolean {
    return rotaLiberada(ACOES_DE_TELA[acao], papeisAtuais(this.auth, this.offline), this.permissoes);
  }

  /** A rota do caminho e as que a contem, na ordem em que o Router casa (a primeira que serve). */
  private acharRotas(rotas: Routes | undefined, partes: string[]): Route[] | null {
    for (const rota of rotas ?? []) {
      if (rota.path === '**' || rota.path === undefined || rota.redirectTo !== undefined) {
        continue;
      }
      const daRota = rota.path.split('/').filter(p => p !== '');
      if (daRota.length > partes.length || daRota.some((p, i) => !p.startsWith(':') && p !== partes[i])) {
        continue;
      }
      const resto = partes.slice(daRota.length);
      const filhas = this.acharRotas(rota.children, resto);
      if (filhas) {
        return [rota, ...filhas];
      }
      if (resto.length === 0) {
        return [rota];
      }
    }
    return null;
  }
}
