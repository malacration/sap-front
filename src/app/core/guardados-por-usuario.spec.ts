import { apagarGuardadosVencidos, chaveGuardada, guardadasCom, usuarioDoToken } from './guardados-por-usuario';

describe('guardados por usuario', () => {
  const entrar = (corpo: any) => localStorage.setItem('token', `x.${btoa(unescape(encodeURIComponent(JSON.stringify(corpo)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}.y`);
  const KC = { iss: 'https://sso/realms/r', name: 'João ÿþ>>>???' };
  beforeEach(() => localStorage.clear()); afterEach(() => localStorage.clear());

  it('o usuario do Keycloak e o mesmo depois de renovar o token; no token interno valem origin e jti', () => {
    entrar({ ...KC, sub: 'u-1', jti: 'a' }); const antes = usuarioDoToken();
    entrar({ ...KC, sub: 'u-1', jti: 'b' }); expect(usuarioDoToken()).toBe(antes); expect(antes).toBe('u-1');
    entrar({ ...KC, sap_code: 10, jti: 'c' }); expect(usuarioDoToken()).toBe('10');
    entrar({ jti: '7', sub: 'Maria' }); expect(usuarioDoToken()).toBe('7');
    const donos = ['SalePerson', 'EmployeesInfo'].map(origin => { entrar({ jti: '7', sub: 'Maria', origin }); return usuarioDoToken(); });
    expect(donos).toEqual(['SalePerson:7', 'EmployeesInfo:7']);
    expect(chaveGuardada(donos[0], 'x')).not.toBe(chaveGuardada(donos[1], 'x'));
    entrar(KC); expect(usuarioDoToken()).toBeNull();
    localStorage.setItem('token', 'lixo'); expect(usuarioDoToken()).toBeNull();
    localStorage.removeItem('token'); expect(usuarioDoToken()).toBeNull();
  });

  it('ao abrir saem as vencidas de qualquer usuario e as sem dono; o resto fica, com ou sem sessao', () => {
    const agora = Date.now(); spyOn(Date, 'now').and.returnValue(agora); const dia = 24 * 3600 * 1000;
    const com = (usuario: string, nome: string, em: number) => { const k = chaveGuardada(usuario, nome); localStorage.setItem(k, JSON.stringify({ chave: 'k', em })); return k; };
    const ficam = [com('1', 'retirada:5', agora), com('2', 'emissao-adiantamentos:2', agora - dia + 1),
      // gravada, a devolucao fica marcada no SAP: a chave nao vence
      com('1', 'devolucao-entrega:1:3', agora - 40 * dia)];
    for (const nome of ['retirada:6', 'emissao-adiantamentos:6']) { com('1', nome, agora - dia); com('2', nome, agora - 2 * dia); }
    for (const k of ['retirada:5', 'devolucao-entrega:1:2', 'emissao-adiantamentos:5']) localStorage.setItem(k, JSON.stringify({ em: agora }));
    const ilegivel = chaveGuardada('1', 'emissao-adiantamentos:7'); localStorage.setItem(ilegivel, ''); localStorage.setItem('auth_config_cache', '{"em":1}');
    apagarGuardadosVencidos();
    expect(Object.keys(localStorage).sort()).toEqual([...ficam, ilegivel, 'auth_config_cache'].sort());
  });

  it('devolucao guardada sem a chave sai, de qualquer usuario; com a chave ou ilegivel fica', () => {
    const guardar = (nome: string, valor: string) => { const k = chaveGuardada('2', nome); localStorage.setItem(k, valor); return k; };
    guardar('devolucao-entrega:1:1', JSON.stringify({ em: Date.now(), incerto: true }));
    const ficam = [guardar('devolucao-entrega:1:2', JSON.stringify({ em: 1, chave: 'k' })), guardar('devolucao-entrega:1:3', '{')];
    apagarGuardadosVencidos();
    expect(Object.keys(localStorage).filter(it => it.includes('devolucao-entrega')).sort()).toEqual(ficam.sort());
  });

  it('do envio incerto que venceu sobra so a data, para o aviso; o de um mes atras sai', () => {
    const dia = 24 * 3600 * 1000; const agora = Date.now(); spyOn(Date, 'now').and.returnValue(agora);
    const guardar = (nome: string, em: number) => localStorage.setItem(chaveGuardada('1', nome), JSON.stringify({ em, incerto: true, chave: 'k', itens: [1] }));
    guardar('retirada:5:a', agora - dia); guardar('retirada:5:b', agora - 30 * dia); guardar('retirada:5:c', agora); guardar('retirada:55:d', agora);
    apagarGuardadosVencidos(); apagarGuardadosVencidos();
    expect(guardadasCom<any>('1', 'retirada:5:').map(it => it.valor)).toEqual([{ em: agora - dia, incerto: true }, { em: agora, incerto: true, chave: 'k', itens: [1] }]);
  });
});
