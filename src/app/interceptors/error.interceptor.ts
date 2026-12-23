import { Injectable } from '@angular/core';
import { HttpInterceptor, HttpHandler, HttpRequest, HttpEvent, HttpErrorResponse, HttpContextToken } from '@angular/common/http';
import { EMPTY, Observable, firstValueFrom, of, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Router } from '@angular/router';
import { AlertService } from '../shared/service/alert.service';
import { clearTokens, isKeycloakSession } from '../core/keycloak';

/**
 * Requisicao de fundo que trata o proprio erro: sem modal e sem ir para o login no 401. Ex.: a consulta de
 * permissoes do menu, que sem resposta so volta a usar o "role:" das rotas.
 */
export const SILENT_ERRORS = new HttpContextToken<boolean>(() => false);

/** A tela mostra o proprio erro, sem o alerta global por cima. O 401 segue o caminho normal (login), e a tela o ignora. */
export const SCREEN_SHOWS_ERRORS = new HttpContextToken<boolean>(() => false);

@Injectable()
export class ErrorInterceptor implements HttpInterceptor {
  constructor(private alertService : AlertService, private router : Router) {}

  blobToString(b) {
    var u, x;
    u = URL.createObjectURL(b);
    x = new XMLHttpRequest();
    x.open('GET', u, false); // although sync, you're not fetching over internet
    x.send();
    URL.revokeObjectURL(u);
    return x.responseText;
  }


  intercept(req: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    if (req.context.get(SILENT_ERRORS)) {
      return next.handle(req);
    }

    return next.handle(req).pipe(
      catchError((error: HttpErrorResponse) => {
        // Sessao do SSO acabou (refresh token expirado/revogado): sem token
        // valido nao ha o que renovar, entao devolve o usuario ao login — que
        // em modo Keycloak redireciona sozinho para a tela do KC.
        if (error.status === 401 && isKeycloakSession()) {
          clearTokens();
          this.router.navigate(['/login']);
          return throwError(error);
        }
        if (error.status !== 401 && req.context.get(SCREEN_SHOWS_ERRORS)) {
          return throwError(error);
        }
        if (error.status === 403) {
          const corpo = error.error;
          const mensagem = typeof corpo === 'string' ? corpo : corpo?.mensagem ?? corpo?.message;
          const msg = typeof mensagem === 'string' && mensagem.trim() ? mensagem : 'Acesso negado';
          this.alertService.error(msg);
        } else if (error.status != 200 && error.error) {
          let titulo = "Erro"
          if(error.error.traceId)
            titulo = "Erro - "+error.error.traceId

          this.getMsgError(error).then(
            it => this.alertService.error(it,titulo)
          );
        }
        return throwError(error);
      })
    );
  }

  getMsgError(error: HttpErrorResponse) : Promise<string>{    
    if(typeof error.error === 'string')
      return firstValueFrom(of(error.error.toString()))
    if(error.error instanceof Blob)
      // Download (responseType blob) recebe o erro JSON do backend como Blob: sem isso o alerta
      // mostrava o JSON cru ({"mensagem":...}) em vez da mensagem.
      return error.error.text().then(texto => {
        try {
          const corpo = JSON.parse(texto)
          const mensagem = corpo?.mensagem ?? corpo?.message
          if (typeof mensagem === 'string')
            return mensagem
        } catch {
          // nao era JSON: mostra o texto como veio
        }
        return texto
      })
    if(error.error.mensagem && typeof error.error.mensagem === 'string')
      return firstValueFrom(of(error.error.mensagem))
    if(error.error.mensagem)
      return firstValueFrom(of(error.error.mensagem))
    if(typeof error.error.message === 'string' && error.error.message.trim())
      return firstValueFrom(of(error.error.message))
    if(error.message)
      return firstValueFrom(of(error.message))

  }
}