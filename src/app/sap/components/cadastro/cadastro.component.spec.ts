import { defer, of, Subject, throwError } from 'rxjs';
import { CadastroComponent } from './cadastro.component';

describe('CadastroComponent - envio com a chave de uso único', () => {
  function criar(arquivos: string[], attachment: (hash: string, arquivo: string) => any = () => of({})) {
    const chamadas: string[] = [];
    const servico = {
      // como no HttpClient, o pedido so sai na inscricao
      attachment: (hash: string, arquivo: string) => defer(() => { chamadas.push(arquivo); return attachment(hash, arquivo); }),
      save: jasmine.createSpy('save').and.callFake(() => defer(() => { chamadas.push('save'); return of({}); })),
    };
    // a resposta do aviso fecharia a janela do teste
    const alerta = { info: jasmine.createSpy('info').and.returnValue(new Promise(() => undefined)) };
    const c = new CadastroComponent(servico as any, alerta as any, {} as any, {} as any);
    c.hash = 'chave'; c.getFiles(arquivos);
    return { c, servico, alerta, chamadas };
  }

  for (const arquivos of [[], ['a'], ['a', 'b', 'c']]) {
    it(`${arquivos.length} anexo(s): sobe todos e salva uma vez só, no fim`, () => {
      const { c, servico, alerta, chamadas } = criar(arquivos);
      c.onSubmit();
      expect(chamadas).toEqual([...arquivos, 'save']);
      expect(servico.save).toHaveBeenCalledOnceWith('chave', c.pn); expect(alerta.info).toHaveBeenCalledTimes(1);
    });
  }

  it('espera cada anexo terminar antes do próximo e de salvar', () => {
    const respostas: Subject<any>[] = []; const { c, chamadas } = criar(['a', 'b'], () => { const r = new Subject<any>(); respostas.push(r); return r; });
    c.onSubmit(); expect(chamadas).toEqual(['a']);
    respostas[0].next({}); respostas[0].complete(); expect(chamadas).toEqual(['a', 'b']);
    respostas[1].next({}); expect(chamadas).toEqual(['a', 'b']); respostas[1].complete(); expect(chamadas).toEqual(['a', 'b', 'save']);
  });

  it('anexo que falha não gasta a chave: nada é salvo', () => {
    // o componente deixa o erro para o interceptor; aqui ele so nao pode virar um save
    const { c, servico, alerta } = criar(['a', 'b'], (_hash, arquivo) => arquivo === 'a' ? of({}) : throwError(() => ({ status: 500 })));
    jasmine.clock().install();
    try { c.onSubmit(); expect(() => jasmine.clock().tick(1)).toThrow(); } finally { jasmine.clock().uninstall(); }
    expect(servico.save).not.toHaveBeenCalled(); expect(alerta.info).not.toHaveBeenCalled();
  });
});
