import { Injectable } from '@angular/core';
import { HttpInterceptor, HttpHandler, HttpRequest, HttpEvent, HttpErrorResponse, HttpContextToken } from '@angular/common/http';
import { EMPTY, Observable, firstValueFrom, of, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { Router } from '@angular/router';
import { AlertService } from '../shared/service/alert.service';
import { clearTokens, isKeycloakSession } from '../core/keycloak';
import { AuthService } from '../shared/service/auth.service';
import { ConfigService } from '../core/services/config.service';

/** Nestas o 401 e a senha ou o codigo errado, e nao a sessao. */
const ENTRADA = /\/(logar|otp\/login|change-password)$/;
/** Paginas abertas por link, sem login: sair delas perderia o que o cliente digitou. */
const PAGINA_PUBLICA = /^\/(cadastro|pix-link)(?=[/?#]|$)/;
const ULTIMA_VOLTA = 'sessao_expirada';
const INTERVALO_MINIMO_MS = 60 * 1000;

/**
 * Requisicao de fundo que trata o proprio erro: sem modal e sem ir para o login no 401. Ex.: a consulta de
 * permissoes do menu, que sem resposta so volta a usar o "role:" das rotas.
 */
export const SILENT_ERRORS = new HttpContextToken<boolean>(() => false);

/** A tela mostra o proprio erro, sem o alerta global por cima. O 401 segue o caminho normal (login), e a tela o ignora. */
export const SCREEN_SHOWS_ERRORS = new HttpContextToken<boolean>(() => false);

@Injectable()
export class ErrorInterceptor implements HttpInterceptor {
  private saindo = false;

  constructor(private alertService : AlertService, private router : Router, private auth : AuthService, private config : ConfigService) {}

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

    // lido na saida: quando varias chamadas falham juntas, a primeira ja descartou o token
    const deCliente = this.auth.isTokenDeCliente();
    return next.handle(req).pipe(
      catchError((error: HttpErrorResponse) => {
        if (error.status === 401 && this.sessaoAcabou(req, deCliente)) {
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

  /** Trata o 401 que quer dizer sessao expirada; false = e outra coisa, e segue o alerta normal. */
  private sessaoAcabou(req: HttpRequest<unknown>, deCliente: boolean): boolean {
    const url = this.router.url ?? '';
    if (ENTRADA.test(req.url.split('?')[0]) || PAGINA_PUBLICA.test(url)) return false;
    if (deCliente) {
      if (!this.auth.isTokenDeCliente()) return true; // outra chamada ja tratou
      // o cliente entra por codigo na tela de faturas; o login e dos funcionarios
      this.auth.descartarSessao();
      this.alertService.atencao('Sua sessão expirou. Informe o CPF ou CNPJ de novo para continuar.', 'Sessão expirada');
      this.router.navigate(['/faturas']);
      return true;
    }
    // Sessao do SSO acabou (refresh token expirado/revogado): sem token
    // valido nao ha o que renovar, entao devolve o usuario ao login — que
    // em modo Keycloak redireciona sozinho para a tela do KC.
    if (isKeycloakSession()) {
      clearTokens();
    } else if (req.url.startsWith(this.config.getHost())) {
      // Outro servico (relatorios) pode recusar o token interno com a sessao ainda valida: so o back decide.
      this.auth.descartarSessao();
      if (!this.saindo && !url.startsWith('/login'))
        this.alertService.atencao('Sua sessão expirou. Entre de novo para continuar.', 'Sessão expirada');
    } else {
      return false;
    }
    this.irParaLogin(url);
    return true;
  }

  /** Volta para a mesma tela depois do login. Varias chamadas recebem o 401 juntas: so a primeira navega. */
  private irParaLogin(url: string): void {
    if (this.saindo || url.startsWith('/login')) return;
    this.saindo = true;
    const voltar = url !== '' && url !== '/' && !this.acabouDeVoltar(url);
    Promise.resolve(this.router.navigate(['/login'], voltar ? { queryParams: { returnUrl: url } } : {}))
      .finally(() => this.saindo = false);
  }

  /** A mesma tela recebeu 401 logo depois de um login: voltar a ela de novo ficaria em circulo com o SSO. */
  private acabouDeVoltar(url: string): boolean {
    try {
      const ultima = JSON.parse(sessionStorage.getItem(ULTIMA_VOLTA) ?? 'null');
      sessionStorage.setItem(ULTIMA_VOLTA, JSON.stringify({ url, em: Date.now() }));
      return ultima?.url === url && Date.now() - ultima.em < INTERVALO_MINIMO_MS;
    } catch {
      return true;
    }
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