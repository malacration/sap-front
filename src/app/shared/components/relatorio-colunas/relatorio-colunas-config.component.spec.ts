import { ElementRef } from '@angular/core';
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
