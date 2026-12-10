import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { BsModalService } from 'ngx-bootstrap/modal';
import { of, Subject, throwError } from 'rxjs';
import { RelatorioColunasConfigComponent } from '../../../../shared/components/relatorio-colunas/relatorio-colunas-config.component';
import { RelatorioVisoesListaComponent } from '../../../../shared/components/relatorio-colunas/relatorio-visoes-lista.component';
import { RelatorioVisoesService } from '../../../../shared/components/relatorio-colunas/relatorio-visoes.service';
import { AlertService } from '../../../../shared/service/alert.service';
import { CATALOGO_NECESSIDADE_PADRAO } from '../../modelos/necessidade-producao.model';
import { NecessidadeProducaoComponent } from './necessidade-producao.component';

/** O relatorio com o modal, a lista e o editor REAIS (BsModalService, interceptor, DOM); so HTTP e Swal sao falsos. */
describe('Necessidade: padrao x previa com o modal real (integracao)', () => {
  const resumo = (code: string, extra: any = {}) => ({
    code, nome: 'Visao ' + code, dono: 'u1', donoNome: 'Ana', visibilidade: 'PRIVADA', minha: true, podeEditar: true, padrao: false, versao: 1, ...extra,
  });
  const layoutCom = (...ids: string[]) => ({
    v: 1 as const, calculadas: [], colunas: CATALOGO_NECESSIDADE_PADRAO.campos.map((c) => ({ id: c.id, visivel: ids.includes(c.id), cor: null })),
  });
  const minhaCom = (visao: any, layout: any, aviso: string | null = null) => ({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout, salvo: true, visao, aviso });

  const velha = resumo('padrao-velha', { nome: 'Padrao velha', padrao: true });
  const A = resumo('A', { nome: 'Previa A', minha: false, donoNome: 'Bia', visibilidade: 'PUBLICA', podeEditar: false });
  const B = resumo('B', { nome: 'Previa B', minha: false, donoNome: 'Caio', visibilidade: 'PUBLICA', podeEditar: false });
  const layouts: Record<string, any> = {
    'padrao-velha': layoutCom('estoque', 'pedido'), A: layoutCom('emProducao'), B: layoutCom('semPrevisao'), sistema: layoutCom('estoque'),
  };
  const detalhe = (r: any) => ({ catalogo: CATALOGO_NECESSIDADE_PADRAO, visao: r, layout: layouts[r.code] });

  let visoes: any;
  let alert: any;
  let modal: BsModalService;
  let c: NecessidadeProducaoComponent;
  const ids = () => c.colunas.map((it) => it.campo.id);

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
  /** O modal que fechou (previa) sai do DOM so depois da animacao: abrir outro antes pegaria os botoes do antigo. */
  const semModal = async () => {
    for (let i = 0; i < 40 && document.querySelector('.modal-colunas-config'); i++) await new Promise((r) => setTimeout(r, 25));
  };
  const abrirModal = async (aba: 'minhas' | 'publicas' = 'publicas') => {
    await semModal();
    c.configurarColunas();
    await atualizar();
    const raiz = document.querySelector('.modal-colunas-config') as HTMLElement;
    (raiz.querySelector('#aba-visoes') as HTMLElement).click();
    await atualizar();
    (document.querySelector('#visoes-aba-' + aba) as HTMLElement).click();
    await atualizar();
  };
  const fecharTudo = async () => {
    const raiz = document.querySelector('.modal-colunas-config');
    if (!raiz) return;
    const ref = (c as any).configRef;
    const fechou = new Promise<void>((r) => ref.onHidden.subscribe(() => r()));
    ref.content.descartarEFechar();
    await fechou;
  };

  beforeEach(() => {
    visoes = {
      get: jasmine.createSpy('get').and.returnValue(of(minhaCom(velha, layouts['padrao-velha']))),
      listar: jasmine.createSpy('listar').and.callFake(() => of({ visoes: [velha, A, B], truncada: false })),
      obter: jasmine.createSpy('obter').and.callFake((_: string, code: string) => of(detalhe([velha, A, B].find((it) => it.code == code))))
      ,
      definirPadrao: jasmine.createSpy('definirPadrao'),
      excluir: jasmine.createSpy('excluir').and.returnValue(of(undefined)),
      salvar: jasmine.createSpy('salvar'),
      atualizar: jasmine.createSpy('atualizar'),
      copiar: jasmine.createSpy('copiar'),
      criar: jasmine.createSpy('criar'),
    };
    alert = {
      info: jasmine.createSpy('info'),
      escolher: jasmine.createSpy('escolher').and.returnValue(Promise.resolve({ isConfirmed: true })),
      confirm: jasmine.createSpy('confirm').and.returnValue(Promise.resolve({ isConfirmed: true })),
      confirmWithInput: jasmine.createSpy('confirmWithInput'),
    };
    TestBed.configureTestingModule({
      declarations: [RelatorioColunasConfigComponent, RelatorioVisoesListaComponent],
      imports: [FormsModule, DragDropModule],
      providers: [{ provide: AlertService, useValue: alert }, { provide: RelatorioVisoesService, useValue: visoes }],
    });
    modal = TestBed.inject(BsModalService);
    const service: any = jasmine.createSpyObj('NecessidadeProducaoService', ['getDepositos', 'get', 'getDetalhe']);
    service.getDepositos.and.returnValue(of([]));
    c = new NecessidadeProducaoComponent(service, alert, jasmine.createSpyObj('Router', ['createUrlTree', 'serializeUrl']), visoes, modal);
    (NecessidadeProducaoComponent as any).avisosDispensados.clear();
    c.ngOnInit();
  });
  afterEach(fecharTudo);

  it('padrao excluida durante a previa A: abre a previa B antes do reload voltar e sai da previa -> mostra a padrao NOVA (sistema), nao a excluida', async () => {
    // previa A pela lista real
    await abrirModal();
    await clicar('Pré-visualizar Previa A');
    expect(c.previa!.code).toBe('A');
    expect(ids()).toEqual(['emProducao']);

    // reabre o modal (em previa A), exclui a padrao velha (aba Minhas) e o GET /minha fica pendente
    await abrirModal('minhas');
    const reload = new Subject<any>();
    visoes.get.and.returnValue(reload);
    await clicar('Excluir Padrao velha');
    expect(visoes.excluir).toHaveBeenCalledWith('necessidade-producao', 'padrao-velha');
    expect(visoes.get).toHaveBeenCalledTimes(2); // carga inicial + reload da exclusao

    // sem esperar o reload, abre a previa B pela lista
    (document.querySelector('#visoes-aba-publicas') as HTMLElement).click();
    await atualizar();
    await clicar('Pré-visualizar Previa B');
    expect(c.previa!.code).toBe('B');

    // o reload volta: a padrao agora e o sistema; a previa B segue na tela
    reload.next(minhaCom(null, layouts['sistema']));
    await atualizar();
    expect(c.visaoPadrao).toBeNull();
    expect(c.previa!.code).toBe('B');
    expect(ids()).toEqual(['semPrevisao']);

    // sair da previa mostra a padrao mais nova
    c.sairDaPrevia();
    expect(ids()).toEqual(['estoque']);
    expect(c.nomeVisao).toBe('Colunas pessoais');
  });

  it('PUT pendente da lista bloqueia as outras escritas da padrao (banner/aviso recusados, botoes desabilitados); o ultimo a escrever vence', async () => {
    await abrirModal();
    await clicar('Pré-visualizar Previa A');
    await abrirModal();
    const pendente = new Subject<any>();
    visoes.definirPadrao.and.returnValue(pendente);
    await clicar('Usar Previa B como padrão');
    expect(c.definindoPadrao).toBeTrue();
    expect(visoes.definirPadrao).toHaveBeenCalledTimes(1);

    // outra escrita (banner/aviso) e recusada enquanto a primeira nao termina
    c.definirPreviaComoPadrao();
    c.usarPadraoDoSistema();
    expect(visoes.definirPadrao).toHaveBeenCalledTimes(1);
    // e o botao do banner dentro do modal e o "Usar" de outra linha ficam desabilitados
    const botoes = Array.from(document.querySelectorAll('.modal-colunas-config button')).filter((b) => /Definir prévia como padrão|Usar .* como padrão/.test(b.textContent!.trim() + (b.getAttribute('aria-label') ?? '')));
    expect(botoes.length).toBeGreaterThan(0);
    botoes.forEach((b) => expect((b as HTMLButtonElement).disabled).toBeTrue());

    pendente.next(minhaCom({ ...B, padrao: true, minha: false }, layouts['B']));
    pendente.complete();
    await atualizar();
    expect(c.definindoPadrao).toBeFalse();
    expect(c.visaoPadrao!.code).toBe('B');
    expect(c.previa).toBeNull();
    expect((document.querySelector('[aria-label="Usar Previa A como padrão"]') as HTMLButtonElement).disabled).toBeFalse();
  });

  it('respostas fora de ordem (GET atrasado depois do PUT que terminou) nao desfazem a padrao', async () => {
    await abrirModal();
    await clicar('Pré-visualizar Previa A');
    const get = new Subject<any>();
    visoes.get.and.returnValue(get);
    c.carregarVisao(); // GET a caminho
    visoes.definirPadrao.and.returnValue(of(minhaCom({ ...A, padrao: true, minha: false }, layouts['A'])));
    c.definirPreviaComoPadrao();
    get.next(minhaCom(velha, layouts['padrao-velha']));
    await atualizar();
    expect(c.visaoPadrao!.code).toBe('A');
    expect(ids()).toEqual(['emProducao']);
  });

  it('PUT /padrao que FALHA depois de invalidar um GET pendente: limpa a escrita, busca /minha de novo e o carregando sempre termina (Colunas volta)', async () => {
    const primeiro = new Subject<any>();
    visoes.get.and.returnValue(primeiro);
    c.carregarVisao(); // GET a caminho
    expect(c.carregandoVisao).toBeTrue();

    visoes.definirPadrao.and.returnValue(throwError(() => ({ status: 500 })));
    const segundo = new Subject<any>();
    visoes.get.calls.reset();
    visoes.get.and.returnValue(segundo);
    c.usarPadraoDoSistema();
    expect(c.definindoPadrao).toBeFalse();
    expect(c.erroPadrao).toBeTruthy();
    expect(visoes.get).toHaveBeenCalledTimes(1); // GET novo, geracao nova
    expect(c.carregandoVisao).toBeTrue();

    // o GET velho (invalidado) nao mexe em nada; o novo encerra o carregando
    primeiro.next(minhaCom(velha, layouts['padrao-velha']));
    expect(c.carregandoVisao).toBeTrue();
    segundo.next(minhaCom(null, layouts['sistema']));
    expect(c.carregandoVisao).toBeFalse();
    expect(c.visaoCarregada).toBeTrue();
    expect(ids()).toEqual(['estoque']);
  });

  it('PUT falhou e o GET novo tambem falha: carregando termina e nao fica preso', () => {
    visoes.definirPadrao.and.returnValue(throwError(() => ({ status: 500 })));
    visoes.get.and.returnValue(throwError(() => ({ status: 500 })));
    c.usarPadraoDoSistema();
    expect(c.carregandoVisao).toBeFalse();
    expect(c.definindoPadrao).toBeFalse();
  });

  it('salvar a padrao no modal (exibir) com um GET a caminho: o carregando termina (o GET nao vai mais aplicar)', () => {
    const get = new Subject<any>();
    visoes.get.and.returnValue(get);
    c.carregarVisao();
    expect(c.carregandoVisao).toBeTrue();
    (c as any).aplicarExibicao({ visao: velha, layout: layouts['padrao-velha'], modo: 'padrao' });
    expect(c.carregandoVisao).toBeFalse();
    get.next(minhaCom(null, layouts['sistema']));
    expect(c.visaoPadrao!.code).toBe('padrao-velha');
  });

  it('Colunas nao abre com uma escrita da padrao pendente (modal nao leva previa/padrao velhas) e abre depois', async () => {
    await abrirModal();
    await clicar('Pré-visualizar Previa A');
    await semModal();
    const pendente = new Subject<any>();
    visoes.definirPadrao.and.returnValue(pendente);
    c.definirPreviaComoPadrao(); // banner da tela
    expect(c.definindoPadrao).toBeTrue();

    c.configurarColunas();
    await atualizar();
    expect(document.querySelector('.modal-colunas-config')).toBeNull();

    pendente.next(minhaCom({ ...A, padrao: true, minha: false }, layouts['A']));
    pendente.complete();
    await atualizar();
    c.configurarColunas();
    await atualizar();
    const modalAberto = (c as any).configRef.content;
    expect(document.querySelector('.modal-colunas-config')).not.toBeNull();
    expect(modalAberto.previaDe).toBeNull(); // a previa virou a padrao; nada de previa velha re-ativada
    expect(modalAberto.visao.code).toBe('A');
  });
});

