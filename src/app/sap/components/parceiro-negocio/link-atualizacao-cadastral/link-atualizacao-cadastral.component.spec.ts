import { of, throwError } from 'rxjs';
import { LinkAtualizacaoCadastralComponent } from './link-atualizacao-cadastral.component';

describe('LinkAtualizacaoCadastralComponent', () => {
  const LINK = { cardCode: 'C1', cardName: 'CLIENTE DE TESTE', link: 'https://exemplo/cadastro/abc', avisado: true };
  function criar(resposta: any = of(LINK), isConfirmed = true) {
    const service = { gerarLinkAtualizacao: jasmine.createSpy('gerar').and.returnValue(resposta) };
    const alerta = { confirm: jasmine.createSpy('confirm').and.resolveTo({ isConfirmed }), atencao: jasmine.createSpy('atencao') };
    const c = new LinkAtualizacaoCadastralComponent(service as any, alerta as any, { podeFazer: () => true } as any,
      { onDestroy: () => () => undefined } as any);
    c.cliente = { CardCode: 'C1', CardName: 'CLIENTE DE TESTE' } as any;
    c.modalLink = { openModal: jasmine.createSpy('openModal') } as any;
    return { c, service, alerta };
  }

  it('só gera depois da confirmação, que avisa do link anterior, do e-mail e do Telegram', async () => {
    const { c, service, alerta } = criar(of(LINK), false);
    expect(service.gerarLinkAtualizacao).not.toHaveBeenCalled();
    await c.gerar();
    expect(alerta.confirm.calls.mostRecent().args[0]).toMatch(/O link anterior deixará de funcionar[^]*e-mail[^]*Telegram/);
    expect(service.gerarLinkAtualizacao).not.toHaveBeenCalled(); expect(c.gerando).toBeFalse();
  });

  it('mostra o link gerado; clique repetido enquanto confirma não gera outro', async () => {
    const { c, service } = criar();
    await Promise.all([c.gerar(), c.gerar()]);
    expect(service.gerarLinkAtualizacao).toHaveBeenCalledOnceWith('C1');
    expect(c.gerado).toEqual(LINK); expect(c.modalLink.openModal).toHaveBeenCalledTimes(1); expect(c.gerando).toBeFalse();
  });

  it('recusa mostra a mensagem do servidor; sem resposta, manda gerar de novo', async () => {
    const recusa = criar(throwError(() => ({ status: 403, error: { mensagem: 'Você não tem permissão para gerar o link deste cliente.' } })));
    await recusa.c.gerar();
    expect(recusa.alerta.atencao).toHaveBeenCalledOnceWith('Você não tem permissão para gerar o link deste cliente.');
    expect(recusa.c.gerado).toBeNull(); expect(recusa.c.gerando).toBeFalse();
    const queda = criar(throwError(() => ({ status: 504 })));
    await queda.c.gerar();
    expect(queda.alerta.atencao.calls.mostRecent().args[0]).toContain('Gere o link de novo');
  });

  it('copia o link; sem área de transferência, deixa o texto selecionado', async () => {
    const { c } = criar(); await c.gerar();
    const campo = document.createElement('input'); const selecionar = spyOn(campo, 'select');
    const escrever = spyOn(navigator.clipboard, 'writeText').and.resolveTo();
    await c.copiar(campo); expect(escrever).toHaveBeenCalledOnceWith(LINK.link); expect(c.copiado).toBeTrue();
    c.copiado = false; escrever.and.rejectWith(new Error()); await c.copiar(campo);
    expect(c.copiado).toBeFalse(); expect(selecionar).toHaveBeenCalled();
  });
});
