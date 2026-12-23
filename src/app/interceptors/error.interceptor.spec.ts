import { HttpContext, HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { throwError } from 'rxjs';
import { ErrorInterceptor, SCREEN_SHOWS_ERRORS } from './error.interceptor';

describe('ErrorInterceptor.getMsgError', () => {

  const interceptor = new ErrorInterceptor({} as any, {} as any);

  function erroBlob(texto: string, tipo = 'application/json'): HttpErrorResponse {
    return new HttpErrorResponse({ status: 400, error: new Blob([texto], { type: tipo }) });
  }

  it('shows the exchange refusal from the backend JSON body', async () => {
    for (const error of [{ mensagem: 'Cancele o boleto no banco.' }, { message: 'Cancele o boleto no banco.' }]) {
      expect(await interceptor.getMsgError(new HttpErrorResponse({ status: 409, error }))).toBe('Cancele o boleto no banco.');
    }
  });

  // Download (responseType blob) recebe o erro JSON do backend como Blob.
  it('erro JSON vindo como blob mostra so a mensagem', async () => {
    const msg = await interceptor.getMsgError(erroBlob('{"mensagem":"O lote aceita no maximo 200 notas"}'));
    expect(msg).toBe('O lote aceita no maximo 200 notas');
    expect(await interceptor.getMsgError(erroBlob('{"message":"Contrato ocupado"}'))).toBe('Contrato ocupado');
  });

  it('blob que nao e JSON mostra o texto como veio', async () => {
    expect(await interceptor.getMsgError(erroBlob('Bad Gateway', 'text/plain'))).toBe('Bad Gateway');
  });

  it('JSON sem mensagem mostra o texto', async () => {
    expect(await interceptor.getMsgError(erroBlob('{"erro":"x"}'))).toBe('{"erro":"x"}');
  });
});


describe('ErrorInterceptor 403', () => {
  it('shows backend JSON messages and falls back for empty responses', () => {
    const alert = jasmine.createSpyObj('alert', ['error']);
    const interceptor = new ErrorInterceptor(alert, {} as any);
    for (const [body, expected] of [[{ mensagem: 'Filial não autorizada' }, 'Filial não autorizada'],
      [{ message: 'Sem acesso' }, 'Sem acesso'], [{}, 'Acesso negado']]) {
      const handler = { handle: () => throwError(() => new HttpErrorResponse({ status: 403, error: body })) };
      interceptor.intercept({ context: { get: () => false } } as any, handler as any).subscribe({ error: () => {} });
      expect(alert.error).toHaveBeenCalledWith(expected);
    }
  });
});

describe('ErrorInterceptor - tela que mostra o próprio erro', () => {
  const contexto = new HttpContext().set(SCREEN_SHOWS_ERRORS, true);
  const responder = (status: number, error: any) => {
    const alert = jasmine.createSpyObj('alert', ['error']); const router = jasmine.createSpyObj('router', ['navigate']); const recebido = jasmine.createSpy('erro');
    new ErrorInterceptor(alert, router).intercept(new HttpRequest('POST', '/x', {}, { context: contexto }),
      { handle: () => throwError(() => new HttpErrorResponse({ status, error })) }).subscribe({ error: recebido });
    return { alert, router, recebido };
  };
  it('não abre o alerta global, e a tela recebe o erro', async () => {
    for (const status of [0, 400, 403, 409, 500, 504]) {
      const { alert, recebido } = responder(status, { mensagem: 'x' }); await Promise.resolve(); await Promise.resolve();
      expect(alert.error).not.toHaveBeenCalled(); expect(recebido).toHaveBeenCalledTimes(1);
    }
  });
  it('no 401 segue o caminho normal: alerta na sessão local, login na do SSO', async () => {
    const local = responder(401, { mensagem: 'Sessão expirada' }); await Promise.resolve(); await Promise.resolve();
    expect(local.alert.error).toHaveBeenCalledTimes(1); expect(local.router.navigate).not.toHaveBeenCalled();
    const anterior = (window as any).keycloak; (window as any).keycloak = {};
    try {
      const sso = responder(401, { mensagem: 'x' }); await Promise.resolve(); await Promise.resolve();
      expect(sso.router.navigate).toHaveBeenCalledOnceWith(['/login']); expect(sso.alert.error).not.toHaveBeenCalled(); expect(sso.recebido).toHaveBeenCalledTimes(1);
    } finally { if (anterior === undefined) delete (window as any).keycloak; else (window as any).keycloak = anterior; }
  });
});
