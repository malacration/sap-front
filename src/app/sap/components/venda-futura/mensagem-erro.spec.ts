import { SCREEN_SHOWS_ERRORS } from '../../../interceptors/error.interceptor';
import { AdiantamentoContratoService } from '../../service/adiantamento-contrato.service';
import { avisarFalhaNoEnvio, mensagemErroVendaFutura } from './mensagem-erro';

describe('mensagemErroVendaFutura', () => {
  const texto = (error: any) => mensagemErroVendaFutura({ status: 400, error }, 'padrão');

  it('lê as duas chaves que o servidor usa, mesmo com uma delas vazia', () => {
    expect(texto({ mensagem: 'Sem permissão' })).toBe('Sem permissão');
    expect(texto({ message: 'Quantidade inválida' })).toBe('Quantidade inválida');
    expect(texto({ mensagem: '', message: 'Quantidade inválida' })).toBe('Quantidade inválida');
  });

  it('sem texto ou com texto técnico usa o padrão', () => {
    for (const error of [null, {}, { message: ' ' }, { mensagem: { x: 1 } }, { message: 'java.lang.IllegalStateException' }]) expect(texto(error)).toBe('padrão');
  });
});

describe('avisarFalhaNoEnvio', () => {
  it('401 é do interceptor; recusa sem texto usa o da tela; os pedidos e a consulta da operação não abrem o alerta global', () => {
    const alerta = { atencao: jasmine.createSpy('atencao') };
    expect(avisarFalhaNoEnvio(alerta, { status: 401, error: { mensagem: 'x' } }, 'Recusado.')).toBeFalse(); expect(alerta.atencao).not.toHaveBeenCalled();
    avisarFalhaNoEnvio(alerta, { status: 409 }, 'Recusado.'); expect(alerta.atencao).toHaveBeenCalledOnceWith('Recusado.');
    const http = { post: jasmine.createSpy('post'), get: jasmine.createSpy('get') };
    const s = new AdiantamentoContratoService({ getHost: () => '' } as any, http as any);
    s.vincular(1, {} as any); s.devolver(1, 2); s.equalizar(1); s.operacao(1, 'a');
    const opcoes = [...http.post.calls.allArgs().map(a => a[2]), http.get.calls.mostRecent().args[1]];
    expect(opcoes.map(o => o.context.get(SCREEN_SHOWS_ERRORS))).toEqual([true, true, true, true]);
  });
});
