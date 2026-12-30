import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { AlertService } from '../../../../shared/service/alert.service';
import { VincularAdiantamentoComponent } from './vincular-adiantamento.component';
import { AdiantamentoContratoService, CandidatoVinculo, OperacaoContrato, PreviaVinculo } from '../../../service/adiantamento-contrato.service';

describe('VincularAdiantamentoComponent', () => {
  const candidato = (c: Partial<CandidatoVinculo>): CandidatoVinculo => ({
    docEntry: 7, docNum: 70, data: '2026-12-01', valor: 1000, contratoAtual: null,
    elegivel: true, motivos: [], diferenca: 0, aviso: null, ...c,
  });
  const previa = (p: Partial<PreviaVinculo> = {}): PreviaVinculo => ({
    contrato: 1, statusContrato: 'aberto', total: 1000, saldoAtual: 1000, saldoNecessario: 1000, tolerancia: 0.1,
    substituir: [],
    adiantamentos: [{ docEntry: 3, docNum: 30, vencimento: '2027-01-10', valor: 1000, classe: 'ABERTO',
      valorConsiderado: 1000, substituivel: true, motivos: [], boletos: [] }],
    candidatos: [candidato({}), candidato({ docEntry: 8, docNum: 80, elegivel: false, motivos: ['Nao pago'] })],
    erros: [], ...p,
  });
  const operacao = (situacao: OperacaoContrato['situacao'], extra: Partial<OperacaoContrato> = {}): OperacaoContrato => ({
    id: 'vinculo-1-7', tipo: 'VINCULO_ADIANTAMENTO', contrato: 1, situacao, usuario: 'Fin', mensagem: null, documentos: [], ...extra,
  });

  let service: jasmine.SpyObj<any>;
  let alert: jasmine.SpyObj<any>;
  let component: VincularAdiantamentoComponent;

  beforeEach(() => {
    service = jasmine.createSpyObj('AdiantamentoContratoService', ['previaVinculo', 'vincular', 'aguardar']);
    alert = jasmine.createSpyObj('AlertService', ['confirm', 'info', 'error', 'atencao', 'fechar']);
    alert.info.and.resolveTo({});
    alert.error.and.resolveTo({});
    component = new VincularAdiantamentoComponent(service, alert);
    component.contrato = 1;
    service.previaVinculo.and.callFake((_: number, substituir: number[]) => of(previa({ substituir })));
    component.reiniciar();
  });

  it('so permite escolher candidato elegivel e so confirma com um escolhido', () => {
    expect(component.podeConfirmar).toBe(false);
    component.escolher(component.previa.candidatos[1]);
    expect(component.novo).toBeNull();
    component.escolher(component.previa.candidatos[0]);
    expect(component.podeConfirmar).toBe(true);
  });

  it('separa candidatos elegíveis dos bloqueados e mostra situação legível', () => {
    expect(component.candidatosElegiveis.map(c => c.docEntry)).toEqual([7]);
    expect(component.candidatosBloqueados.map(c => c.docEntry)).toEqual([8]);
    expect(component.classeAdiantamento('DEVOLVIDO')).toBe('Devolvido');
    expect(component.classeAdiantamento('APROPRIADO')).toBe('Usado em entrega');
  });

  it('fechar o dialogo cancela a previa que ainda repete, e um vinculo que termina depois nao comeca outra', async () => {
    const lenta = new Subject<PreviaVinculo>(); service.previaVinculo.and.returnValue(lenta); component.carregar();
    component.aoFechar(); expect(lenta.observed).toBeFalse(); expect(component.carregando).toBeFalse();
    service.previaVinculo.and.callFake((_: number, substituir: number[]) => of(previa({ substituir }))); component.reiniciar(); expect(component.previa).not.toBeNull();
    const vinculo = new Subject<OperacaoContrato>(); service.vincular.and.returnValue(vinculo); alert.confirm.and.resolveTo({ isConfirmed: true });
    component.escolher(component.previa.candidatos[0]); component.confirmar(); await Promise.resolve();
    component.aoFechar(); service.previaVinculo.calls.reset(); vinculo.next(operacao('ERRO', { mensagem: 'Recusado.' }));
    expect(alert.error).toHaveBeenCalledWith('Recusado.'); expect(service.previaVinculo).not.toHaveBeenCalled();
  });

  it('erros da previa bloqueiam a confirmacao', () => {
    service.previaVinculo.and.returnValue(of(previa({ erros: ['Contrato concluido'] })));
    component.carregar();
    component.escolher(component.previa.candidatos[0]);
    expect(component.podeConfirmar).toBe(false);
  });

  it('marcar substituicao recarrega a previa com os adiantamentos marcados', () => {
    component.alternarSubstituicao(component.previa.adiantamentos[0]);
    expect(service.previaVinculo).toHaveBeenCalledWith(1, [3]);
    component.alternarSubstituicao({ ...component.previa.adiantamentos[0], docEntry: 4, substituivel: false });
    expect(service.previaVinculo).toHaveBeenCalledTimes(2);
  });

  it('resposta velha da previa e descartada e a confirmacao envia o conjunto da previa', () => {
    const primeira = new Subject<PreviaVinculo>();
    const segunda = new Subject<PreviaVinculo>();
    service.previaVinculo.and.returnValues(primeira, segunda);
    component.alternarSubstituicao(component.previa.adiantamentos[0]);
    component.alternarSubstituicao(component.previa.adiantamentos[0]);
    expect(primeira.observed).toBe(false);
    primeira.next(previa({ substituir: [3], saldoNecessario: 0 }));
    expect(component.previa.saldoNecessario).toBe(1000);
    expect(component.carregando).toBe(true);
    segunda.next(previa({ substituir: [] }));
    expect(component.carregando).toBe(false);

    component.escolher(component.previa.candidatos[0]);
    expect(component.podeConfirmar).toBe(true);
    component.substituir.add(3);
    expect(component.podeConfirmar).toBe(false);
    expect(component.mesmaSelecao(previa({ substituir: [3] }))).toBe(true);
  });

  it('badge mostra OK, tolerancia ou bloqueado', () => {
    expect(component.badgeComparacao(candidato({})).texto).toBe('OK');
    expect(component.badgeComparacao(candidato({ diferenca: 0.05 })).texto).toBe('Dentro da tolerância');
    expect(component.badgeComparacao(candidato({ elegivel: false })).texto).toBe('Bloqueado');
  });

  it('confirmacao descreve vinculo e devolucoes e envia o saldo conferido', async () => {
    component.alternarSubstituicao(component.previa.adiantamentos[0]);
    component.escolher(component.previa.candidatos[0]);
    const texto = component.descricaoConfirmacao();
    expect(texto).toContain('Serão devolvidos (nota de crédito, sequência Cancelado) e desvinculados do contrato:\n• Nº 30 (DocEntry 3,');
    expect(texto).toContain('Depois de vincular, não é possível desfazer pelo portal.');
    alert.confirm.and.resolveTo({ isConfirmed: true });
    service.vincular.and.returnValue(of(operacao('PENDENTE')));
    service.aguardar.and.returnValue(of(operacao('CONCLUIDO', { documentos: [{ tipo: 'DEVOLUCAO', docEntry: 90, docNum: 900 }] })));
    const emitido = jasmine.createSpy('concluido');
    component.concluido.subscribe(emitido);
    component.confirmar();
    await Promise.resolve(); await Promise.resolve();
    expect(alert.confirm).toHaveBeenCalledOnceWith(texto, 'Confirmar vínculo', false, 'Cancelar', true);
    expect(service.vincular).toHaveBeenCalledWith(1, { novoDocEntry: 7, substituirDocEntries: [3], valorConferido: 1000 });
    expect(emitido).toHaveBeenCalled();
    expect(alert.info.calls.mostRecent().args[0]).toContain('Nº 900 (DocEntry 90)');
  });

  it('sem substituicao, a confirmacao nao fala em devolver', () => {
    component.escolher(component.previa.candidatos[0]);
    expect(component.descricaoConfirmacao()).not.toContain('devolvidos'); expect(component.descricaoConfirmacao()).toContain('não é possível desfazer');
  });

  it('erro da operacao mostra a mensagem do backend e atualiza a previa', async () => {
    component.escolher(component.previa.candidatos[0]);
    alert.confirm.and.resolveTo({ isConfirmed: true });
    service.vincular.and.returnValue(of(operacao('ERRO', { mensagem: 'O saldo do contrato mudou' })));
    component.confirmar();
    await Promise.resolve(); await Promise.resolve();
    expect(alert.error).toHaveBeenCalledWith('O saldo do contrato mudou');
    expect(service.aguardar).not.toHaveBeenCalled();
    expect(component.executando).toBe(false);
  });

  it('resultado desconhecido e aviso para conferir, sem o texto tecnico, e atualiza a previa', async () => {
    alert.confirm.and.resolveTo({ isConfirmed: true });
    service.vincular.and.returnValue(of(operacao('ERRO', { codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Falhou (java.net.X)' })));
    component.escolher(component.previa.candidatos[0]); const leituras = service.previaVinculo.calls.count();
    component.confirmar(); await Promise.resolve(); await Promise.resolve();
    expect(alert.atencao.calls.mostRecent().args[0]).toContain('antes de repetir'); expect(alert.error).not.toHaveBeenCalled();
    expect(service.previaVinculo.calls.count()).toBe(leituras + 1);
  });

  it('sem resposta ao pedido avisa que pode ter entrado na fila e atualiza a previa; recusa mostra o motivo', async () => {
    alert.confirm.and.resolveTo({ isConfirmed: true });
    for (const [erro, texto, leituras] of [[{ status: 500, error: { mensagem: 'x' } }, 'pode ter sido enfileirada', 1], [{ status: 400, error: { mensagem: 'Valor mudou' } }, 'Valor mudou', 0]] as [any, string, number][]) {
      component.escolher(component.previa.candidatos[0]); const antes = service.previaVinculo.calls.count();
      service.vincular.and.returnValue(throwError(() => erro));
      component.confirmar(); await Promise.resolve(); await Promise.resolve();
      expect(alert.atencao.calls.mostRecent().args[0]).toContain(texto); expect(alert.error).not.toHaveBeenCalled();
      expect(service.previaVinculo.calls.count()).toBe(antes + leituras); expect(component.executando).toBeFalse();
    }
  });

  it('sair com a pergunta aberta fecha a pergunta e, mesmo confirmada, nada e enviado', async () => {
    let responder: (r: any) => void;
    alert.confirm.and.returnValue(new Promise(r => responder = r));
    component.escolher(component.previa.candidatos[0]); component.confirmar();
    component.ngOnDestroy(); expect(alert.fechar).toHaveBeenCalledTimes(1);
    responder!({ isConfirmed: true }); await Promise.resolve();
    expect(service.vincular).not.toHaveBeenCalled(); expect(component.executando).toBeFalse();
  });

  it('sair sem pergunta aberta nao mexe em outro alerta', async () => {
    alert.confirm.and.resolveTo({ isConfirmed: false });
    component.escolher(component.previa.candidatos[0]); component.confirmar(); await Promise.resolve();
    component.ngOnDestroy(); expect(alert.fechar).not.toHaveBeenCalled();
  });

  it('cancelar a confirmacao nao envia nada', async () => {
    component.escolher(component.previa.candidatos[0]);
    alert.confirm.and.resolveTo({ isConfirmed: false });
    component.confirmar();
    await Promise.resolve(); await Promise.resolve();
    expect(service.vincular).not.toHaveBeenCalled();
  });

  it('uma previa que falhou invalida a anterior e oferece tentar de novo', () => {
    service.previaVinculo.and.returnValue(throwError(() => ({ status: 500 })));
    component.escolher(component.previa!.candidatos[0]);
    component.carregar();
    expect(component.previa).toBeNull();
    expect(component.erroPrevia).toBeTrue();
    expect(component.podeConfirmar).toBeFalse();
    service.previaVinculo.and.callFake((_: number, substituir: number[]) => of(previa({ substituir })));
    component.carregar();
    expect(component.erroPrevia).toBeFalse();
    expect(component.previa).not.toBeNull();
  });

  describe('tela', () => {
    const texto = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
    const abrir = (p: Partial<PreviaVinculo> = {}) => {
      service.previaVinculo.and.callFake((_: number, substituir: number[]) => of(previa({ substituir, ...p })));
      TestBed.configureTestingModule({
        declarations: [VincularAdiantamentoComponent], schemas: [NO_ERRORS_SCHEMA],
        providers: [{ provide: AdiantamentoContratoService, useValue: service }, { provide: AlertService, useValue: alert }],
      });
      const f = TestBed.createComponent(VincularAdiantamentoComponent);
      f.componentInstance.contrato = 1; f.componentInstance.reiniciar(); f.detectChanges();
      return { f, el: f.nativeElement as HTMLElement };
    };

    it('resumo e comparacao poem rotulo e valor em colunas, com o valor a direita e sem quebra', () => {
      const { f, el } = abrir({ total: 12345678.9, saldoAtual: -1234567.89, saldoNecessario: 0 });
      f.componentInstance.escolher(f.componentInstance.previa!.candidatos[0]); f.detectChanges();
      const linhas = (tabela: string) => Array.from(el.querySelectorAll(tabela + ' tr')).map(tr => Array.from(tr.children).map(texto));
      expect(linhas('.resumo-contrato')).toEqual([['Total', 'R$ 12.345.678,90'], ['Saldo a cobrir', '-R$ 1.234.567,89'], ['Necessário para o vínculo', 'R$ 0,00']]);
      expect(linhas('.comparacao')).toEqual([['Valor novo', 'R$ 1.000,00'], ['Necessário', 'R$ 0,00'], ['DiferençaOK', 'R$ 0,00']]);
      el.querySelectorAll('.tabela-valores td').forEach(td => expect(td).toHaveClass('text-right'));
      el.querySelectorAll('.tabela-valores td').forEach(td => expect(td).toHaveClass('text-nowrap'));
    });

    it('cada celula das listas segue o alinhamento e a visibilidade do seu cabecalho', () => {
      const { el } = abrir();
      for (const [tabela, linha] of [['.adiantamentos-contrato', '.adiantamento-contrato'], ['.candidatos', '.candidato']]) {
        const formato = (c: Element) => ['text-right', 'd-none', 'd-lg-table-cell'].map(k => c.classList.contains(k));
        const cabecalho = Array.from(el.querySelectorAll(`${tabela} thead th`)).map(formato);
        expect(cabecalho.length).toBeGreaterThan(3);
        expect(Array.from(el.querySelector(`${tabela} ${linha}`)!.children).map(formato)).toEqual(cabecalho);
      }
    });

    const citados = (el: Element, campo: Element, atributo: string) =>
      campo.getAttribute(atributo)!.split(' ').map(id => texto(el.querySelector('#' + id))).join(' | ');

    it('o campo e lido com numero, valor, situacao, vencimento e quanto cobre', () => {
      const { el } = abrir();
      const marca = el.querySelector('#subst-3')!, opcao = el.querySelector('#novo-7')!;
      expect(citados(el, marca, 'aria-labelledby')).toBe('Nº 30DocEntry 3 | R$ 1.000,00');
      expect(citados(el, marca, 'aria-describedby')).toMatch(/^Aberto ?venc\. 10\/01\/2027 ?cobre R\$ 1\.000,00$/);
      expect(citados(el, opcao, 'aria-labelledby')).toBe('Nº 70DocEntry 7 | R$ 1.000,00');
      expect(citados(el, opcao, 'aria-describedby')).toMatch(/^OK ?01\/12\/2026$/);
    });

    it('todas as celulas da linha marcam o adiantamento ou escolhem o candidato', () => {
      const { f, el } = abrir();
      const celulas = (linha: string) => el.querySelectorAll(`${linha} > td`).length;
      for (let i = 0; i < celulas('.adiantamento-contrato'); i++) {
        const antes = f.componentInstance.substituir.has(3);
        el.querySelectorAll<HTMLLabelElement>('.adiantamento-contrato > td')[i].querySelector('label')!.click(); f.detectChanges();
        expect(f.componentInstance.substituir.has(3)).withContext(`celula ${i}`).toBe(!antes);
      }
      for (let i = 0; i < celulas('.candidato'); i++) {
        f.componentInstance.novo = null; f.detectChanges();
        el.querySelector<HTMLInputElement>('#novo-7')!.checked = false;
        el.querySelectorAll<HTMLLabelElement>('.candidato > td')[i].querySelector('label')!.click(); f.detectChanges();
        expect(f.componentInstance.novo).withContext(`celula ${i}`).toBe(7);
      }
    });

    it('o vencimento e o quanto cobre tem coluna propria', () => {
      const { el } = abrir({ adiantamentos: [{ ...previa().adiantamentos[0], valorConsiderado: 400 }] });
      expect(Array.from(el.querySelectorAll('.adiantamentos-contrato thead th')).map(texto)).toEqual(['Adiantamento', 'Vencimento', 'Situação', 'Valor', 'Cobre do contrato']);
      expect(Array.from(el.querySelectorAll('.adiantamento-contrato > td')).slice(1).map(texto)).toEqual(['10/01/2027', 'Aberto', 'R$ 1.000,00', 'R$ 400,00']);
    });

    describe('campos desabilitados', () => {
      const desabilitado = (el: HTMLElement, seletor: string) => el.querySelector<HTMLInputElement | HTMLButtonElement>(seletor)!.disabled;

      it('o adiantamento que nao pode ser substituido nao se marca', () => {
        const { el } = abrir({ adiantamentos: [previa().adiantamentos[0], { ...previa().adiantamentos[0], docEntry: 4, substituivel: false }] });
        expect([desabilitado(el, '#subst-3'), desabilitado(el, '#subst-4')]).toEqual([false, true]);
      });

      it('lendo a previa de novo, nao se marca outro nem se vincula', () => {
        const { f, el } = abrir();
        f.componentInstance.escolher(f.componentInstance.previa!.candidatos[0]); f.detectChanges();
        expect(desabilitado(el, '.confirmar')).toBeFalse();
        service.previaVinculo.and.returnValue(new Subject<PreviaVinculo>()); f.componentInstance.carregar(); f.detectChanges();
        expect(desabilitado(el, '#subst-3')).toBeTrue();
        expect(desabilitado(el, '.confirmar')).toBeTrue();
        expect(desabilitado(el, '.acoes-vinculo .btn-outline-secondary')).toBeTrue();
      });

      it('com o vinculo em curso, a selecao e os botoes ficam travados', () => {
        const { f, el } = abrir();
        f.componentInstance.escolher(f.componentInstance.previa!.candidatos[0]); f.componentInstance.executando = true; f.detectChanges();
        for (const campo of ['#subst-3', '#novo-7', '.confirmar', '.acoes-vinculo .btn-outline-secondary'])
          expect(desabilitado(el, campo)).withContext(campo).toBeTrue();
      });
    });

    it('a barra mostra a diferenca do escolhido, ou por que nao da para vincular', () => {
      const { f, el } = abrir({ candidatos: [candidato({ diferenca: -0.05 })] });
      const barra = () => texto(el.querySelector('.situacao-vinculo'));
      const c = f.componentInstance;
      expect(barra()).toBe('Escolha o adiantamento novo.');
      expect(el.querySelector('.confirmar')!.getAttribute('aria-describedby')).toBe('vinculo-motivo');
      c.escolher(c.previa!.candidatos[0]); f.detectChanges();
      expect(barra()).toBe('Diferença: -R$ 0,05Dentro da tolerância');
      expect(el.querySelector('.confirmar')!.hasAttribute('aria-describedby')).toBeFalse();
      c.previa!.erros = ['Contrato concluido']; f.detectChanges();
      expect(barra()).toBe('Diferença: -R$ 0,05Dentro da tolerânciaNão é possível vincular: veja o motivo no topo.');
      c.previa!.erros = []; c.carregando = true; f.detectChanges();
      expect(barra()).toBe('Atualizando prévia...');
      c.carregando = false; c.previa!.candidatos = []; f.detectChanges();
      expect(barra()).toBe('Nenhum adiantamento disponível para vincular.');
    });

    it('a espera e anunciada numa regiao que ja existia e que nao esta ocupada', () => {
      const { f, el } = abrir();
      const regiao = el.querySelector('.anuncio')!;
      expect(regiao.getAttribute('role')).toBe('status'); expect(texto(regiao)).toBe('');
      service.previaVinculo.and.returnValue(new Subject<PreviaVinculo>()); f.componentInstance.carregar(); f.detectChanges();
      expect(texto(regiao)).toBe('Atualizando prévia...');
      expect(regiao.closest('[aria-busy]')).toBeNull();
      expect(el.querySelector('.adiantamentos-contrato')!.getAttribute('aria-busy')).toBe('true');
      f.componentInstance.reiniciar(); f.detectChanges();
      expect(el.querySelector('.anuncio')).toBe(regiao);
      expect(texto(regiao)).toBe('Consultando adiantamentos do contrato e do cliente...');
    });

    it('avisos e motivos aparecem na linha do adiantamento, e sem candidato elegivel nao ha tabela vazia', () => {
      const { el } = abrir({
        adiantamentos: [{ ...previa().adiantamentos[0], substituivel: false, motivos: ['Pago'], aviso: 'PIX valido' }],
        candidatos: [candidato({ elegivel: false, motivos: ['Nao pago'] })],
      });
      expect(texto(el.querySelector('.adiantamento-contrato + .motivos'))).toBe('PIX valido⚠️ Pago');
      expect(el.querySelector('.candidatos')).toBeNull();
      expect(texto(el.querySelector('.bloqueados tbody'))).toContain('Nao pago');
    });
  });
});
