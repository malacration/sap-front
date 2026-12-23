import { CanDeactivateFn } from '@angular/router';

/** Tela que decide se a rota pode ser deixada (dialogo aberto com dados nao salvos pede confirmacao). */
export interface PodeSair {
  podeSair(): boolean | Promise<boolean>;
}

export const podeSairGuard: CanDeactivateFn<PodeSair> = (componente) => componente.podeSair?.() ?? true;
