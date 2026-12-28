import { of, Subject } from 'rxjs';
import { FaturasComponent } from './faturas.component';

describe('FaturasComponent - quem já entrou no sistema', () => {
  function abrir(cliente: boolean) {
    const loginChange$ = new Subject<void>(); const auth = { isCliente: () => cliente, loginChange$ };
    const bp = { getByCurrentUser: jasmine.createSpy('getByCurrentUser').and.returnValue(of({ CardCode: 'C1' })) };
    const c = new FaturasComponent({ getFaturas: () => of({ content: [] }) } as any, null, { commercial_phone: '' } as any, null, auth as any, bp as any);
    c.ngOnInit(); return { c, bp, auth, loginChange$ };
  }
  it('funcionário: não busca um cliente com o código do login dele', () => {
    const { c, bp } = abrir(false);
    expect(bp.getByCurrentUser).not.toHaveBeenCalled(); expect(c.clienteSelecionado).toBeUndefined();
  });
  it('cliente: abre as faturas dele e, se a sessão acaba, volta a pedir o CPF ou CNPJ', () => {
    const { c, auth, loginChange$ } = abrir(true); expect(c.clienteSelecionado.CardCode).toBe('C1');
    auth.isCliente = () => false; loginChange$.next(); expect(c.clienteSelecionado).toBeUndefined();
    c.ngOnDestroy(); expect(loginChange$.observed).toBeFalse();
  });
});
