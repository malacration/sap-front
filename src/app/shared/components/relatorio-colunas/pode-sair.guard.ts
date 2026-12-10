import { CanDeactivateFn } from '@angular/router';

/** Tela que abre o modal de colunas e decide se a rota pode ser deixada (modal aberto com alteracoes pede confirmacao). */
export interface PodeSair {
  podeSair(): boolean | Promise<boolean>;
}

export const podeSairGuard: CanDeactivateFn<PodeSair> = (componente) => componente.podeSair?.() ?? true;
