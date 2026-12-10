import { ApplicationRef, ElementRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { BsModalService } from 'ngx-bootstrap/modal';
import { AlertService } from '../../service/alert.service';
import { RelatorioVisoesService } from './relatorio-visoes.service';
import { of, Subject, throwError } from 'rxjs';
import { abrirConfigColunas, RelatorioColunasConfigComponent } from './relatorio-colunas-config.component';
import { CatalogoRelatorio } from './relatorio-colunas.model';

describe('RelatorioColunasConfigComponent', () => {
  const catalogo: CatalogoRelatorio = {
    id: 'r',
    campos: ['a', 'b', 'c'].map((id) => ({ id, rotulo: id.toUpperCase(), tipo: 'QUANTIDADE' as const })),
  };
  let modalRef: jasmine.SpyObj<any>;
  let visoes: jasmine.SpyObj<any>;
  let alert: jasmine.SpyObj<any>;
  let component: RelatorioColunasConfigComponent;

  beforeEach(() => {
    modalRef = jasmine.createSpyObj('BsModalRef', ['hide']);
    visoes = jasmine.createSpyObj('RelatorioVisoesService', ['salvar']);
    alert = jasmine.createSpyObj('AlertService', ['escolher']);
    component = new RelatorioColunasConfigComponent(modalRef, visoes, alert, new ElementRef(document.createElement('div')));
    component.relatorioId = 'r';
    component.catalogo = catalogo;
    component.colunas = [{ id: 'a', visivel: true, cor: null }, { id: 'b', visivel: true, cor: null }, { id: 'c', visivel: false, cor: null }];
    component.ngOnInit();
  });

  const ids = () => component.rascunho.map((it) => it.id);

  it('abre limpo e marcar/desmarcar uma coluna suja o rascunho', () => {
    expect(component.sujo).toBeFalse();
    component.rascunho[2].visivel = true;
    expect(component.sujo).toBeTrue();
    component.rascunho[2].visivel = false;
    expect(component.sujo).toBeFalse();
  });

  it('Alt+seta reordena e anuncia a nova posicao; seta sozinha nao mexe', () => {
    const tecla = (key: string, altKey: boolean) => new KeyboardEvent('keydown', { key, altKey, cancelable: true });

    component.aoTeclar(tecla('ArrowDown', false), 0);
    expect(ids()).toEqual(['a', 'b', 'c']);

    const evento = tecla('ArrowDown', true);
    component.aoTeclar(evento, 0);
    expect(ids()).toEqual(['b', 'a', 'c']);
    expect(evento.defaultPrevented).toBeTrue();
    expect(component.aviso).toBe('A, posição 2 de 3');

    component.aoTeclar(tecla('ArrowUp', true), 2);
    expect(ids()).toEqual(['b', 'c', 'a']);
    expect(component.aviso).toBe('C, posição 2 de 3');
  });

  it('nao move alem das pontas', () => {
    component.mover(0, -1);
    component.mover(2, 1);
    expect(ids()).toEqual(['a', 'b', 'c']);
  });

  it('restaurar padrao volta ao catalogo na ordem, tudo visivel', () => {
    component.mover(0, 2);
    component.restaurarPadrao();
    expect(component.rascunho.map((it) => [it.id, it.visivel])).toEqual([['a', true], ['b', true], ['c', true]]);
  });

  it('fechar so manda esconder; quem confirma e o closeInterceptor', () => {
    component.mover(0, 1);
    component.fechar();
    expect(modalRef.hide).toHaveBeenCalledTimes(1);
    expect(alert.escolher).not.toHaveBeenCalled();
  });

  it('confirmarFechamento limpo libera sem perguntar', async () => {
    await component.confirmarFechamento();
    expect(alert.escolher).not.toHaveBeenCalled();
  });

  it('confirmarFechamento sujo pergunta: continuar editando bloqueia, descartar libera', async () => {
    component.mover(0, 1);

    alert.escolher.and.resolveTo({ isConfirmed: false, isDenied: true, isDismissed: false });
    await expectAsync(component.confirmarFechamento()).toBeRejected();
    expect(alert.escolher).toHaveBeenCalledTimes(1);

    alert.escolher.and.resolveTo({ isConfirmed: true, isDenied: false, isDismissed: false });
    await expectAsync(component.confirmarFechamento()).toBeResolved();
  });

  it('interceptor do modal e canDeactivate da rota perguntando juntos: uma pergunta, mesma resposta', async () => {
    component.mover(0, 1);
    let responder!: (r: any) => void;
    alert.escolher.and.returnValue(new Promise((r) => (responder = r)));
    const doModal = component.confirmarFechamento();
    const daRota = component.confirmarFechamento();
    responder({ isConfirmed: false });
    await expectAsync(doModal).toBeRejected();
    await expectAsync(daRota).toBeRejected();
    expect(alert.escolher).toHaveBeenCalledTimes(1);

    // Terminou: a proxima tentativa pergunta de novo.
    alert.escolher.and.resolveTo({ isConfirmed: true });
    await expectAsync(component.confirmarFechamento()).toBeResolved();
    expect(alert.escolher).toHaveBeenCalledTimes(2);
  });

  it('duas autorizacoes de fechar ao mesmo tempo (dois popstate): so uma passa; depois de autorizado, as demais recusam', async () => {
    component.mover(0, 1);
    alert.escolher.and.resolveTo({ isConfirmed: true });
    const resultados = await Promise.allSettled([component.autorizarFechamento(), component.autorizarFechamento()]);
    expect(resultados.map((it) => it.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(alert.escolher).toHaveBeenCalledTimes(1);
    await expectAsync(component.autorizarFechamento()).toBeRejected();
  });

  it('descartarEFechar passa pelo interceptor mesmo sujo e salvando, e o PUT tardio nao faz nada', async () => {
    const pendente = new Subject<any>();
    visoes.salvar.and.returnValue(pendente);
    const emitidos: any[] = [];
    component.salvou.subscribe((it) => emitidos.push(it));
    component.mover(0, 1);
    component.salvar();
    await expectAsync(component.confirmarFechamento()).toBeRejected();

    component.descartarEFechar();
    expect(modalRef.hide).toHaveBeenCalledTimes(1);
    await expectAsync(component.confirmarFechamento()).toBeResolved();
    expect(alert.escolher).not.toHaveBeenCalled();

    expect(pendente.observed).toBeFalse();
    pendente.next({ catalogo, layout: { v: 1, calculadas: [], colunas: [] }, salvo: true });
    expect(emitidos).toEqual([]);
    expect(modalRef.hide).toHaveBeenCalledTimes(1);
  });

  it('salvar manda o layout do rascunho e emite o layout da resposta (payload completo do PUT)', () => {
    const gravadoNoServidor = { v: 1 as const, calculadas: [], colunas: [{ id: 'b', visivel: true, cor: null }] };
    visoes.salvar.and.returnValue(of({ catalogo, layout: gravadoNoServidor, salvo: true }));
    const emitidos: any[] = [];
    component.salvou.subscribe((it) => emitidos.push(it));
    component.mover(0, 1);
    component.rascunho[2].visivel = true;

    component.salvar();

    expect(visoes.salvar.calls.mostRecent().args[0]).toBe('r');
    expect(visoes.salvar.calls.mostRecent().args[1].colunas.map((it: any) => [it.id, it.visivel]))
      .toEqual([['b', true], ['a', true], ['c', true]]);
    expect(emitidos).toEqual([gravadoNoServidor]);
    expect(component.sujo).toBeFalse();
    expect(modalRef.hide).toHaveBeenCalled();
  });

  it('erro ao salvar (409 visao_desativada) mostra a mensagem e mantem o modal e o rascunho', () => {
    visoes.salvar.and.returnValue(throwError(() => ({ error: { erro: 'visao_desativada', mensagem: 'Recurso desligado.' } })));
    component.mover(0, 1);

    component.salvar();

    expect(component.erro).toBe('Recurso desligado.');
    expect(component.salvando).toBeFalse();
    expect(modalRef.hide).not.toHaveBeenCalled();
    expect(ids()).toEqual(['b', 'a', 'c']);
  });

  it('com o PUT em andamento o rascunho nao muda e o modal nao fecha', async () => {
    visoes.salvar.and.returnValue(new Subject());
    component.salvar();
    expect(component.salvando).toBeTrue();

    component.mover(0, 1);
    component.aoTeclar(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true }), 0);
    component.soltar({ previousIndex: 0, currentIndex: 2 } as any);
    component.restaurarPadrao();
    component.fechar();

    expect(ids()).toEqual(['a', 'b', 'c']);
    expect(modalRef.hide).not.toHaveBeenCalled();
    await expectAsync(component.confirmarFechamento()).toBeRejected();
  });

  it('botao de mover devolve o foco a linha movida', async () => {
    const focos: number[] = [];
    component.linhas = { get: (i: number) => ({ nativeElement: { focus: () => focos.push(i) } }) } as any;
    component.moverFocando(1, 1);
    await new Promise((r) => setTimeout(r));
    expect(focos).toEqual([2]);
    expect(ids()).toEqual(['a', 'c', 'b']);
  });
});

describe('abrirConfigColunas', () => {
  it('abre sem fundo/Esc, com nome acessivel, e o closeInterceptor delega ao componente', async () => {
    const content = jasmine.createSpyObj('conteudo', ['autorizarFechamento']);
    content.autorizarFechamento.and.resolveTo();
    const modal = jasmine.createSpyObj('BsModalService', ['show']);
    modal.show.and.returnValue({ content });
    const estado = { relatorioId: 'r', catalogo: { id: 'r', campos: [] }, colunas: [] };

    abrirConfigColunas(modal, estado);

    const [tipo, opcoes] = modal.show.calls.mostRecent().args;
    expect(tipo).toBe(RelatorioColunasConfigComponent);
    expect(opcoes).toEqual(jasmine.objectContaining({
      initialState: estado, ignoreBackdropClick: true, keyboard: false, ariaLabelledBy: 'relatorio-colunas-titulo',
    }));
    await opcoes.closeInterceptor();
    expect(content.autorizarFechamento).toHaveBeenCalled();
  });
});

describe('RelatorioColunasConfigComponent com o BsModalService de verdade', () => {
  const catalogo: CatalogoRelatorio = { id: 'r', campos: [{ id: 'a', rotulo: 'A', tipo: 'QUANTIDADE' }, { id: 'b', rotulo: 'B', tipo: 'QUANTIDADE' }] };
  let alert: jasmine.SpyObj<any>;
  let visoes: jasmine.SpyObj<any>;
  let modal: BsModalService;

  beforeEach(() => {
    alert = jasmine.createSpyObj('AlertService', ['escolher']);
    visoes = jasmine.createSpyObj('RelatorioVisoesService', ['salvar']);
    TestBed.configureTestingModule({
      declarations: [RelatorioColunasConfigComponent],
      imports: [FormsModule, DragDropModule],
      providers: [{ provide: AlertService, useValue: alert }, { provide: RelatorioVisoesService, useValue: visoes }],
    });
    modal = TestBed.inject(BsModalService);
  });

  const abrir = () => abrirConfigColunas(modal, {
    relatorioId: 'r', catalogo, colunas: [{ id: 'a', visivel: true, cor: null }, { id: 'b', visivel: true, cor: null }],
  });
  const escondido = (ref: any) => new Promise<void>((resolve) => ref.onHidden.subscribe(() => resolve()));

  it('tela saindo com PUT em andamento: o modal fecha de fato (onHidden) e nada fica sobre a proxima tela', async () => {
    visoes.salvar.and.returnValue(new Subject());
    const ref = abrir();
    ref.content!.mover(0, 1);
    ref.content!.salvar();
    expect(document.querySelector('.modal-colunas-config')).not.toBeNull();

    const fechou = escondido(ref);
    ref.content!.descartarEFechar();
    await fechou;

    expect(alert.escolher).not.toHaveBeenCalled();
    expect(document.querySelector('.modal-colunas-config')).toBeNull();
  });

  it('dois hide() ao mesmo tempo com alteracoes: confirma uma vez e o modal faz uma so transicao de fechar', async () => {
    const ref = abrir();
    ref.content!.mover(0, 1);
    alert.escolher.and.resolveTo({ isConfirmed: true });
    let ocultacoes = 0;
    ref.onHidden!.subscribe(() => ocultacoes++);
    const fechou = escondido(ref);

    ref.hide();
    ref.hide();
    await fechou;
    await new Promise((r) => setTimeout(r, 100));

    expect(alert.escolher).toHaveBeenCalledTimes(1);
    expect(ocultacoes).toBe(1);
    expect(document.querySelector('.modal-colunas-config')).toBeNull();
  });

  it('fechar com alteracoes: continuar editando mantem o modal aberto; descartar fecha', async () => {
    const ref = abrir();
    ref.content!.mover(0, 1);

    alert.escolher.and.resolveTo({ isConfirmed: false });
    ref.content!.fechar();
    await new Promise((r) => setTimeout(r, 50));
    expect(document.querySelector('.modal-colunas-config')).not.toBeNull();

    alert.escolher.and.resolveTo({ isConfirmed: true });
    const fechou = escondido(ref);
    ref.content!.fechar();
    await fechou;
    expect(document.querySelector('.modal-colunas-config')).toBeNull();
  });
});

describe('RelatorioColunasConfigComponent: colunas calculadas', () => {
  const catalogo: CatalogoRelatorio = {
    id: 'r',
    campos: ['estoque', 'pedido'].map((id) => ({ id, rotulo: id == 'estoque' ? 'Estoque' : 'Pedido', tipo: 'QUANTIDADE' as const })),
  };
  let modalRef: jasmine.SpyObj<any>;
  let visoes: jasmine.SpyObj<any>;
  let host: HTMLElement;
  let component: RelatorioColunasConfigComponent;

  const calculada = (id: string, formula: string, nome = id) => ({ id, nome, formula, cor: null, casas: 2 });

  function abrir(calculadas = [calculada('c_saldo', '{estoque} - {pedido}', 'Saldo')], amostra: any = null) {
    host = document.createElement('div');
    calculadas.forEach((it) => {
      const area = document.createElement('textarea');
      area.id = 'calc-formula-' + it.id;
      area.value = it.formula;
      host.appendChild(area);
    });
    document.body.appendChild(host);
    component = new RelatorioColunasConfigComponent(modalRef, visoes, jasmine.createSpyObj('AlertService', ['escolher']), new ElementRef(host));
    component.relatorioId = 'r';
    component.catalogo = catalogo;
    component.colunas = [{ id: 'estoque', visivel: true, cor: null }, { id: 'pedido', visivel: true, cor: null }, ...calculadas.map((it) => ({ id: it.id, visivel: true, cor: null }))];
    component.calculadas = calculadas;
    component.amostra = amostra;
    component.ngOnInit();
  }

  beforeEach(() => {
    modalRef = jasmine.createSpyObj('BsModalRef', ['hide']);
    visoes = jasmine.createSpyObj('RelatorioVisoesService', ['salvar']);
  });
  afterEach(() => host?.remove());

  it('calculada entra na lista de colunas e abre limpa', () => {
    abrir();
    expect(component.rascunho.map((it) => it.id)).toEqual(['estoque', 'pedido', 'c_saldo']);
    expect(component.rotulo('c_saldo')).toBe('Saldo');
    expect(component.sujo).toBeFalse();
    expect(component.validacao.valido).toBeTrue();
  });

  it('paleta insere no cursor da formula ativa, com espacos, e devolve o foco', (done) => {
    abrir([calculada('c_a', '{estoque}  {pedido}', 'A')]);
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    component.ativa = 'c_a';
    area.focus();
    area.setSelectionRange(9, 9);
    component.guardarCursor('c_a', area);

    component.inserir('-');
    expect(component.rascunhoCalc[0].formula).toBe('{estoque} -  {pedido}');
    expect(area.value).toBe('{estoque} -  {pedido}');

    component.inserir('{pedido}', true);
    setTimeout(() => {
      expect(document.activeElement).toBe(area);
      expect(area.selectionStart).toBeGreaterThan(0);
      done();
    });
  });

  it('seta para cima/baixo sem lista aberta tambem move o cursor: a paleta insere onde ele esta agora', () => {
    abrir([calculada('c_a', '(1 + 2\n* 3000', 'A')]);
    const c = component.rascunhoCalc[0];
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    component.ativa = 'c_a';
    area.setSelectionRange(14, 14); // fim
    component.aoMoverCursor(c, { target: area } as any);

    // ArrowUp leva o cursor para depois do "2" na linha de cima; o keyup so chega depois
    area.setSelectionRange(6, 6);
    component.aoMoverCursor(c, { key: 'ArrowUp', target: area } as any);
    expect(component.sugestoes).toEqual([]);

    component.inserir(')');
    expect(c.formula).toBe('(1 + 2)\n* 3000');
  });

  it('o cursor vivo do textarea vale mesmo se nenhum evento o gravou', () => {
    abrir([calculada('c_a', '(1 + 2\n* 3000', 'A')]);
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    component.ativa = 'c_a';
    component.guardarCursor('c_a', Object.assign(area, {}));
    area.setSelectionRange(6, 6);
    component.inserir(')');
    expect(component.rascunhoCalc[0].formula).toBe('(1 + 2)\n* 3000');
  });

  it('inserir sem formula ativa nao faz nada', () => {
    abrir();
    component.inserir('+');
    expect(component.rascunhoCalc[0].formula).toBe('{estoque} - {pedido}');
    expect(component.sujo).toBeFalse();
  });

  it('inserir vai para a formula ativa, nao para outra', () => {
    abrir([calculada('c_a', '1', 'A'), calculada('c_b', '2', 'B')]);
    component.ativa = 'c_b';
    component.inserir('+');
    expect(component.rascunhoCalc.map((it) => it.formula)).toEqual(['1', '2 + ']);
  });

  it('digitar "{" oferece os campos; escolher completa a referencia', () => {
    abrir([calculada('c_a', '', 'A')]);
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '2 * {ped';
    area.setSelectionRange(8, 8);
    component.aoDigitar(component.rascunhoCalc[0], { target: area } as any);
    expect(component.sugestoes.map((it) => it.id)).toEqual(['pedido']);

    component.escolherSugestao(component.rascunhoCalc[0], 'pedido');
    expect(component.rascunhoCalc[0].formula).toBe('2 * {pedido}');
    expect(component.sugestoes).toEqual([]);
  });

  it('clique que move o cursor refaz a lista para a nova posicao; sem "{" no cursor ela fecha', () => {
    abrir([calculada('c_a', '', 'A')]);
    const c = component.rascunhoCalc[0];
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '{pedido}oque} + {ped';
    area.setSelectionRange(20, 20);
    component.aoDigitar(c, { target: area } as any);
    expect(component.sugestoes.map((it) => it.id)).toEqual(['pedido']);

    // clique no meio de "oque}", fora de qualquer referencia aberta: a lista nao pode continuar valendo
    area.setSelectionRange(10, 10);
    component.aoMoverCursor(c, { target: area } as any);
    expect(component.sugestoes).toEqual([]);
    component.escolherSugestao(c, 'pedido');
    expect(c.formula).toBe('{pedido}oque} + {ped');
  });

  it('cursor dentro de uma referencia ja escrita: a escolha troca a referencia inteira, sem deixar resto', () => {
    abrir([calculada('c_a', '', 'A')]);
    const c = component.rascunhoCalc[0];
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '1 + {pedido} * 2';
    area.setSelectionRange(8, 8); // {pe|dido}
    component.aoDigitar(c, { target: area } as any);
    expect(component.sugestoes.map((it) => it.id)).toEqual(['pedido']);
    component.escolherSugestao(c, 'estoque');
    expect(c.formula).toBe('1 + {estoque} * 2');
  });

  it('seta na lista nao a refaz (keyup nao zera a opcao ativa) e selecao de texto fecha', () => {
    abrir([calculada('c_a', '', 'A')]);
    const c = component.rascunhoCalc[0];
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '{';
    area.setSelectionRange(1, 1);
    component.aoDigitar(c, { target: area } as any);
    component.aoTeclarFormula(c, new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    expect(component.sugestaoIdx).toBe(1);
    component.aoMoverCursor(c, { key: 'ArrowDown', target: area } as any);
    expect(component.sugestaoIdx).toBe(1);

    area.value = '{pedido}';
    area.setSelectionRange(0, 4);
    component.aoMoverCursor(c, { target: area } as any);
    expect(component.sugestoes).toEqual([]);
  });

  it('escolher com a formula alterada por fora nao mexe em nada', () => {
    abrir([calculada('c_a', '', 'A')]);
    const c = component.rascunhoCalc[0];
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '{pe';
    area.setSelectionRange(3, 3);
    component.aoDigitar(c, { target: area } as any);
    c.formula = '99';
    component.escolherSugestao(c, 'pedido');
    expect(c.formula).toBe('99');
  });

  it('a previa le a amostra so pelos ids do catalogo, nunca por chave herdada ou arbitraria', () => {
    abrir([calculada('c_a', '{estoque} + {pedido}', 'A')], Object.assign(Object.create({ estoque: 99 }), { pedido: 1, constructor: 7, __x: 5 }));
    expect(component.textoPrevia(component.rascunhoCalc[0])).toBe('Algum campo da fórmula está sem valor');
  });

  it('Esc na lista de sugestoes so fecha a lista (nao chega ao modal)', () => {
    abrir([calculada('c_a', '{', 'A')]);
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '{';
    area.setSelectionRange(1, 1);
    component.aoDigitar(component.rascunhoCalc[0], { target: area } as any);
    expect(component.sugestoes.length).toBe(2);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    spyOn(esc, 'stopPropagation');
    component.aoTeclarFormula(component.rascunhoCalc[0], esc);
    expect(esc.stopPropagation).toHaveBeenCalled();
    expect(component.sugestoes).toEqual([]);
  });

  it('virgula decimal vira ponto sem mexer no cursor', () => {
    abrir([calculada('c_a', '', 'A')]);
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '{estoque} * 1,5';
    area.setSelectionRange(15, 15);
    component.aoDigitar(component.rascunhoCalc[0], { target: area } as any);
    expect(component.rascunhoCalc[0].formula).toBe('{estoque} * 1.5');
    expect(area.value).toBe('{estoque} * 1.5');
    expect(area.selectionStart).toBe(15);
  });

  it('cartao abre e fecha; fechar tira a formula ativa', () => {
    abrir();
    expect(component.aberta('c_saldo')).toBeFalse();
    component.alternar('c_saldo');
    expect(component.aberta('c_saldo')).toBeTrue();
    component.ativa = 'c_saldo';
    component.alternar('c_saldo');
    expect(component.aberta('c_saldo')).toBeFalse();
    expect(component.ativa).toBeNull();
  });

  it('nova coluna: nome unico, formula vazia bloqueia o Salvar ate preencher', () => {
    abrir([]);
    component.nova();
    expect(component.rascunhoCalc.length).toBe(1);
    expect(component.rascunhoCalc[0].id).toMatch(/^c_[0-9a-z]{8}$/);
    expect(component.rascunho.at(-1)!.id).toBe(component.rascunhoCalc[0].id);
    expect(component.aberta(component.rascunhoCalc[0].id)).toBeTrue();
    expect(component.validacao.valido).toBeFalse();

    visoes.salvar.and.returnValue(of({ layout: {} }));
    component.salvar();
    expect(visoes.salvar).not.toHaveBeenCalled();

    component.rascunhoCalc[0].formula = '{estoque} + 1';
    expect(component.validacao.valido).toBeTrue();
  });

  it('nao cria alem de 20', () => {
    abrir([]);
    for (let i = 0; i < 25; i++) component.nova();
    expect(component.rascunhoCalc.length).toBe(20);
  });

  it('excluir coluna usada por outra e barrado e lista quem usa', () => {
    abrir([calculada('c_a', '{estoque}', 'Base'), calculada('c_b', '{c_a} * 2', 'Dobro')]);
    component.excluir(component.rascunhoCalc[0]);
    expect(component.rascunhoCalc.length).toBe(2);
    expect(component.erroExcluir).toContain('"Dobro"');

    component.excluir(component.rascunhoCalc[1]);
    expect(component.rascunhoCalc.map((it) => it.id)).toEqual(['c_a']);
    expect(component.rascunho.map((it) => it.id)).not.toContain('c_b');
    expect(component.erroExcluir).toBeNull();
  });

  it('cor propria e "cor padrao" volta a null', () => {
    abrir();
    const c = component.rascunhoCalc[0];
    component.aoEscolherCor(c, { target: { value: '#FF0000' } } as any);
    expect(c.cor).toBe('#ff0000');
    expect(component.estiloChip('c_saldo')).toEqual({ 'background-color': '#ff0000', color: '#000000', 'border-color': '#ff0000' });
    component.aoEscolherCor(c, { target: { value: 'red; x' } } as any);
    expect(c.cor).toBe('#ff0000');
    component.corPadrao(c);
    expect(c.cor).toBeNull();
    expect(component.estiloChip('c_saldo')).toBeNull();
  });

  it('previa usa a primeira linha dos dados; sem ela, valores neutros; erro aparece como erro', () => {
    abrir(undefined, { estoque: 120, pedido: 30 });
    expect(component.textoPrevia(component.rascunhoCalc[0])).toBe('90,00');
    expect(component.valoresUsados(component.rascunhoCalc[0])).toBe('Estoque = 120,00 · Pedido = 30,00');
    expect(component.origemAmostra).toContain('primeira linha');
    host.remove();

    abrir();
    expect(component.textoPrevia(component.rascunhoCalc[0])).toBe('-10,00');
    expect(component.origemAmostra).toContain('exemplo');

    component.rascunhoCalc[0].formula = '{estoque} / ({pedido} - 20)';
    expect(component.previaDisponivel(component.rascunhoCalc[0])).toBeTrue();
    expect(component.previaComErro(component.rascunhoCalc[0])).toBeTrue();
    expect(component.textoPrevia(component.rascunhoCalc[0])).toBe('Divisão por zero');
  });

  it('formula vazia ou invalida: a previa nao avalia, mostra "—" e so a validacao fala', () => {
    abrir([calculada('c_a', '', 'A'), calculada('c_b', '{estoque} +', 'B'), calculada('c_c', '{estoque} / 0', 'C'), calculada('c_d', '{xx}', 'D')]);
    component.rascunhoCalc.forEach((c) => {
      expect(component.previaDisponivel(c)).withContext(c.id).toBeFalse();
      expect(component.textoPrevia(c)).toBe('—');
      expect(component.previaComErro(c)).toBeFalse();
      expect(component.valoresUsados(c)).toBe('');
      expect(component.errosDe(c.id).length).toBeGreaterThan(0);
    });
    expect(component.errosDe('c_a')[0]).toBe('Escreva a fórmula.');
  });

  it('erro so no nome nao esconde a previa', () => {
    abrir([calculada('c_a', '{estoque} + 1', '')]);
    expect(component.errosDe('c_a').length).toBe(1);
    expect(component.previaDisponivel(component.rascunhoCalc[0])).toBeTrue();
    expect(component.textoPrevia(component.rascunhoCalc[0])).toBe('11,00');
  });

  it('salvar manda as calculadas e a ordem; salvar e "sujo" mudando so a formula', () => {
    abrir();
    component.rascunhoCalc[0].formula = '{estoque} + {pedido}';
    expect(component.sujo).toBeTrue();
    visoes.salvar.and.returnValue(of({ catalogo, salvo: true, layout: { v: 1, colunas: [], calculadas: [] } }));
    component.salvar();
    const layout = visoes.salvar.calls.mostRecent().args[1];
    expect(layout.calculadas).toEqual([{ id: 'c_saldo', nome: 'Saldo', formula: '{estoque} + {pedido}', cor: null, casas: 2 }]);
    expect(layout.colunas.map((it: any) => it.id)).toEqual(['estoque', 'pedido', 'c_saldo']);
  });

  it('restaurar padrao limpa as calculadas do rascunho (so grava ao Salvar)', () => {
    abrir();
    component.restaurarPadrao();
    expect(component.rascunhoCalc).toEqual([]);
    expect(component.rascunho.map((it) => it.id)).toEqual(['estoque', 'pedido']);
    expect(component.sujo).toBeTrue();
  });

  it('nome e formula so viram texto: nada de HTML na previa', () => {
    abrir([calculada('c_a', '{estoque} <img src=x onerror=alert(1)>', '<b>x</b>')]);
    const seg = component.segmentos('{estoque} <img src=x onerror=alert(1)>');
    expect(seg.some((it) => it.tipo == 'x')).toBeTrue();
    expect(seg.find((it) => it.tipo == 'ref')!.tipoRef).toBe('fixo');
    expect(component.validacao.valido).toBeFalse();
  });
});

describe('RelatorioColunasConfigComponent: autocomplete no DOM (acessibilidade)', () => {
  const catalogo: CatalogoRelatorio = {
    id: 'r',
    campos: ['estoque', 'pedido', 'emProducao'].map((id) => ({ id, rotulo: id.toUpperCase(), tipo: 'QUANTIDADE' as const })),
  };
  let modal: BsModalService;
  // O teste dispara os eventos fora da NgZone: a deteccao de mudancas e explicita.
  const atualizar = async () => {
    TestBed.inject(ApplicationRef).tick();
    await new Promise((r) => setTimeout(r));
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      declarations: [RelatorioColunasConfigComponent],
      imports: [FormsModule, DragDropModule],
      providers: [
        { provide: AlertService, useValue: jasmine.createSpyObj('AlertService', ['escolher']) },
        { provide: RelatorioVisoesService, useValue: jasmine.createSpyObj('RelatorioVisoesService', ['salvar']) },
      ],
    });
    modal = TestBed.inject(BsModalService);
  });

  it('opcoes com id, aria-activedescendant segue a opcao ativa e a ativa e rolada para a vista', async () => {
    const ref = abrirConfigColunas(modal, {
      relatorioId: 'r', catalogo, colunas: [{ id: 'estoque', visivel: true, cor: null }],
      calculadas: [{ id: 'c_a', nome: 'A', formula: '', cor: null, casas: 2 }],
    });
    const comp = ref.content!;
    comp.abertas.add('c_a');
    const raiz = document.querySelector('.modal-colunas-config') as HTMLElement;
    const area = raiz.querySelector('#calc-formula-c_a') as HTMLTextAreaElement;
    area.focus();
    area.value = '{';
    area.setSelectionRange(1, 1);
    area.dispatchEvent(new Event('input'));
    await atualizar();

    const opcoes = Array.from(raiz.querySelectorAll('[role="option"]')) as HTMLElement[];
    expect(opcoes.map((it) => it.id)).toEqual(['calc-sug-c_a-0', 'calc-sug-c_a-1', 'calc-sug-c_a-2']);
    expect(area.getAttribute('aria-controls')).toBe('calc-sug-c_a');
    expect(area.getAttribute('aria-expanded')).toBe('true');
    expect(area.getAttribute('aria-activedescendant')).toBe('calc-sug-c_a-0');

    const rolagem = spyOn(opcoes[1], 'scrollIntoView');
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true, bubbles: true }));
    await atualizar();
    expect(area.getAttribute('aria-activedescendant')).toBe('calc-sug-c_a-1');
    expect(opcoes[1].getAttribute('aria-selected')).toBe('true');
    expect(rolagem).toHaveBeenCalledWith({ block: 'nearest' });

    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true }));
    await atualizar();
    expect(raiz.querySelector('[role="option"]')).toBeNull();
    expect(area.hasAttribute('aria-activedescendant')).toBeFalse();
    const fechou = new Promise<void>((r) => ref.onHidden!.subscribe(() => r()));
    comp.descartarEFechar();
    await fechou;
  });

  it('o modal ocupa quase a tela: cabecalho e rodape ficam dentro da caixa e so o corpo rola, com 1 ou varias calculadas', async () => {
    const calculadas = Array.from({ length: 8 }, (_, i) => ({ id: 'c_' + i, nome: 'Col ' + i, formula: '{estoque} + ' + i, cor: null, casas: 2 }));
    for (const quantas of [1, 8]) {
      const ref = abrirConfigColunas(modal, {
        relatorioId: 'r', catalogo, colunas: [{ id: 'estoque', visivel: true, cor: null }], calculadas: calculadas.slice(0, quantas),
      });
      ref.content!.abertas = new Set(calculadas.slice(0, quantas).map((it) => it.id));
      await atualizar();
      const dialog = document.querySelector('.modal-dialog.modal-colunas-config') as HTMLElement;
      const caixa = dialog.querySelector('.modal-content')!.getBoundingClientRect();
      const topo = dialog.querySelector('.modal-header')!.getBoundingClientRect();
      const corpo = dialog.querySelector('.modal-body')! as HTMLElement;
      const rodape = dialog.querySelector('.modal-footer')!.getBoundingClientRect();

      expect(caixa.height).withContext('altura da caixa').toBeGreaterThan(window.innerHeight - 40);
      expect(caixa.height).toBeLessThanOrEqual(window.innerHeight);
      expect(topo.top).toBeGreaterThanOrEqual(caixa.top - 1);
      expect(rodape.bottom).withContext('rodape dentro da caixa').toBeLessThanOrEqual(caixa.bottom + 1);
      expect(rodape.top).toBeGreaterThanOrEqual(topo.bottom);
      expect(corpo.getBoundingClientRect().bottom).toBeLessThanOrEqual(rodape.top + 1);
      expect(getComputedStyle(corpo).overflowY).toBe('auto');
      if (quantas == 8) expect(corpo.scrollHeight).withContext('o conteudo longo rola dentro do corpo').toBeGreaterThan(corpo.clientHeight);

      const fechou = new Promise<void>((r) => ref.onHidden!.subscribe(() => r()));
      ref.content!.descartarEFechar();
      await fechou;
    }
  });

  describe('pedidos de fechar sem querer durante a edicao', () => {
    let alert: jasmine.SpyObj<any>;
    let ref: any;
    let area: HTMLTextAreaElement;
    let fundo: HTMLElement;

    beforeEach(async () => {
      alert = TestBed.inject(AlertService) as any;
      alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
      ref = abrirConfigColunas(modal, {
        relatorioId: 'r', catalogo, colunas: [{ id: 'estoque', visivel: true, cor: null }],
        calculadas: [{ id: 'c_a', nome: 'A', formula: '', cor: null, casas: 2 }],
      });
      ref.content.abertas = new Set(['c_a']);
      await atualizar();
      area = document.querySelector('#calc-formula-c_a') as HTMLTextAreaElement;
      fundo = document.querySelector('modal-container.modal') as HTMLElement;
    });

    afterEach(async () => {
      const fechou = new Promise<void>((r) => ref.onHidden.subscribe(() => r()));
      ref.content.descartarEFechar();
      await fechou;
    });

    const digitar = async (texto: string) => {
      area.value = texto;
      area.setSelectionRange(texto.length, texto.length);
      area.dispatchEvent(new Event('input'));
      await atualizar();
    };
    const esc = () => area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const mouse = (alvo: HTMLElement, tipo: string) => alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true }));

    it('Esc com a lista de sugestoes aberta so fecha a lista: nao pede para fechar o modal', async () => {
      const fechar = spyOn(ref.content, 'fechar').and.callThrough();
      await digitar('{');
      expect(ref.content.sugestoes.length).toBeGreaterThan(0);

      esc();
      await atualizar();
      expect(ref.content.sugestoes).toEqual([]);
      expect(fechar).not.toHaveBeenCalled();
      expect(alert.escolher).not.toHaveBeenCalled();
      expect(document.querySelector('.modal-colunas-config')).not.toBeNull();
    });

    it('Esc ja tratado (defaultPrevented) ou durante composicao de texto nao fecha o modal', () => {
      const fechar = spyOn(ref.content, 'fechar');
      const tratado = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      tratado.preventDefault();
      document.dispatchEvent(tratado);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }));
      expect(fechar).not.toHaveBeenCalled();
    });

    it('Esc sem lista aberta fecha o modal (e, com alteracoes, pergunta uma vez)', async () => {
      await digitar('1 + 2');
      esc();
      await atualizar();
      expect(alert.escolher).toHaveBeenCalledTimes(1);
      // so Descartar / Continuar editando: sem terceiro botao "Cancelar"
      expect(alert.escolher.calls.mostRecent().args[4]).toBeFalse();
    });

    it('arrastar de dentro do dialog (selecionar texto, soltar coluna) ate o fundo nao fecha', () => {
      const fechar = spyOn(ref.content, 'fechar');
      mouse(area, 'mousedown');
      mouse(fundo, 'mouseup');
      mouse(fundo, 'click'); // o click sintetico cai no ancestral comum: o fundo
      expect(fechar).not.toHaveBeenCalled();
    });

    it('apertar no fundo e soltar dentro do dialog tambem nao fecha', () => {
      const fechar = spyOn(ref.content, 'fechar');
      mouse(fundo, 'mousedown');
      mouse(area, 'mouseup');
      mouse(fundo, 'click');
      expect(fechar).not.toHaveBeenCalled();
    });

    it('clicar no fundo (apertar e soltar nele) fecha, e uma vez so por clique', () => {
      const fechar = spyOn(ref.content, 'fechar');
      mouse(fundo, 'mousedown');
      mouse(fundo, 'mouseup');
      mouse(fundo, 'click');
      expect(fechar).toHaveBeenCalledTimes(1);
      mouse(fundo, 'click'); // click solto, sem mousedown: nada
      expect(fechar).toHaveBeenCalledTimes(1);
    });
  });
});


describe('RelatorioColunasConfigComponent: nome aparado ao salvar', () => {
  it('manda o nome sem as pontas (conjunto ESPACO)', () => {
    const visoes = jasmine.createSpyObj('RelatorioVisoesService', ['salvar']);
    visoes.salvar.and.returnValue(of({ layout: { v: 1, colunas: [], calculadas: [] } }));
    const c = new RelatorioColunasConfigComponent(jasmine.createSpyObj('BsModalRef', ['hide']), visoes, jasmine.createSpyObj('AlertService', ['escolher']), new ElementRef(document.createElement('div')));
    c.relatorioId = 'r';
    c.catalogo = { id: 'r', campos: [{ id: 'estoque', rotulo: 'Estoque', tipo: 'QUANTIDADE' }] };
    c.colunas = [{ id: 'estoque', visivel: true, cor: null }];
    c.calculadas = [{ id: 'c_a', nome: 'Saldo', formula: '{estoque}', cor: null, casas: 2 }];
    c.ngOnInit();
    c.rascunhoCalc[0].nome = '\u3000 Saldo novo\u00A0';
    c.salvar();
    expect(visoes.salvar.calls.mostRecent().args[1].calculadas[0].nome).toBe('Saldo novo');
  });
});
