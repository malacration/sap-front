import { CanDeactivateFn } from '@angular/router';

/** Tela que decide se a rota pode ser deixada (dialogo aberto com dados nao salvos pede confirmacao). */
export interface PodeSair {
  /** `destino`: a URL para onde se vai, ex. '/login' quando a sessao acabou. */
  podeSair(destino?: string): boolean | Promise<boolean>;
}

export const podeSairGuard: CanDeactivateFn<PodeSair> = (componente, _rota, _atual, proximo) =>
  componente.podeSair?.(proximo?.url) ?? true;
