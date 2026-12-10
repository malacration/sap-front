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
import { RelatorioVisoesListaComponent } from './relatorio-visoes-lista.component';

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

describe('RelatorioColunasConfigComponent: visualizacoes nomeadas', () => {
  const catalogo: CatalogoRelatorio = {
    id: 'r',
    campos: ['estoque', 'pedido'].map((id) => ({ id, rotulo: id.toUpperCase(), tipo: 'QUANTIDADE' as const })),
  };
  const resumo = (extra: any = {}) => ({
    code: 'v1', nome: 'Producao', dono: 'u1', donoNome: 'Ana', visibilidade: 'PRIVADA', minha: true, podeEditar: true, padrao: true, versao: 5, ...extra,
  });
  const layoutVazio = { v: 1 as const, colunas: [], calculadas: [] };
  let modalRef: jasmine.SpyObj<any>;
  let visoes: jasmine.SpyObj<any>;
  let alert: jasmine.SpyObj<any>;
  let component: RelatorioColunasConfigComponent;

  function abrir(visao: any = resumo(), extra: Partial<RelatorioColunasConfigComponent> = {}) {
    modalRef = jasmine.createSpyObj('BsModalRef', ['hide']);
    visoes = jasmine.createSpyObj('RelatorioVisoesService', ['salvar', 'atualizar', 'obter', 'copiar']);
    alert = jasmine.createSpyObj('AlertService', ['escolher', 'confirmWithInput']);
    component = new RelatorioColunasConfigComponent(modalRef, visoes, alert, new ElementRef(document.createElement('div')));
    component.relatorioId = 'r';
    component.catalogo = catalogo;
    component.colunas = [{ id: 'estoque', visivel: true, cor: null }, { id: 'pedido', visivel: true, cor: null }];
    component.visao = visao;
    Object.assign(component, extra);
    component.ngOnInit();
  }
  const detalhe = (v: any, layout = layoutVazio) => ({ catalogo, visao: v, layout });
  const minhaCom = (v: any, layout = layoutVazio) => ({ catalogo, visao: v, layout, salvo: true, aviso: null });
  const layoutCom = (...ids: string[]) => ({ v: 1 as const, calculadas: [], colunas: ids.map((id) => ({ id, visivel: true, cor: null })) });

  it('abas: so a configurar no inicio; visualizacoes abre sob demanda; teclas alternam', () => {
    abrir();
    expect(component.aba).toBe('configurar');
    expect(component.visitouVisoes).toBeFalse();
    const tecla = (key: string) => { const e = new KeyboardEvent('keydown', { key, cancelable: true }); component.aoTeclarAba(e); return e; };
    expect(tecla('ArrowRight').defaultPrevented).toBeTrue();
    expect(component.aba).toBe('visoes');
    expect(component.visitouVisoes).toBeTrue();
    tecla('ArrowLeft');
    expect(component.aba).toBe('configurar');
    tecla('End');
    expect(component.aba).toBe('visoes');
    tecla('Home');
    expect(component.aba).toBe('configurar');
    expect(tecla('x').defaultPrevented).toBeFalse();
  });

  it('sem permissao de editar: somente leitura (nada muda, nada salva) e oferece criar copia', () => {
    abrir(resumo({ minha: false, podeEditar: false, donoNome: 'Bia' }));
    expect(component.somenteLeitura).toBeTrue();
    expect(component.bloqueado).toBeTrue();
    component.mover(0, 1);
    component.restaurarPadrao();
    component.nova();
    expect(component.rascunho.map((it) => it.id)).toEqual(['estoque', 'pedido']);
    expect(component.rascunhoCalc).toEqual([]);
    component.rascunho[0].visivel = false; // mesmo mexendo por fora, salvar nao grava
    component.salvar();
    expect(visoes.atualizar).not.toHaveBeenCalled();
    expect(visoes.salvar).not.toHaveBeenCalled();
  });

  it('com permissao (dono ou admin numa publica) edita normalmente', () => {
    abrir(resumo({ minha: false, podeEditar: true, visibilidade: 'PUBLICA' }));
    expect(component.somenteLeitura).toBeFalse();
    component.mover(0, 1);
    expect(component.rascunho.map((it) => it.id)).toEqual(['pedido', 'estoque']);
  });

  it('salvar uma visualizacao: PUT /visoes/{code} com a versao que o usuario viu; a tela recebe o layout e a versao nova', () => {
    abrir();
    component.mover(0, 1);
    visoes.atualizar.and.returnValue(of(detalhe(resumo({ versao: 6 }), { v: 1, colunas: [{ id: 'pedido', visivel: true, cor: null }, { id: 'estoque', visivel: true, cor: null }], calculadas: [] })));
    const exibidos: any[] = [];
    const salvos: any[] = [];
    component.exibir.subscribe((e) => exibidos.push(e));
    component.salvou.subscribe((l) => salvos.push(l));
    component.salvar();
    expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v1', jasmine.objectContaining({ versao: 5, layout: jasmine.anything() }));
    expect(visoes.salvar).not.toHaveBeenCalled();
    expect(exibidos[0].visao.versao).toBe(6);
    expect(exibidos[0].modo).toBe('padrao');
    expect(salvos.length).toBe(1);
    expect(component.visao!.versao).toBe(6);
    expect(modalRef.hide).toHaveBeenCalled();
  });

  it('sem versao no /minha: busca a atual antes de gravar', () => {
    abrir(resumo({ versao: undefined }));
    component.mover(0, 1);
    visoes.obter.and.returnValue(of(detalhe(resumo({ versao: 9 }))));
    visoes.atualizar.and.returnValue(of(detalhe(resumo({ versao: 10 }))));
    component.salvar();
    expect(visoes.obter).toHaveBeenCalledWith('r', 'v1');
    expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v1', jasmine.objectContaining({ versao: 9 }));
  });

  it('com visualizacao nomeada na tela NUNCA usa PUT /minha (precisaria de ?versao): usa PUT /visoes/{code}', () => {
    abrir(resumo({ padrao: true }));
    component.mover(0, 1);
    visoes.atualizar.and.returnValue(of(detalhe(resumo({ versao: 6 }))));
    component.salvar();
    expect(visoes.salvar).not.toHaveBeenCalled();
    expect(visoes.atualizar).toHaveBeenCalled();
  });

  it('sem visualizacao nomeada: continua gravando as colunas pessoais (PUT /minha)', () => {
    abrir(null);
    component.mover(0, 1);
    visoes.salvar.and.returnValue(of({ layout: layoutVazio }));
    component.salvar();
    expect(visoes.salvar).toHaveBeenCalled();
    expect(visoes.atualizar).not.toHaveBeenCalled();
  });

  it('PUT /minha cria "Minha visualizacao" e a torna padrao: o editor e a tela passam a ela', () => {
    abrir(null);
    component.mover(0, 1);
    const pessoal = resumo({ code: 'pessoal', nome: 'Minha visualização', versao: 1 });
    visoes.salvar.and.returnValue(of({ catalogo, layout: layoutVazio, salvo: true, visao: pessoal, aviso: null }));
    const exibidos: any[] = [];
    component.exibir.subscribe((e) => exibidos.push(e));
    component.salvar();
    expect(component.visao).toEqual(pessoal);
    expect(component.atualCode).toBe('pessoal');
    expect(exibidos[0].visao).toEqual(pessoal);
    expect(exibidos[0].modo).toBe('padrao');
  });

  it('PUT /minha com 409 padrao_alterado: mensagem, a tela recarrega /minha e o modal fecha sem gravar mais nada', () => {
    abrir(null);
    component.mover(0, 1);
    visoes.salvar.and.returnValue(throwError(() => ({ status: 409, error: { erro: 'padrao_alterado' } })));
    const pedidos: any[] = [];
    component.recarregar.subscribe((m) => pedidos.push(m));
    component.salvar();
    expect(component.erro).toBe('A visualização padrão mudou em outra aba. Recarregue.');
    expect(pedidos).toEqual(['A visualização padrão mudou em outra aba. Recarregue.']);
    expect(modalRef.hide).toHaveBeenCalled();
    expect(alert.escolher).not.toHaveBeenCalled();
    expect(visoes.atualizar).not.toHaveBeenCalled();
  });

  it('"Restaurar padrao" nunca chama DELETE /minha: e so o rascunho local, que o Salvar grava', () => {
    abrir();
    (visoes as any).excluir = jasmine.createSpy('excluir');
    component.mover(0, 1);
    component.restaurarPadrao();
    expect(component.rascunho.map((it) => it.id)).toEqual(['estoque', 'pedido']);
    expect((visoes as any).excluir).not.toHaveBeenCalled();
    expect(visoes.salvar).not.toHaveBeenCalled();
    expect(visoes.atualizar).not.toHaveBeenCalled();
  });

  it('409 (alguem alterou), 403 e 404 ao salvar: mensagem clara, o modal fica aberto e o rascunho e mantido', () => {
    abrir();
    component.mover(0, 1);
    [[409, 'Alguém alterou'], [403, 'permissão'], [404, 'não existe mais']].forEach(([status, texto]) => {
      visoes.atualizar.and.returnValue(throwError(() => ({ status, error: { erro: status == 409 ? 'versao_conflitante' : undefined } })));
      component.conflito = false;
      component.salvar();
      expect(component.erro).toContain(texto as string);
      expect(component.salvando).toBeFalse();
    });
    expect(modalRef.hide).not.toHaveBeenCalled();
    expect(component.sujo).toBeTrue();
  });

  it('pre-visualizar: a tela recebe a previa e o modal fecha, sem gravar nada', () => {
    abrir();
    const exibidos: any[] = [];
    component.exibir.subscribe((e) => exibidos.push(e));
    const outra = resumo({ code: 'p1', nome: 'Da Bia', minha: false, podeEditar: false, padrao: false });
    component.aoPrevisualizar(detalhe(outra));
    expect(exibidos).toEqual([{ visao: outra, layout: layoutVazio, modo: 'previa' }]);
    expect(modalRef.hide).toHaveBeenCalled();
    expect(visoes.salvar).not.toHaveBeenCalled();
    expect(visoes.atualizar).not.toHaveBeenCalled();
    expect(visoes.copiar).not.toHaveBeenCalled();
    expect(component.sujo).toBeFalse(); // o hide nao pede confirmacao de descarte de novo
  });

  it('usar como padrao: o editor passa a ela e a tela recebe o corpo completo do PUT /padrao (aplica e limpa aviso/previa)', () => {
    abrir(null);
    const definidos: any[] = [];
    component.padraoDefinido.subscribe((m) => definidos.push(m));
    const outra = resumo({ code: 'p1', minha: false, podeEditar: false });
    component.aoUsar(minhaCom(outra));
    expect(definidos.length).toBe(1);
    expect(definidos[0].visao).toEqual(outra);
    expect(component.visao).toEqual(outra);
    expect(component.somenteLeitura).toBeTrue();
    expect(component.aba).toBe('configurar');
  });

  it('criar copia (somente leitura): a copia e minha, o editor passa a ela e fica editavel; a tela nao muda', async () => {
    abrir(resumo({ minha: false, podeEditar: false, code: 'p1' }));
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: ' Minha copia ' }));
    visoes.copiar.and.returnValue(of(detalhe(resumo({ code: 'n1', nome: 'Minha copia', padrao: false }))));
    const exibidos: any[] = [];
    component.exibir.subscribe((e) => exibidos.push(e));
    await component.criarCopia();
    expect(visoes.copiar).toHaveBeenCalledWith('r', 'p1', 'Minha copia');
    expect(component.visao!.code).toBe('n1');
    expect(component.somenteLeitura).toBeFalse();
    expect(exibidos).toEqual([]);
  });

  it('editar uma copia que nao esta na tela: salvar nao muda a tela', () => {
    abrir(resumo({ code: 'p1', minha: false, podeEditar: false }));
    component.visao = resumo({ code: 'n1', padrao: false });
    component.mover(0, 1);
    visoes.atualizar.and.returnValue(of(detalhe(resumo({ code: 'n1', versao: 6 }))));
    const exibidos: any[] = [];
    const salvos: any[] = [];
    component.exibir.subscribe((e) => exibidos.push(e));
    component.salvou.subscribe((l) => salvos.push(l));
    component.salvar();
    expect(visoes.atualizar).toHaveBeenCalledWith('r', 'n1', jasmine.anything());
    expect(exibidos).toEqual([]);
    expect(salvos).toEqual([]);
  });

  describe('Editar (a partir da lista)', () => {
    const outra = (extra: any = {}) => resumo({ code: 'v2', nome: 'Comercial', padrao: false, versao: 9, ...extra });

    it('mostra o banner e carrega o layout; Salvar vai para PUT /{code} com a versao do detalhe, nunca /minha, e a tela nao muda', () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      expect(component.editandoVisao).toBeTrue();
      expect(component.visao!.code).toBe('v2');
      expect(component.rascunho.map((it) => it.id)).toEqual(['pedido', 'estoque']);
      expect(component.sujo).toBeFalse();
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(of(detalhe(outra({ versao: 10 }), layoutCom('estoque', 'pedido'))));
      const exibidos: any[] = [];
      const salvos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.salvou.subscribe((l) => salvos.push(l));
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v2', jasmine.objectContaining({ versao: 9 }));
      expect(visoes.salvar).not.toHaveBeenCalled();
      expect(exibidos).toEqual([]);
      expect(salvos).toEqual([]);
      expect(modalRef.hide).toHaveBeenCalled();
    });

    it('editando a que esta na tela: a tela recebe o layout salvo', () => {
      abrir();
      component.aoEditar(detalhe(resumo({ versao: 8 }), layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(of(detalhe(resumo({ versao: 9 }), layoutCom('estoque', 'pedido'))));
      const exibidos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v1', jasmine.objectContaining({ versao: 8 }));
      expect(exibidos.length).toBe(1);
      expect(exibidos[0].visao.versao).toBe(9);
    });

    it('previa A na tela, padrao B: Editar A (previaDe == code editado) fica editavel e salvar atualiza a previa na tela (versao nova)', () => {
      const a = resumo({ code: 'a', nome: 'A', padrao: false, versao: 2 });
      abrir(a, { previaDe: a, padraoCode: 'b' });
      component.aoEditar(detalhe(a, layoutCom('pedido', 'estoque')));
      expect(component.somenteLeitura).toBeFalse();
      expect(component.editandoPrevia).toBeFalse();
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(of(detalhe({ ...a, versao: 3 }, layoutCom('estoque', 'pedido'))));
      const exibidos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'a', jasmine.objectContaining({ versao: 2 }));
      expect(exibidos.map((e) => [e.visao.code, e.visao.versao, e.modo])).toEqual([['a', 3, 'previa']]);
      expect(component.previaDe!.versao).toBe(3);
    });

    it('previa A na tela, B e a padrao: Editar B e salvar atualiza a padrao de fundo (layout+versao) sem trocar a previa; o proximo Editar de B manda a versao nova', () => {
      const a = resumo({ code: 'a', nome: 'A', padrao: false, versao: 2 });
      const b = resumo({ code: 'b', nome: 'B', padrao: true, versao: 5 });
      abrir(a, { previaDe: a, padraoCode: 'b' });
      component.aoEditar(detalhe(b, layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(of(detalhe({ ...b, versao: 6 }, layoutCom('estoque', 'pedido'))));
      const exibidos: any[] = [];
      const salvos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.salvou.subscribe((l) => salvos.push(l));
      component.salvar();
      expect(exibidos.map((e) => [e.visao.code, e.visao.versao, e.modo])).toEqual([['b', 6, 'padrao']]);
      expect(salvos).toEqual([]); // a tela segue na previa (salvou aplicaria o layout na tela)
    });

    it('409 mantem as alteracoes no editor (conflito) e 404 tambem; nao grava a padrao', () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(throwError(() => ({ status: 409, error: { erro: 'versao_conflitante' } })));
      component.salvar();
      expect(component.conflito).toBeTrue();
      expect(component.erro).toContain('Alguém alterou');
      expect(component.rascunho.map((it) => it.id)).toEqual(['estoque', 'pedido']);
      expect(component.sujo).toBeTrue();
      expect(visoes.salvar).not.toHaveBeenCalled();

      abrir();
      component.aoEditar(detalhe(outra()));
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(throwError(() => ({ status: 404 })));
      component.salvar();
      expect(component.erro).toContain('não existe mais');
      expect(component.sujo).toBeTrue();
    });

    it('A na tela, Editar B, Usar B como padrao: o modo de edicao acaba; Cancelar edicao nao existe mais e Salvar vai para /B', async () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      component.aoUsar(minhaCom(outra({ padrao: true }), layoutCom('pedido', 'estoque')));
      expect(component.editandoVisao).toBeFalse();
      await component.cancelarEdicao();
      expect(component.visao!.code).toBe('v2');
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(of(detalhe(outra({ versao: 10 }))));
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v2', jasmine.anything());
    });

    it('excluida a visualizacao de "voltar": o modo de edicao acaba sem fallback velho', async () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      component.aoExcluida(resumo({ code: 'v1', padrao: false }));
      expect(component.editandoVisao).toBeFalse();
      expect(component.visao!.code).toBe('v2');
    });

    it('Sair da previa: confirma o descarte ANTES de emitir; "continuar editando" nao emite nem fecha', async () => {
      const a = resumo({ code: 'a', padrao: false });
      abrir(resumo(), { previaDe: a });
      component.aoEditar(detalhe(a, layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      const saidas: any[] = [];
      component.sairPrevia.subscribe(() => saidas.push(1));
      alert.escolher.and.resolveTo({ isConfirmed: false });
      await component.sairDaPrevia();
      expect(saidas).toEqual([]);
      expect(modalRef.hide).not.toHaveBeenCalled();
      expect(component.previaDe).not.toBeNull();
      expect(component.sujo).toBeTrue();

      alert.escolher.and.resolveTo({ isConfirmed: true });
      await component.sairDaPrevia();
      expect(saidas).toEqual([1]);
      expect(modalRef.hide).toHaveBeenCalledTimes(1);
    });

    it('Sair da previa durante um Salvar/acao pendente: nao faz nada', async () => {
      const a = resumo({ code: 'a', padrao: false });
      abrir(a, { previaDe: a });
      component.listaOcupada = true;
      const saidas: any[] = [];
      component.sairPrevia.subscribe(() => saidas.push(1));
      await component.sairDaPrevia();
      expect(saidas).toEqual([]);
      expect(alert.escolher).not.toHaveBeenCalled();
    });

    it('PUT de B pendente: o editor esta ocupado (a lista nao pode abrir Editar C) e Editar direto e recusado', () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      const resposta = new Subject<any>();
      visoes.atualizar.and.returnValue(resposta);
      component.salvar();
      expect(component.editorOcupado()).toBeTrue();
      component.aoEditar(detalhe(outra({ code: 'v3', nome: 'C' })));
      expect(component.visao!.code).toBe('v2');
    });

    it('409 de uma sessao anterior chegando depois de carregar outra visualizacao nao marca conflito na nova', () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      const resposta = new Subject<any>();
      visoes.atualizar.and.returnValue(resposta);
      component.salvar();
      // outra sessao do editor (ex.: recarregar/copia) entra antes da resposta
      component.visao = outra({ code: 'v3', nome: 'C' });
      (component as any).carregarLayout(layoutCom('estoque', 'pedido'));
      resposta.error({ status: 409, error: { erro: 'versao_conflitante' } });
      expect(component.conflito).toBeFalse();
      expect(component.erro).toBeNull();
      expect(component.visao!.code).toBe('v3');
    });

    it('resposta OK de sessao anterior: so a tela e atualizada; o editor atual e o modal ficam', () => {
      abrir();
      component.aoEditar(detalhe(resumo({ versao: 8 }), layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      const resposta = new Subject<any>();
      visoes.atualizar.and.returnValue(resposta);
      const exibidos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.salvar();
      component.visao = outra({ code: 'v3', nome: 'C' });
      (component as any).carregarLayout(layoutCom('estoque', 'pedido'));
      resposta.next(detalhe(resumo({ versao: 9 }), layoutCom('estoque', 'pedido')));
      expect(exibidos.length).toBe(1);
      expect(component.visao!.code).toBe('v3');
      expect(modalRef.hide).not.toHaveBeenCalled();
    });

    it('visualizacao que e a padrao E a previa: salvar atualiza a previa e tambem o estado da padrao (as duas emissoes)', () => {
      const a = resumo({ code: 'a', nome: 'A', padrao: true, versao: 2 });
      abrir(a, { previaDe: a, padraoCode: 'a' });
      component.aoEditar(detalhe(a, layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(of(detalhe({ ...a, versao: 3 }, layoutCom('estoque', 'pedido'))));
      const exibidos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.salvar();
      expect(exibidos.map((e) => [e.visao.code, e.visao.versao, e.modo])).toEqual([['a', 3, 'previa'], ['a', 3, 'padrao']]);
    });

    describe('renomear a padrao por tras de uma previa', () => {
      const a = () => resumo({ code: 'a', nome: 'A', padrao: false, versao: 2 });
      const b = (extra: any = {}) => resumo({ code: 'b', nome: 'B', padrao: true, versao: 5, ...extra });

      it('editor na previa A: o cache da padrao B (nome, versao, layout) e atualizado; o editor nao muda', () => {
        abrir(a(), { previaDe: a(), padraoCode: 'b' });
        const exibidos: any[] = [];
        component.exibir.subscribe((e) => exibidos.push(e));
        component.aoAtualizada(detalhe(b({ nome: 'B novo', versao: 6 }), layoutCom('pedido', 'estoque')));
        expect(exibidos.map((e) => [e.visao.nome, e.visao.versao, e.modo])).toEqual([['B novo', 6, 'padrao']]);
        expect(exibidos[0].layout).toEqual(layoutCom('pedido', 'estoque'));
        expect(component.visao!.code).toBe('a');
      });

      it('editor em B (previa A na tela) com rascunho: mantem o rascunho e atualiza o cache da padrao', () => {
        abrir(a(), { previaDe: a(), padraoCode: 'b' });
        component.aoEditar(detalhe(b(), layoutCom('estoque', 'pedido')));
        component.mover(0, 1);
        const exibidos: any[] = [];
        component.exibir.subscribe((e) => exibidos.push(e));
        component.aoAtualizada(detalhe(b({ nome: 'B novo', versao: 6 }), layoutCom('estoque', 'pedido')));
        expect(component.sujo).toBeTrue();
        expect(component.visao!.versao).toBe(6);
        expect(exibidos.map((e) => [e.visao.nome, e.visao.versao, e.modo])).toEqual([['B novo', 6, 'padrao']]);
      });

      it('outra visualizacao renomeada nao mexe no cache da padrao', () => {
        abrir(a(), { previaDe: a(), padraoCode: 'b' });
        const exibidos: any[] = [];
        component.exibir.subscribe((e) => exibidos.push(e));
        component.aoAtualizada(detalhe(resumo({ code: 'z', nome: 'Z' }), layoutCom('estoque')));
        expect(exibidos).toEqual([]);
      });

      it('padrao na tela e editor em outra visualizacao: o renomear chega na tela', () => {
        abrir(b(), { padraoCode: 'b' });
        component.visao = resumo({ code: 'n1', nome: 'N' });
        const exibidos: any[] = [];
        component.exibir.subscribe((e) => exibidos.push(e));
        component.aoAtualizada(detalhe(b({ nome: 'B novo', versao: 6 }), layoutCom('estoque', 'pedido')));
        expect(exibidos.map((e) => [e.visao.nome, e.modo])).toEqual([['B novo', 'padrao']]);
      });
    });

    describe('Recarregar / Salvar como copia respeitam o lock da lista', () => {
      it('lista com GET pendente (Editar C): Recarregar nao comeca', async () => {
        abrir();
        component.listaOcupada = true;
        await component.recarregarVisao();
        expect(visoes.obter).not.toHaveBeenCalled();
        expect(alert.escolher).not.toHaveBeenCalled();
      });

      it('o lock da lista chega durante a pergunta do Recarregar: revalida e nao busca nada', async () => {
        abrir();
        component.mover(0, 1);
        alert.escolher.and.callFake(() => { component.listaOcupada = true; return Promise.resolve({ isConfirmed: true }); });
        await component.recarregarVisao();
        expect(visoes.obter).not.toHaveBeenCalled();
        expect(component.trabalhando).toBeFalse();
      });

      it('Recarregar pendente: aoEditar(C) e recusado, e a resposta de B nao e perdida nem sobrescrita', async () => {
        abrir();
        const resposta = new Subject<any>();
        visoes.obter.and.returnValue(resposta);
        const p = component.recarregarVisao();
        await new Promise((r) => setTimeout(r));
        expect(component.trabalhando).toBeTrue();
        expect(component.editorOcupado()).toBeTrue();
        component.aoEditar(detalhe(outra({ code: 'v3', nome: 'C' })));
        expect(component.visao!.code).toBe('v1');
        resposta.next(detalhe(resumo({ versao: 6 }), layoutCom('pedido', 'estoque')));
        await p;
        expect(component.visao!.versao).toBe(6);
        expect(component.trabalhando).toBeFalse();
      });

      it('Salvar como copia: lock da lista bloqueia e e revalidado depois da pergunta', async () => {
        abrir();
        visoes.criar = jasmine.createSpy('criar');
        component.mover(0, 1);
        component.listaOcupada = true;
        await component.salvarComoCopia();
        expect(alert.confirmWithInput).not.toHaveBeenCalled();
        component.listaOcupada = false;
        alert.confirmWithInput.and.callFake(() => { component.listaOcupada = true; return Promise.resolve({ isConfirmed: true, value: 'X' }); });
        await component.salvarComoCopia();
        expect(visoes.criar).not.toHaveBeenCalled();
      });
    });

    it('Salvar segue desligado com calculada invalida', () => {
      abrir();
      component.aoEditar(detalhe(outra()));
      component.nova();
      expect(component.validacao.valido).toBeFalse();
      component.salvar();
      expect(visoes.atualizar).not.toHaveBeenCalled();
    });

    it('cancelar edicao restaura a visualizacao e o layout de antes (pergunta se ha alteracoes)', async () => {
      abrir();
      component.aoEditar(detalhe(outra(), layoutCom('pedido', 'estoque')));
      component.mover(0, 1);
      alert.escolher.and.resolveTo({ isConfirmed: false });
      await component.cancelarEdicao();
      expect(component.editandoVisao).toBeTrue();
      expect(component.sujo).toBeTrue();

      alert.escolher.and.resolveTo({ isConfirmed: true });
      await component.cancelarEdicao();
      expect(component.editandoVisao).toBeFalse();
      expect(component.visao!.code).toBe('v1');
      expect(component.rascunho.map((it) => it.id)).toEqual(['estoque', 'pedido']);
      expect(component.sujo).toBeFalse();
      expect(visoes.atualizar).not.toHaveBeenCalled();
    });

    it('alteracoes no modo contam como nao salvas (fechar pergunta) e excluir a editada fecha o modal', async () => {
      abrir();
      component.aoEditar(detalhe(outra()));
      component.mover(0, 1);
      alert.escolher.and.resolveTo({ isConfirmed: false });
      await expectAsync(component.confirmarFechamento()).toBeRejected();
      alert.escolher.and.resolveTo({ isConfirmed: true });
      expect(await component.liberarExclusao(outra())).toBeTrue();
      expect(alert.escolher).toHaveBeenCalledTimes(2);
      component.aoExcluida(outra());
      expect(modalRef.hide).toHaveBeenCalled();
    });
  });

  it('renomeada a que esta na tela: a tela recebe o novo nome (layout igual ao da base: adota a versao nova)', () => {
    abrir();
    const exibidos: any[] = [];
    component.exibir.subscribe((e) => exibidos.push(e));
    component.aoAtualizada(detalhe(resumo({ nome: 'Novo', versao: 6 }), component['layoutSalvo']));
    expect(component.visao!.nome).toBe('Novo');
    expect(component.visao!.versao).toBe(6);
    expect(exibidos[0].visao.nome).toBe('Novo');
    component.aoAtualizada(detalhe(resumo({ code: 'outra', nome: 'X' })));
    expect(exibidos.length).toBe(1);
  });

  describe('versao do editor (a metadata nao leva a versao do layout)', () => {
    // editor abriu na v5 com layout [estoque, pedido]; outra sessao salvou v6 com [pedido, estoque]
    const doServidor = layoutCom('pedido', 'estoque');

    it('sem alteracoes locais: adota layout E versao juntos (nunca so a versao)', () => {
      abrir();
      component.aoAtualizada(detalhe(resumo({ nome: 'Novo', versao: 7 }), doServidor));
      expect(component.visao!.versao).toBe(7);
      expect(component.rascunho.map((it) => it.id)).toEqual(['pedido', 'estoque']);
      expect(component.sujo).toBeFalse();
      expect(component.conflito).toBeFalse();
    });

    it('com alteracoes locais e layout do servidor diferente da base: o rascunho fica, a versao do editor NAO muda e Salvar fica bloqueado (conflito)', () => {
      abrir();
      component.mover(0, 1);
      const rascunho = component.rascunho.map((it) => it.id);
      component.aoAtualizada(detalhe(resumo({ nome: 'Renomeada', versao: 7 }), doServidor));
      expect(component.conflito).toBeTrue();
      expect(component.visao!.versao).toBe(5);
      expect(component.visao!.nome).toBe('Renomeada'); // metadados sim
      expect(component.rascunho.map((it) => it.id)).toEqual(rascunho);

      visoes.atualizar.and.returnValue(of(detalhe(resumo())));
      component.salvar();
      expect(visoes.atualizar).not.toHaveBeenCalled();
    });

    it('com alteracoes locais e layout do servidor IGUAL ao da base (so metadados mudaram): adota a versao e continua editando', () => {
      abrir();
      component.mover(0, 1);
      component.aoAtualizada(detalhe(resumo({ nome: 'Renomeada', versao: 6 }), component['layoutSalvo']));
      expect(component.conflito).toBeFalse();
      expect(component.visao!.versao).toBe(6);
      visoes.atualizar.and.returnValue(of(detalhe(resumo({ versao: 7 }))));
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v1', jasmine.objectContaining({ versao: 6 }));
    });

    it('Salvar sempre manda a versao BASE do editor e o servidor recusa se estiver velha (409 -> conflito)', () => {
      abrir();
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(throwError(() => ({ status: 409, error: { erro: 'versao_conflitante' } })));
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'v1', jasmine.objectContaining({ versao: 5 }));
      expect(component.conflito).toBeTrue();
      expect(component.erro).toContain('Alguém alterou');
    });

    it('nome_em_uso no salvar nao vira conflito', () => {
      abrir();
      component.mover(0, 1);
      visoes.atualizar.and.returnValue(throwError(() => ({ status: 409, error: { erro: 'nome_em_uso' } })));
      component.salvar();
      expect(component.conflito).toBeFalse();
    });

    it('recarregar (com confirmacao) busca a atual e limpa o conflito; salvar como copia guarda o rascunho numa visualizacao nova', async () => {
      abrir();
      component.mover(0, 1);
      component.conflito = true;
      alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
      await component.recarregarVisao();
      expect(visoes.obter).not.toHaveBeenCalled();

      alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: true }));
      visoes.obter.and.returnValue(of(detalhe(resumo({ versao: 8 }), doServidor)));
      await component.recarregarVisao();
      expect(component.visao!.versao).toBe(8);
      expect(component.conflito).toBeFalse();
      expect(component.sujo).toBeFalse();

      component.mover(0, 1);
      component.conflito = true;
      (visoes as any).criar = jasmine.createSpy('criar').and.returnValue(of(detalhe(resumo({ code: 'n1', nome: 'Minha copia', padrao: false, versao: 1 }))));
      alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: ' Minha copia ' }));
      await component.salvarComoCopia();
      expect((visoes as any).criar).toHaveBeenCalledWith('r', jasmine.objectContaining({ nome: 'Minha copia', visibilidade: 'PRIVADA' }));
      expect(component.visao!.code).toBe('n1');
      expect(component.conflito).toBeFalse();
    });
  });

  describe('previa e somente leitura', () => {
    it('em previa o editor e somente leitura MESMO com podeEditar: nada edita, Salvar nao grava o original', () => {
      const v = resumo({ podeEditar: true });
      abrir(v, { previaDe: v });
      expect(component.somenteLeitura).toBeTrue();
      component.mover(0, 1);
      component.rascunho[0].visivel = false;
      component.salvar();
      expect(visoes.atualizar).not.toHaveBeenCalled();
      expect(visoes.salvar).not.toHaveBeenCalled();
    });

    it('"Definir prévia como padrão" no modal: PUT /padrao e o editor passa a ser a padrao (corpo completo para a tela)', async () => {
      const v = resumo({ code: 'p1', minha: false, podeEditar: true, padrao: false });
      abrir(v, { previaDe: v });
      (visoes as any).definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom(resumo({ code: 'p1', padrao: true }))));
      const definidos: any[] = [];
      component.padraoDefinido.subscribe((m) => definidos.push(m));
      await component.definirPreviaComoPadrao();
      expect((visoes as any).definirPadrao).toHaveBeenCalledWith('r', 'p1');
      expect(definidos.length).toBe(1);
      expect(component.previaDe).toBeNull();
      expect(component.somenteLeitura).toBeFalse();
    });

    it('"Sair da prévia" avisa a tela e fecha', async () => {
      const v = resumo();
      abrir(v, { previaDe: v });
      let saiu = 0;
      component.sairPrevia.subscribe(() => saiu++);
      await component.sairDaPrevia();
      expect(saiu).toBe(1);
      expect(modalRef.hide).toHaveBeenCalled();
    });

    it('criar copia em previa tambem e oferecido; a copia e editavel', async () => {
      const v = resumo({ code: 'p1', minha: false, podeEditar: false });
      abrir(v, { previaDe: v });
      alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: 'Copia' }));
      visoes.copiar.and.returnValue(of(detalhe(resumo({ code: 'n1', nome: 'Copia', padrao: false }))));
      expect(component.editandoPrevia).toBeTrue();
      await component.criarCopia();
      expect(component.visao!.code).toBe('n1');
      // o editor edita a COPIA (editavel); a previa continua sendo a original
      expect(component.editandoPrevia).toBeFalse();
      expect(component.somenteLeitura).toBeFalse();
      expect(component.previaDe!.code).toBe('p1');
      component.mover(0, 1);
      expect(component.rascunho.map((it) => it.id)).toEqual(['pedido', 'estoque']);

      // "Definir prévia como padrão" continua apontando para a previa (p1), nunca para a copia
      (visoes as any).definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom(resumo({ code: 'p1', padrao: true }))));
      alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: true })); // copia suja: o descarte e perguntado antes
      await component.definirPreviaComoPadrao();
      expect(alert.escolher).toHaveBeenCalledTimes(1);
      expect((visoes as any).definirPadrao).toHaveBeenCalledWith('r', 'p1');

      // salvar a copia nao muda a tela (a tela mostra p1)
      component.previaDe = v;
      component.visao = resumo({ code: 'n1', padrao: false });
      (component as any).naTelaCode = 'p1';
      visoes.atualizar.and.returnValue(of(detalhe(resumo({ code: 'n1', versao: 6 }))));
      const exibidos: any[] = [];
      component.exibir.subscribe((e) => exibidos.push(e));
      component.mover(0, 1);
      component.salvar();
      expect(visoes.atualizar).toHaveBeenCalledWith('r', 'n1', jasmine.anything());
      expect(exibidos).toEqual([]);
    });
  });

  describe('acao pendente na lista e exclusoes', () => {
    it('lista ocupada (usar/previa pendente): o editor tambem fica bloqueado e o modal nao fecha no meio', async () => {
      abrir();
      component.aoOcupada(true);
      expect(component.bloqueado).toBeTrue();
      component.mover(0, 1);
      component.salvar();
      expect(visoes.atualizar).not.toHaveBeenCalled();
      await expectAsync(component.confirmarFechamento()).toBeRejected();
      component.aoOcupada(false);
      expect(component.bloqueado).toBeFalse();
      await expectAsync(component.confirmarFechamento()).toBeResolved();
    });

    it('excluir outra visualizacao nao pede nada nem fecha: o editor segue', async () => {
      abrir();
      component.mover(0, 1);
      expect(await component.liberarExclusao(resumo({ code: 'outra' }))).toBeTrue();
      expect(alert.escolher).not.toHaveBeenCalled();
    });

    it('excluir a visualizacao do editor com alteracoes pergunta ANTES do DELETE; sem alteracoes nao pergunta', async () => {
      abrir();
      expect(await component.liberarExclusao(resumo())).toBeTrue();
      component.mover(0, 1);
      alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
      expect(await component.liberarExclusao(resumo())).toBeFalse();
      alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: true }));
      expect(await component.liberarExclusao(resumo())).toBeTrue();
    });

    it('excluida a do proprio editor: a tela recarrega e o modal fecha (descarte ja confirmado)', () => {
      abrir();
      let recarregou = 0;
      component.recarregar.subscribe(() => recarregou++);
      component.aoExcluida(resumo());
      expect(recarregou).toBe(1);
      expect(modalRef.hide).toHaveBeenCalled();
      expect(alert.escolher).not.toHaveBeenCalled();
    });

    it('padrao de fundo excluida atras de uma previa: o editor (e o rascunho de OUTRA visualizacao) fica; so o estado da tela e atualizado', () => {
      const v = resumo({ code: 'p1', minha: false, podeEditar: false, padrao: false });
      abrir(v, { previaDe: v });
      let recarregou = 0; let mudou = 0;
      component.recarregar.subscribe(() => recarregou++);
      component.padraoMudou.subscribe(() => mudou++);
      component.aoExcluida(resumo({ code: 'padrao-antiga', padrao: true }));
      expect(mudou).toBe(1);
      expect(recarregou).toBe(0);
      expect(modalRef.hide).not.toHaveBeenCalled();
      expect(component.visao!.code).toBe('p1');
    });

    it('excluida a que a tela mostra (editor em outra): a tela recarrega, o editor segue', () => {
      abrir(resumo({ code: 'n1', padrao: false }), { visao: resumo({ code: 'n1', padrao: false }) });
      (component as any).naTelaCode = 'tela';
      let recarregou = 0;
      component.recarregar.subscribe(() => recarregou++);
      component.aoExcluida(resumo({ code: 'tela', padrao: true }));
      expect(recarregou).toBe(1);
      expect(modalRef.hide).not.toHaveBeenCalled();
    });

    it('excluir uma qualquer (nao padrao, nao na tela, nao do editor) nao mexe em nada', () => {
      abrir();
      let n = 0;
      component.recarregar.subscribe(() => n++);
      component.padraoMudou.subscribe(() => n++);
      component.aoExcluida(resumo({ code: 'qualquer', padrao: false }));
      expect(n).toBe(0);
      expect(modalRef.hide).not.toHaveBeenCalled();
    });
  });

  it('liberar: sem alteracoes libera; com alteracoes pergunta (Descartar libera, Continuar editando nao)', async () => {
    abrir();
    expect(await component.liberarEdicao()).toBeTrue();
    component.mover(0, 1);
    alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
    expect(await component.liberarEdicao()).toBeFalse();
    alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: true }));
    expect(await component.liberarEdicao()).toBeTrue();
  });

  it('layoutNova: null com erro de formula; objeto estavel enquanto nada muda', () => {
    abrir();
    const a = component.layoutNova;
    expect(a).not.toBeNull();
    expect(component.layoutNova).toBe(a);
    component.nova();
    expect(component.layoutNova).toBeNull();
  });
});

describe('RelatorioColunasConfigComponent: abas no DOM (a11y)', () => {
  const catalogo: CatalogoRelatorio = { id: 'r', campos: [{ id: 'estoque', rotulo: 'Estoque', tipo: 'QUANTIDADE' }] };
  let modal: BsModalService;
  const atualizar = async () => {
    TestBed.inject(ApplicationRef).tick();
    await new Promise((r) => setTimeout(r));
  };

  beforeEach(() => {
    const visoes = jasmine.createSpyObj('RelatorioVisoesService', ['salvar', 'listar']);
    visoes.listar.and.returnValue(of({ visoes: [], truncada: false }));
    TestBed.configureTestingModule({
      declarations: [RelatorioColunasConfigComponent, RelatorioVisoesListaComponent],
      imports: [FormsModule, DragDropModule],
      providers: [{ provide: AlertService, useValue: jasmine.createSpyObj('AlertService', ['escolher']) }, { provide: RelatorioVisoesService, useValue: visoes }],
    });
    modal = TestBed.inject(BsModalService);
  });

  it('depois de "Usar como padrao" a aba muda para Configurar E o foco vai para ela (nao fica no botao que sumiu)', async () => {
    const ref = abrirConfigColunas(modal, { relatorioId: 'r', catalogo, colunas: [{ id: 'estoque', visivel: true, cor: null }] });
    await atualizar();
    ref.content!.escolherAba('visoes');
    await atualizar();
    const botao = document.querySelector('#painel-visoes button') ?? document.querySelector('#aba-visoes') as HTMLElement;
    (botao as HTMLElement).focus();

    ref.content!.aoUsar({
      catalogo, layout: { v: 1, colunas: [{ id: 'estoque', visivel: true, cor: null }], calculadas: [] }, salvo: true, aviso: null,
      visao: { code: 'p1', nome: 'Da Bia', dono: 'u2', donoNome: 'Bia', visibilidade: 'PUBLICA', minha: false, podeEditar: false, padrao: true, versao: 1 },
    });
    await atualizar();
    await new Promise((r) => setTimeout(r));
    expect(ref.content!.aba).toBe('configurar');
    expect(document.activeElement!.id).toBe('aba-configurar');
    expect(document.querySelector('#aba-configurar')!.getAttribute('aria-selected')).toBe('true');

    const fechou = new Promise<void>((r) => ref.onHidden!.subscribe(() => r()));
    ref.content!.descartarEFechar();
    await fechou;
  });

  it('tablist com abas Configurar/Visualizacoes, aria-selected, paineis e botoes do rodape conforme a aba; somente leitura desabilita o editor', async () => {
    const ref = abrirConfigColunas(modal, {
      relatorioId: 'r', catalogo, colunas: [{ id: 'estoque', visivel: true, cor: null }],
      visao: { code: 'p1', nome: 'Da Bia', dono: 'u2', donoNome: 'Bia', visibilidade: 'PUBLICA', minha: false, podeEditar: false, padrao: false },
    });
    await atualizar();
    const raiz = document.querySelector('.modal-colunas-config') as HTMLElement;
    const abas = Array.from(raiz.querySelectorAll('.modal-abas [role="tab"]')) as HTMLElement[];
    expect(raiz.querySelector('[role="tablist"]')).not.toBeNull();
    expect(abas.map((a) => a.textContent!.trim())).toEqual(['Configurar', 'Visualizações']);
    expect(abas.map((a) => a.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(raiz.querySelector('#painel-configurar')!.hasAttribute('hidden')).toBeFalse();
    expect(raiz.querySelector('#painel-visoes')).toBeNull(); // lazy

    // somente leitura: aviso com "Criar copia", checkbox e Salvar desabilitados
    expect(raiz.textContent).toContain('Você não pode editar esta visualização');
    expect(Array.from(raiz.querySelectorAll('button')).some((b) => b.textContent!.trim() == 'Criar cópia')).toBeTrue();
    expect((raiz.querySelector('#coluna-estoque') as HTMLInputElement).disabled).toBeTrue();
    expect(Array.from(raiz.querySelectorAll('.modal-footer button')).map((b) => b.textContent!.trim())).toContain('Salvar');
    expect((Array.from(raiz.querySelectorAll('.modal-footer button')).find((b) => b.textContent!.trim() == 'Salvar') as HTMLButtonElement).disabled).toBeTrue();

    abas[1].click();
    await atualizar();
    expect(abas.map((a) => a.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(raiz.querySelector('#painel-visoes')!.hasAttribute('hidden')).toBeFalse();
    expect(raiz.querySelector('#painel-configurar')!.hasAttribute('hidden')).toBeTrue();
    expect(Array.from(raiz.querySelectorAll('.modal-footer button')).map((b) => b.textContent!.trim())).toEqual(['Fechar']);

    const fechou = new Promise<void>((r) => ref.onHidden!.subscribe(() => r()));
    ref.content!.descartarEFechar();
    await fechou;
  });
});

/** Lista + editor + modal REAIS juntos (BsModalService e closeInterceptor); so o HTTP e o Swal sao falsos. */
describe('Modal real com a lista de visualizacoes (integracao)', () => {
  const catalogo: CatalogoRelatorio = {
    id: 'r',
    campos: ['estoque', 'pedido'].map((id) => ({ id, rotulo: id.toUpperCase(), tipo: 'QUANTIDADE' as const })),
  };
  const resumo = (code: string, extra: any = {}) => ({
    code, nome: 'Visao ' + code, dono: 'u1', donoNome: 'Ana', visibilidade: 'PRIVADA', minha: true, podeEditar: true, padrao: false, versao: 3, ...extra,
  });
  const lista = [
    resumo('v1', { nome: 'Minha atual', padrao: true }),
    resumo('p1', { nome: 'Da Bia', minha: false, donoNome: 'Bia', visibilidade: 'PUBLICA', podeEditar: false }),
  ];
  const layoutDe2 = { v: 1 as const, colunas: [{ id: 'estoque', visivel: true, cor: null }, { id: 'pedido', visivel: true, cor: null }], calculadas: [] };
  const detalhe = (code: string) => ({ catalogo, visao: lista.find((it) => it.code == code)!, layout: layoutDe2 });

  let modal: BsModalService;
  let servico: any;
  let alert: any;
  let ref: any;

  const atualizar = async () => {
    for (let i = 0; i < 6; i++) {
      TestBed.inject(ApplicationRef).tick();
      await new Promise((r) => setTimeout(r));
    }
  };
  const clicar = async (rotulo: string) => {
    (document.querySelector(`[aria-label="${rotulo}"]`) as HTMLElement).click();
    await atualizar();
  };

  const publicas = async () => {
    (document.querySelector('#visoes-aba-publicas') as HTMLElement).click();
    await atualizar();
  };

  async function abrir(visao: any = lista[0]) {
    ref = abrirConfigColunas(modal, { relatorioId: 'r', catalogo, colunas: layoutDe2.colunas, visao });
    await atualizar();
    ref.content.escolherAba('visoes');
    await atualizar();
    return ref.content as RelatorioColunasConfigComponent;
  }
  const fechar = async () => {
    if (!document.querySelector('.modal-colunas-config')) return;
    const fechou = new Promise<void>((r) => ref.onHidden.subscribe(() => r()));
    ref.content.descartarEFechar();
    await fechou;
  };

  beforeEach(() => {
    servico = {
      listar: jasmine.createSpy('listar').and.callFake(() => of({ visoes: lista, truncada: false })),
      obter: jasmine.createSpy('obter').and.callFake((_: string, code: string) => of(detalhe(code))),
      definirPadrao: jasmine.createSpy('definirPadrao').and.callFake((_: string, code: string) => of({ ...detalhe(code), salvo: true, aviso: null })),
      excluir: jasmine.createSpy('excluir').and.returnValue(of(undefined)),
      salvar: jasmine.createSpy('salvar'),
      atualizar: jasmine.createSpy('atualizar'),
      copiar: jasmine.createSpy('copiar'),
      criar: jasmine.createSpy('criar'),
    };
    alert = {
      escolher: jasmine.createSpy('escolher').and.returnValue(Promise.resolve({ isConfirmed: true })),
      confirm: jasmine.createSpy('confirm').and.returnValue(Promise.resolve({ isConfirmed: true })),
      confirmWithInput: jasmine.createSpy('confirmWithInput'),
    };
    TestBed.configureTestingModule({
      declarations: [RelatorioColunasConfigComponent, RelatorioVisoesListaComponent],
      imports: [FormsModule, DragDropModule],
      providers: [{ provide: AlertService, useValue: alert }, { provide: RelatorioVisoesService, useValue: servico }],
    });
    modal = TestBed.inject(BsModalService);
  });
  afterEach(fechar);

  it('Usar como padrao com o editor sujo: pergunta o descarte (nao e cancelada pelo lock) e depois troca', async () => {
    const comp = await abrir();
    comp.mover(0, 1);
    expect(comp.sujo).toBeTrue();
    const definidos: any[] = [];
    comp.padraoDefinido.subscribe((m) => definidos.push(m));

    await publicas();
    await clicar('Usar Da Bia como padrão');

    expect(alert.escolher).toHaveBeenCalledTimes(1);
    expect(servico.definirPadrao).toHaveBeenCalledWith('r', 'p1');
    expect(definidos.length).toBe(1);
    expect(comp.visao!.code).toBe('p1');
    expect(comp.sujo).toBeFalse();
    expect(comp.listaOcupada).toBeFalse();
  });

  it('Usar como padrao com o editor sujo e "continuar editando": nada e chamado e o lock nao fica preso', async () => {
    alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
    const comp = await abrir();
    comp.mover(0, 1);
    await publicas();
    await clicar('Usar Da Bia como padrão');
    expect(servico.definirPadrao).not.toHaveBeenCalled();
    expect(comp.sujo).toBeTrue();
    expect(comp.listaOcupada).toBeFalse();
    expect(comp.bloqueado).toBeFalse();
  });

  it('Pre-visualizar com o editor sujo: pergunta, aplica a previa e o modal FECHA pelo interceptor real (sem segunda pergunta)', async () => {
    const comp = await abrir();
    comp.mover(0, 1);
    const exibidos: any[] = [];
    comp.exibir.subscribe((e) => exibidos.push(e));
    const fechou = new Promise<void>((r) => ref.onHidden.subscribe(() => r()));

    await publicas();
    await clicar('Pré-visualizar Da Bia');
    await fechou;

    expect(alert.escolher).toHaveBeenCalledTimes(1);
    expect(exibidos.map((e) => [e.visao.code, e.modo])).toEqual([['p1', 'previa']]);
    expect(document.querySelector('.modal-colunas-config')).toBeNull();
    expect(servico.definirPadrao).not.toHaveBeenCalled();
    expect(servico.atualizar).not.toHaveBeenCalled();
  });

  it('Pre-visualizar sem alteracoes tambem fecha o modal (lock liberado antes do hide)', async () => {
    await abrir();
    const fechou = new Promise<void>((r) => ref.onHidden.subscribe(() => r()));
    await publicas();
    await clicar('Pré-visualizar Da Bia');
    await fechou;
    expect(alert.escolher).not.toHaveBeenCalled();
    expect(document.querySelector('.modal-colunas-config')).toBeNull();
  });

  it('Excluir a visualizacao do editor com o editor sujo: confirma a exclusao, pergunta o descarte ANTES do DELETE, e fecha', async () => {
    const comp = await abrir();
    comp.mover(0, 1);
    const recarregou: any[] = [];
    comp.recarregar.subscribe(() => recarregou.push(1));
    const fechou = new Promise<void>((r) => ref.onHidden.subscribe(() => r()));
    const ordem: string[] = [];
    alert.escolher.and.callFake(() => { ordem.push('descartar'); return Promise.resolve({ isConfirmed: true }); });
    servico.excluir.and.callFake(() => { ordem.push('delete'); return of(undefined); });

    await clicar('Excluir Minha atual');
    await fechou;

    expect(ordem).toEqual(['descartar', 'delete']);
    expect(recarregou.length).toBe(1);
  });

  it('Excluir com o editor sujo e "continuar editando": nao exclui', async () => {
    alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
    const comp = await abrir();
    comp.mover(0, 1);
    await clicar('Excluir Minha atual');
    expect(servico.excluir).not.toHaveBeenCalled();
    expect(comp.sujo).toBeTrue();
    expect(document.querySelector('.modal-colunas-config')).not.toBeNull();
  });

  it('Excluir OUTRA visualizacao com o editor sujo: nao pergunta descarte, nao fecha e o rascunho fica', async () => {
    const comp = await abrir();
    comp.mover(0, 1);
    await publicas();
    // Da Bia nao tem botao Excluir (podeEditar false): o editor sujo segue intacto
    expect(document.querySelector('[aria-label="Excluir Da Bia"]')).toBeNull();
    expect(alert.escolher).not.toHaveBeenCalled();
    expect(comp.sujo).toBeTrue();
  });

  it('previa + Criar copia + rascunho sujo: "Definir prévia como padrão" pergunta o descarte ANTES do PUT (cancelar mantem a copia e o rascunho)', async () => {
    const previa = lista[1];
    ref = abrirConfigColunas(modal, { relatorioId: 'r', catalogo, colunas: layoutDe2.colunas, visao: previa, previaDe: previa });
    await atualizar();
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: 'Minha copia' }));
    servico.copiar.and.returnValue(of({ catalogo, visao: resumo('n1', { nome: 'Minha copia', versao: 1 }), layout: layoutDe2 }));
    const comp = ref.content as RelatorioColunasConfigComponent;
    const botao = (texto: string) => Array.from(document.querySelectorAll('.modal-colunas-config button')).find((b) => b.textContent!.trim() == texto) as HTMLElement;

    botao('Criar cópia').click();
    await atualizar();
    expect(comp.visao!.code).toBe('n1');
    expect(comp.editandoPrevia).toBeFalse();
    comp.mover(0, 1);
    expect(comp.sujo).toBeTrue();

    // cancelar: nada e gravado e o rascunho da copia fica
    alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: false }));
    botao('Definir prévia como padrão').click();
    await atualizar();
    expect(alert.escolher).toHaveBeenCalledTimes(1);
    expect(servico.definirPadrao).not.toHaveBeenCalled();
    expect(comp.visao!.code).toBe('n1');
    expect(comp.sujo).toBeTrue();

    // confirmar: grava a padrao (a previa, nao a copia) e o editor passa a ela
    alert.escolher.and.returnValue(Promise.resolve({ isConfirmed: true }));
    botao('Definir prévia como padrão').click();
    await atualizar();
    expect(servico.definirPadrao).toHaveBeenCalledWith('r', 'p1');
    expect(comp.visao!.code).toBe('p1');
    expect(comp.previaDe).toBeNull();
  });

  it('com uma acao da lista pendente o modal recusa fechar (interceptor), e fecha quando ela termina', async () => {
    const pendente = new Subject<any>();
    servico.definirPadrao.and.returnValue(pendente);
    const comp = await abrir();
    await publicas();
    await clicar('Usar Da Bia como padrão');
    expect(comp.listaOcupada).toBeTrue();
    ref.hide();
    await atualizar();
    expect(document.querySelector('.modal-colunas-config')).not.toBeNull();

    pendente.next({ ...detalhe('p1'), salvo: true, aviso: null });
    pendente.complete();
    await atualizar();
    expect(comp.listaOcupada).toBeFalse();
  });
});
