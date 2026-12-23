import { mensagemErroVendaFutura } from './mensagem-erro';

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
