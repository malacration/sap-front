import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ConfigService } from '../../../core/services/config.service';
import { LayoutRelatorio, VisaoRelatorio } from './relatorio-colunas.model';

/** Colunas do relatorio escolhidas pelo usuario: /relatorios/{id}/visoes/minha. */
@Injectable({ providedIn: 'root' })
export class RelatorioVisoesService {
  constructor(private config: ConfigService, private http: HttpClient) {}

  private url(relatorioId: string): string {
    return `${this.config.getHost()}/relatorios/${encodeURIComponent(relatorioId)}/visoes/minha`;
  }

  get(relatorioId: string): Observable<VisaoRelatorio> {
    return this.http.get<VisaoRelatorio>(this.url(relatorioId));
  }

  /** O PUT responde o mesmo payload do GET (catalogo, layout gravado, salvo). */
  salvar(relatorioId: string, layout: LayoutRelatorio): Observable<VisaoRelatorio> {
    return this.http.put<VisaoRelatorio>(this.url(relatorioId), layout);
  }
}
