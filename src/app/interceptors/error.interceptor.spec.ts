import { HttpErrorResponse } from '@angular/common/http';
import { throwError } from 'rxjs';
import { ErrorInterceptor } from './error.interceptor';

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
