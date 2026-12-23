import { apagarGuardadosDeOutros, chaveGuardada, usuarioDoToken } from './guardados-por-usuario';

describe('guardados por usuario', () => {
  const entrar = (corpo: any) => localStorage.setItem('token', `x.${btoa(unescape(encodeURIComponent(JSON.stringify(corpo)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}.y`);
  const KC = { iss: 'https://sso/realms/r', name: 'João ÿþ>>>???' };
  beforeEach(() => localStorage.clear()); afterEach(() => localStorage.clear());

  it('o usuario do Keycloak e o mesmo depois de renovar o token; no token interno vale o jti', () => {
    entrar({ ...KC, sub: 'u-1', jti: 'a' }); const antes = usuarioDoToken();
    entrar({ ...KC, sub: 'u-1', jti: 'b' }); expect(usuarioDoToken()).toBe(antes); expect(antes).toBe('u-1');
    entrar({ ...KC, sap_code: 10, jti: 'c' }); expect(usuarioDoToken()).toBe('10');
    entrar({ jti: '7', sub: 'Maria' }); expect(usuarioDoToken()).toBe('7');
    entrar(KC); expect(usuarioDoToken()).toBeNull();
    localStorage.setItem('token', 'lixo'); expect(usuarioDoToken()).toBeNull();
    localStorage.removeItem('token'); expect(usuarioDoToken()).toBeNull();
  });

  it('ao entrar ficam as entradas do proprio usuario e o que nao e da venda futura', () => {
    const minha = chaveGuardada('1', 'retirada:5'); const outras = [chaveGuardada('12', 'retirada:5'), chaveGuardada('1:x', 'retirada:5'), chaveGuardada(null, 'retirada:5')];
    const antigas = ['retirada:5', 'devolucao-entrega:1:2', 'emissao-adiantamentos:5'];
    for (const k of [minha, ...outras, ...antigas, 'auth_config_cache']) localStorage.setItem(k, 'v');
    apagarGuardadosDeOutros(); expect(localStorage.length).toBe(8); // sem sessao nao se sabe quem entrou
    entrar({ jti: '1' }); apagarGuardadosDeOutros();
    expect(Object.keys(localStorage).sort()).toEqual(['auth_config_cache', 'token', minha].sort());
  });
});
