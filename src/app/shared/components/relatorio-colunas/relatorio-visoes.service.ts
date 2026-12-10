import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ConfigService } from '../../../core/services/config.service';
import { LayoutRelatorio, VisaoDetalhe, VisaoRelatorio, VisaoResumo, Visibilidade } from './relatorio-colunas.model';

/**
 * Visualizacoes do relatorio, sempre sob /relatorios/{id}/visoes:
 * minha (a que vale para mim), lista, uma por code, criar, atualizar, excluir, copiar e definir a padrao.
 */
@Injectable({ providedIn: 'root' })
export class RelatorioVisoesService {
  constructor(private config: ConfigService, private http: HttpClient) {}

  private base(relatorioId: string): string {
    return `${this.config.getHost()}/relatorios/${encodeURIComponent(relatorioId)}/visoes`;
  }

  private url(relatorioId: string, code: string): string {
    return `${this.base(relatorioId)}/${encodeURIComponent(code)}`;
  }

  /** A visualizacao que vale para mim (padrao escolhida, ou o padrao do sistema), com o `aviso` se a minha deixou de valer. */
  get(relatorioId: string): Observable<VisaoRelatorio> {
    return this.http.get<VisaoRelatorio>(`${this.base(relatorioId)}/minha`);
  }

  /**
   * Colunas da minha padrao: se ela e minha, grava nela (sem checar versao); senao cria/usa a minha "Minha visualizacao" e a
   * torna padrao. Responde o mesmo payload do GET (catalogo, layout gravado, salvo, visao). NUNCA usar DELETE /minha para
   * "restaurar": ele EXCLUI a minha visualizacao.
   */
  salvar(relatorioId: string, layout: LayoutRelatorio): Observable<VisaoRelatorio> {
    return this.http.put<VisaoRelatorio>(`${this.base(relatorioId)}/minha`, layout);
  }

  /**
   * Minhas e as publicas dos outros. `truncada`: o backend cortou a lista de publicas (header X-Visoes-Truncada, que precisa
   * estar em Access-Control-Expose-Headers para o navegador deixar ler).
   */
  listar(relatorioId: string): Observable<{ visoes: VisaoResumo[]; truncada: boolean }> {
    return this.http
      .get<VisaoResumo[]>(this.base(relatorioId), { observe: 'response' })
      .pipe(map((r) => ({ visoes: r.body ?? [], truncada: r.headers.get('X-Visoes-Truncada') == 'true' })));
  }

  obter(relatorioId: string, code: string): Observable<VisaoDetalhe> {
    return this.http.get<VisaoDetalhe>(this.url(relatorioId, code));
  }

  criar(relatorioId: string, corpo: { nome: string; visibilidade: Visibilidade; layout: LayoutRelatorio }): Observable<VisaoDetalhe> {
    return this.http.post<VisaoDetalhe>(this.base(relatorioId), corpo);
  }

  /** `versao` e a que o usuario viu: 409 se alguem alterou depois. */
  atualizar(
    relatorioId: string,
    code: string,
    corpo: { versao: number; nome?: string; visibilidade?: Visibilidade; layout?: LayoutRelatorio }
  ): Observable<VisaoDetalhe> {
    return this.http.put<VisaoDetalhe>(this.url(relatorioId, code), corpo);
  }

  excluir(relatorioId: string, code: string): Observable<void> {
    return this.http.delete<void>(this.url(relatorioId, code));
  }

  /** Copia independente, que passa a ser minha. */
  copiar(relatorioId: string, code: string, nome: string): Observable<VisaoDetalhe> {
    return this.http.post<VisaoDetalhe>(`${this.url(relatorioId, code)}/copia`, { nome });
  }

  /** code = a visualizacao padrao do usuario; null volta ao padrao do sistema. Responde o mesmo corpo do GET /minha. */
  definirPadrao(relatorioId: string, code: string | null): Observable<VisaoRelatorio> {
    return this.http.put<VisaoRelatorio>(`${this.base(relatorioId)}/padrao`, { visao: code });
  }
}
