import { Injectable } from '@angular/core';

/** `rascunho`: dados digitados que se perdem ao recarregar. `enviando`: ha um envio em curso. */
export type SituacaoRascunho = 'rascunho' | 'enviando' | null;

/** As telas dizem aqui se recarregar a pagina perderia algo; quem oferece recarregar pergunta antes. */
@Injectable({ providedIn: 'root' })
export class RascunhosAbertosService {
  private telas = new Set<() => SituacaoRascunho>();
  /** A pessoa ja aceitou perder o rascunho: o navegador nao precisa perguntar de novo. */
  descartados = false;

  /** Devolve a funcao que retira a tela, para chamar ao sair dela. */
  vigiar(situacao: () => SituacaoRascunho): () => void {
    this.telas.add(situacao);
    return () => this.telas.delete(situacao);
  }

  get situacao(): SituacaoRascunho {
    const situacoes = [...this.telas].map(it => it());
    return situacoes.find(it => it === 'enviando') ?? situacoes.find(it => it === 'rascunho') ?? null;
  }
}
