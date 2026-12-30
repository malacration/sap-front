import { HttpContext, HttpErrorResponse, HttpRequest } from '@angular/common/http';
import { Observable, Subject, throwError } from 'rxjs';
import { ErrorInterceptor, SCREEN_SHOWS_ERRORS, SILENT_ERRORS } from './error.interceptor';

describe('ErrorInterceptor.getMsgError', () => {

  const interceptor = new ErrorInterceptor({} as any, {} as any, { isTokenDeCliente: () => false } as any, {} as any);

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
    const interceptor = new ErrorInterceptor(alert, {} as any, { isTokenDeCliente: () => false } as any, {} as any);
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
    new ErrorInterceptor(alert, router, { isTokenDeCliente: () => false } as any, {} as any).intercept(new HttpRequest('POST', '/x', {}, { context: contexto }),
      { handle: () => throwError(() => new HttpErrorResponse({ status, error })) }).subscribe({ error: recebido });
    return { alert, router, recebido };
  };
  it('não abre o alerta global, e a tela recebe o erro', async () => {
    for (const status of [0, 400, 403, 409, 500, 504]) {
      const { alert, recebido } = responder(status, { mensagem: 'x' }); await Promise.resolve(); await Promise.resolve();
      expect(alert.error).not.toHaveBeenCalled(); expect(recebido).toHaveBeenCalledTimes(1);
    }
  });
});

describe('ErrorInterceptor - sessão expirada', () => {
  const HOST = 'http://back';
  let keycloakAnterior: any;
  beforeEach(() => { keycloakAnterior = (window as any).keycloak; delete (window as any).keycloak; sessionStorage.removeItem('sessao_expirada'); });
  afterEach(() => { if (keycloakAnterior === undefined) delete (window as any).keycloak; else (window as any).keycloak = keycloakAnterior; sessionStorage.removeItem('sessao_expirada'); });

  function criar(url: string, { sso = false, cliente = false } = {}) {
    if (sso) (window as any).keycloak = {};
    const alert = jasmine.createSpyObj('alert', ['error', 'atencao']); const router = { url, navigate: jasmine.createSpy('navigate').and.resolveTo(true) };
    const auth = { isTokenDeCliente: () => cliente, descartarSessao: jasmine.createSpy('descartarSessao').and.callFake(() => { cliente = false; }) };
    const interceptor = new ErrorInterceptor(alert, router as any, auth as any, { getHost: () => HOST } as any);
    const recebido = jasmine.createSpy('erro');
    const chamar = (caminho = `${HOST}/x`, status = 401, contexto = new HttpContext(), resposta?: Observable<any>) => interceptor.intercept(new HttpRequest('GET', caminho, { context: contexto }),
      { handle: () => resposta ?? throwError(() => new HttpErrorResponse({ status, error: { mensagem: 'x' } })) }).subscribe({ error: recebido });
    return { alert, router, auth, recebido, chamar };
  }
  const voltaPara = (returnUrl: string) => [['/login'], { queryParams: { returnUrl } }];

  for (const sso of [true, false]) {
    it(`${sso ? 'SSO' : 'login interno'}: vai ao login uma vez só e guarda a tela, com a query`, async () => {
      const t = criar('/venda/contrato/7?aba=entregas', { sso });
      t.chamar(); t.chamar(`${HOST}/y`, 401, new HttpContext().set(SCREEN_SHOWS_ERRORS, true));
      expect(t.router.navigate.calls.allArgs()).toEqual([voltaPara('/venda/contrato/7?aba=entregas')] as any);
      expect(t.recebido).toHaveBeenCalledTimes(2); await Promise.resolve(); expect(t.alert.error).not.toHaveBeenCalled();
      expect(t.alert.atencao).toHaveBeenCalledTimes(sso ? 0 : 1); if (!sso) expect(t.auth.descartarSessao).toHaveBeenCalled();
    });
  }

  it('leaves the current session and screen alone when a detached request receives a 401', () => {
    const t = criar('/outro-contrato');
    const resposta = new Subject();
    const contexto = new HttpContext().set(SCREEN_SHOWS_ERRORS, true);
    t.chamar(undefined, undefined, contexto, resposta);
    contexto.set(SILENT_ERRORS, true);
    const erro = new HttpErrorResponse({ status: 401 });
    resposta.error(erro);
    expect(t.recebido).toHaveBeenCalledOnceWith(erro);
    expect(t.router.navigate).not.toHaveBeenCalled();
    expect(t.auth.descartarSessao).not.toHaveBeenCalled();
    expect(t.alert.atencao).not.toHaveBeenCalled();
  });

  it('a mesma tela recusada logo depois do login não volta em círculo', () => {
    criar('/a', { sso: true }).chamar();
    const de_novo = criar('/a', { sso: true }); de_novo.chamar(); expect(de_novo.router.navigate).toHaveBeenCalledOnceWith(['/login'], {});
    const outra = criar('/b', { sso: true }); outra.chamar(); expect(outra.router.navigate.calls.allArgs()).toEqual([voltaPara('/b')] as any);
  });

  it('403 não é sessão expirada, nem o 401 da senha errada, de uma página pública ou de outro serviço com login interno', async () => {
    for (const [url, caminho, status] of [['/a', `${HOST}/x`, 403], ['/login', `${HOST}/logar`, 401], ['/faturas', `${HOST}/otp/login`, 401],
      ['/cadastro/abc', `${HOST}/x`, 401], ['/pix-link?d=1', `${HOST}/x`, 401], ['/a', 'http://relatorios/x', 401]] as [string, string, number][]) {
      const t = criar(url); t.chamar(caminho, status); await Promise.resolve(); await Promise.resolve();
      expect(t.router.navigate).withContext(url + caminho).not.toHaveBeenCalled(); expect(t.alert.error).withContext(url + caminho).toHaveBeenCalledTimes(1);
    }
    const cadastros = criar('/cadastros/regiao'); cadastros.chamar(); expect(cadastros.router.navigate).toHaveBeenCalled();
  });

  it('cliente das faturas volta a se identificar, sem cair no login dos funcionários', () => {
    const t = criar('/faturas', { sso: true, cliente: true });
    const juntas = [new Subject<any>(), new Subject<any>()]; juntas.forEach(r => t.chamar(undefined, undefined, undefined, r));
    juntas.forEach(r => r.error(new HttpErrorResponse({ status: 401 })));
    expect(t.auth.descartarSessao).toHaveBeenCalled(); expect(t.router.navigate).toHaveBeenCalledOnceWith(['/faturas']);
    expect(t.alert.atencao.calls.mostRecent().args[0]).toContain('CPF ou CNPJ');
  });

  it('já no login não navega de novo', () => {
    const t = criar('/login?returnUrl=%2Fa', { sso: true }); t.chamar(); expect(t.router.navigate).not.toHaveBeenCalled();
  });
});
