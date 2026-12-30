import { defer, of, Subject, throwError } from 'rxjs';
import { FileUploadComponent } from '../../../shared/components/file-upload/file-upload.component';
import { CadastroComponent } from './cadastro.component';

describe('CadastroComponent - envio com a chave de uso único', () => {
  function criar(arquivos: string[], attachment: (hash: string, arquivo: string) => any = () => of({}), salvar: () => any = () => of({})) {
    const chamadas: string[] = [];
    const servico = {
      // como no HttpClient, o pedido so sai na inscricao
      attachment: (hash: string, arquivo: string) => defer(() => { chamadas.push(arquivo); return attachment(hash, arquivo); }),
      save: jasmine.createSpy('save').and.callFake(() => defer(() => { chamadas.push('save'); return salvar(); })),
    };
    // a resposta do aviso fecharia a janela do teste
    const alerta = { info: jasmine.createSpy('info').and.returnValue(new Promise(() => undefined)), error: jasmine.createSpy('error'), atencao: jasmine.createSpy('atencao') };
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

  it('anexo que falha: nada é salvo, o botão volta e a nova tentativa pula o que já subiu', () => {
    let falhar = true;
    const { c, servico, alerta, chamadas } = criar(['a', 'b'], (_hash, arquivo) => arquivo === 'b' && falhar ? throwError(() => ({ status: 500 })) : of({}));
    const pn = c.pn;
    c.onSubmit();
    expect(servico.save).not.toHaveBeenCalled(); expect(alerta.info).not.toHaveBeenCalled();
    expect(c.loading).toBeFalse(); expect(c.finalizado).toBeFalse(); expect(c.pn).toBe(pn); expect(c.files).toEqual(['a', 'b']);
    expect(alerta.error.calls.mostRecent().args[0]).toContain('enviar um dos anexos');
    falhar = false; chamadas.length = 0; c.onSubmit();
    expect(chamadas).toEqual(['b', 'save']); expect(alerta.info).toHaveBeenCalledTimes(1); expect(c.finalizado).toBeTrue();
  });

  it('arquivo escolhido sem Confirmar também sobe; Confirmar sem arquivo não inclui nada', () => {
    const { c, chamadas } = criar([]);
    const campo = new FileUploadComponent(); campo.filesOutput.subscribe(it => c.getFiles(it)); c.anexos = campo;
    campo.getNewFile(); expect(campo.files).toEqual([]);
    const arquivo = new File(['x'], 'rg.pdf'); campo.selectFile({ target: { files: [arquivo] } });
    c.onSubmit(); expect(chamadas).toEqual([arquivo, 'save'] as any);
    campo.selectFile({ target: { files: [arquivo] } }); campo.selectFile({ target: { files: [] } });
    campo.incluirEscolhido(); expect(campo.files.length).toBe(1);
  });

  it('save recusado: mostra o motivo, solta o botão e não reenvia anexos', () => {
    const { c, alerta, chamadas } = criar(['a'], undefined, () => throwError(() => ({ status: 403, error: { message: 'Motivo do servidor.' } })));
    c.onSubmit(); expect(c.loading).toBeFalse();
    expect(alerta.error.calls.mostRecent().args[0]).toMatch(/salvar o cadastro[^]*Motivo do servidor\./);
    c.onSubmit(); expect(chamadas).toEqual(['a', 'save', 'save']);
  });

  it('link que já não vale: diz que nada foi salvo', () => {
    const { c, servico, alerta } = criar(['a'], () => throwError(() => ({ status: 404 })));
    c.onSubmit(); expect(alerta.atencao.calls.mostRecent().args[0]).toContain('o cadastro não foi salvo');
    expect(c.loading).toBeFalse(); expect(servico.save).not.toHaveBeenCalled();
  });

  it('save sem resposta e depois 404: avisa que ele provavelmente gravou', () => {
    const respostas = [{ status: 504 }, { status: 404, error: { message: 'link inválido' } }];
    const { c, alerta } = criar([], undefined, () => throwError(() => respostas.shift()));
    c.onSubmit(); expect(alerta.atencao.calls.mostRecent().args[0]).toContain('Não foi possível confirmar'); expect(c.loading).toBeFalse();
    c.onSubmit(); expect(alerta.atencao.calls.mostRecent().args[0]).toContain('provavelmente foi atualizado'); expect(alerta.error).not.toHaveBeenCalled();
  });
});
