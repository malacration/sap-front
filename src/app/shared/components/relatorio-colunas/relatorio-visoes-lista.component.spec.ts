import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Observable, of, throwError } from 'rxjs';
import { AlertService } from '../../service/alert.service';
import { VisaoDetalhe, VisaoRelatorio, VisaoResumo } from './relatorio-colunas.model';
import { RelatorioVisoesListaComponent } from './relatorio-visoes-lista.component';
import { RelatorioVisoesService } from './relatorio-visoes.service';

const resumo = (code: string, extra: Partial<VisaoResumo> = {}): VisaoResumo => ({
  code, nome: 'Visao ' + code, dono: 'u1', donoNome: 'Ana', visibilidade: 'PRIVADA', minha: true, podeEditar: true, padrao: false, versao: 3, ...extra,
});
const minhaCom = (v: VisaoResumo) => ({ catalogo: { id: 'r', campos: [] }, layout: { v: 1 as const, colunas: [], calculadas: [] }, salvo: true, visao: v, aviso: null });
const detalhe = (v: VisaoResumo, versao = 4): VisaoDetalhe => ({
  catalogo: { id: 'r', campos: [] }, visao: { ...v, versao }, layout: { v: 1, colunas: [], calculadas: [] },
});

describe('RelatorioVisoesListaComponent', () => {
  const lista = [
    resumo('m1', { nome: 'Producao', padrao: true }),
    resumo('m2', { nome: 'Comercial', visibilidade: 'PUBLICA' }),
    resumo('p1', { nome: 'Da Bia', minha: false, donoNome: 'Bia', visibilidade: 'PUBLICA', podeEditar: false }),
    resumo('p2', { nome: 'Do Caio', minha: false, donoNome: 'Caio', visibilidade: 'PUBLICA', podeEditar: true }), // admin
  ];
  let servico: jasmine.SpyObj<RelatorioVisoesService>;
  let alert: jasmine.SpyObj<AlertService>;
  let c: RelatorioVisoesListaComponent;

  beforeEach(() => {
    servico = jasmine.createSpyObj('RelatorioVisoesService', ['listar', 'obter', 'criar', 'atualizar', 'excluir', 'copiar', 'definirPadrao']);
    servico.listar.and.returnValue(of({ visoes: lista, truncada: false }));
    alert = jasmine.createSpyObj('AlertService', ['confirm', 'confirmWithInput']);
    c = new RelatorioVisoesListaComponent(servico, alert);
    c.relatorioId = 'r';
    c.ngOnInit();
  });

  it('separa Minhas de Publicas (so as dos outros) e filtra pela busca em nome ou dono', () => {
    expect(c.minhas.map((it) => it.code)).toEqual(['m1', 'm2']);
    expect(c.publicas.map((it) => it.code)).toEqual(['p1', 'p2']);
    c.busca = 'bia';
    expect(c.publicas.map((it) => it.code)).toEqual(['p1']);
    c.busca = 'COMERC';
    expect(c.minhas.map((it) => it.code)).toEqual(['m2']);
  });

  it('lista de publicas truncada: a nota aparece so na aba Publicas', async () => {
    servico.listar.and.returnValue(of({ visoes: lista, truncada: true }));
    c.recarregar();
    expect(c.truncada).toBeTrue();
  });

  it('abas por teclado: setas, Home e End', () => {
    const tecla = (key: string) => { const e = new KeyboardEvent('keydown', { key, cancelable: true }); c.aoTeclarAba(e); return e; };
    expect(tecla('ArrowRight').defaultPrevented).toBeTrue();
    expect(c.aba).toBe('publicas');
    tecla('ArrowLeft');
    expect(c.aba).toBe('minhas');
    tecla('End');
    expect(c.aba).toBe('publicas');
    tecla('Home');
    expect(c.aba).toBe('minhas');
    expect(tecla('a').defaultPrevented).toBeFalse();
  });

  it('usar como padrao: libera o editor, define e usa o corpo da resposta do PUT /padrao (sem outro GET)', async () => {
    servico.definirPadrao.and.returnValue(of(minhaCom(resumo('p1', { padrao: true }))));
    const emitido: VisaoRelatorio[] = [];
    c.usar.subscribe((d) => emitido.push(d));
    await c.usarComoPadrao(lista[2]);
    expect(servico.definirPadrao).toHaveBeenCalledWith('r', 'p1');
    expect(emitido.map((d) => d.visao.code)).toEqual(['p1']);
    expect(servico.obter).not.toHaveBeenCalled();
  });

  it('usar como padrao: se a resposta nao trouxer a visao, busca o detalhe', async () => {
    servico.definirPadrao.and.returnValue(of({ ...minhaCom(resumo('p1')), visao: null }));
    servico.obter.and.returnValue(of(detalhe(resumo('p1'))));
    const emitido: VisaoRelatorio[] = [];
    c.usar.subscribe((d) => emitido.push(d));
    await c.usarComoPadrao(lista[2]);
    expect(emitido.length).toBe(1);
    expect(servico.obter).toHaveBeenCalled();
  });

  it('usar como padrao com alteracoes nao salvas e "continuar editando": nada acontece', async () => {
    c.liberar = () => Promise.resolve(false);
    await c.usarComoPadrao(lista[2]);
    expect(servico.definirPadrao).not.toHaveBeenCalled();
  });

  it('pre-visualizar NAO grava nada: so le a visualizacao e emite', async () => {
    servico.obter.and.returnValue(of(detalhe(resumo('p1'))));
    const emitido: VisaoDetalhe[] = [];
    c.previsualizar.subscribe((d) => emitido.push(d));
    await c.pre(lista[2]);
    expect(emitido.length).toBe(1);
    expect(servico.definirPadrao).not.toHaveBeenCalled();
    expect(servico.atualizar).not.toHaveBeenCalled();
    expect(servico.criar).not.toHaveBeenCalled();
    expect(servico.copiar).not.toHaveBeenCalled();
    expect(servico.excluir).not.toHaveBeenCalled();
  });

  it('editar: libera o editor, le o detalhe (com a versao) e emite sem gravar nada', async () => {
    servico.obter.and.returnValue(of(detalhe(resumo('m2'), 7)));
    const emitido: VisaoDetalhe[] = [];
    c.editar.subscribe((d) => emitido.push(d));
    await c.editarVisao(lista[1]);
    expect(emitido.map((d) => [d.visao.code, d.visao.versao])).toEqual([['m2', 7]]);
    expect(servico.atualizar).not.toHaveBeenCalled();
    expect(servico.definirPadrao).not.toHaveBeenCalled();

    c.liberar = () => Promise.resolve(false);
    await c.editarVisao(lista[1]);
    expect(emitido.length).toBe(1);
  });

  it('editor gravando: nenhuma acao da lista comeca (Editar C durante o PUT de B) e a pergunta e revalidada depois de respondida', async () => {
    servico.obter.and.returnValue(of(detalhe(resumo('m2'), 7)));
    const emitido: VisaoDetalhe[] = [];
    c.editar.subscribe((d) => emitido.push(d));
    let ocupado = true;
    c.editorOcupado = () => ocupado;
    await c.editarVisao(lista[1]);
    expect(servico.obter).not.toHaveBeenCalled();

    // O editor comeca a gravar enquanto a pergunta do descarte esta aberta.
    ocupado = false;
    c.liberar = () => { ocupado = true; return Promise.resolve(true); };
    await c.editarVisao(lista[1]);
    expect(servico.obter).not.toHaveBeenCalled();
    expect(emitido).toEqual([]);
    expect(c.ocupado).toBeFalse();
  });

  it('copiar pede o nome, cria a copia e leva para Minhas com aviso', async () => {
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: '  Minha Bia ' } as any));
    servico.copiar.and.returnValue(of(detalhe(resumo('n1'))));
    c.aba = 'publicas';
    await c.copiar(lista[2]);
    expect(servico.copiar).toHaveBeenCalledWith('r', 'p1', 'Minha Bia');
    expect(c.aba).toBe('minhas');
    expect(c.info).toContain('Minha Bia');
  });

  it('copiar cancelado no nome nao chama o backend', async () => {
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: false } as any));
    await c.copiar(lista[2]);
    expect(servico.copiar).not.toHaveBeenCalled();
  });

  it('renomear manda a versao que a lista mostra e atualiza', async () => {
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: 'Novo nome' } as any));
    servico.atualizar.and.returnValue(of(detalhe({ ...lista[0], nome: 'Novo nome' }, 4)));
    const emitido: VisaoDetalhe[] = [];
    c.atualizada.subscribe((v) => emitido.push(v));
    await c.renomear(lista[0]);
    expect(servico.atualizar).toHaveBeenCalledWith('r', 'm1', { versao: 3, nome: 'Novo nome' });
    expect(servico.obter).not.toHaveBeenCalled();
    expect(emitido[0].visao.nome).toBe('Novo nome');
    expect(emitido[0].layout).toBeDefined();
  });

  it('sem versao na lista, busca a do detalhe', async () => {
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: 'Outro' } as any));
    servico.obter.and.returnValue(of(detalhe(lista[0], 9)));
    servico.atualizar.and.returnValue(of(detalhe(lista[0], 10)));
    await c.renomear({ ...lista[0], versao: undefined });
    expect(servico.atualizar).toHaveBeenCalledWith('r', 'm1', { versao: 9, nome: 'Outro' });
  });

  it('nome invalido (vazio, 61 caracteres, controle/invisivel) nem chega ao backend; nome aparado', async () => {
    for (const ruim of ['   ', 'x'.repeat(61), 'Sal\u200bdo', 'a\tb']) {
      alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: ruim } as any));
      await c.copiar(lista[2]);
      expect(servico.copiar).not.toHaveBeenCalled();
      expect(c.erro).toBeTruthy();
    }
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: '\u00A0Ok\u3000' } as any));
    servico.copiar.and.returnValue(of(detalhe(resumo('n1'))));
    await c.copiar(lista[2]);
    expect(servico.copiar).toHaveBeenCalledWith('r', 'p1', 'Ok');
  });

  it('tornar publica nao pergunta; tornar privada confirma (usuarios com ela de padrao voltam ao padrao do sistema)', async () => {
    servico.atualizar.and.returnValue(of(detalhe({ ...lista[0], visibilidade: 'PUBLICA' }, 4)));
    await c.alternarVisibilidade(lista[0]);
    expect(alert.confirm).not.toHaveBeenCalled();
    expect(servico.atualizar).toHaveBeenCalledWith('r', 'm1', { versao: 3, visibilidade: 'PUBLICA' });

    alert.confirm.and.returnValue(Promise.resolve({ isConfirmed: false } as any));
    servico.atualizar.calls.reset();
    await c.alternarVisibilidade(lista[1]);
    expect(alert.confirm).toHaveBeenCalledTimes(1);
    expect(servico.atualizar).not.toHaveBeenCalled();
  });

  it('excluir pede confirmacao; confirmado exclui e avisa; recusado nao faz nada', async () => {
    alert.confirm.and.returnValue(Promise.resolve({ isConfirmed: false } as any));
    await c.excluirVisao(lista[1]);
    expect(servico.excluir).not.toHaveBeenCalled();

    alert.confirm.and.returnValue(Promise.resolve({ isConfirmed: true } as any));
    servico.excluir.and.returnValue(of(undefined));
    const emitido: VisaoResumo[] = [];
    c.excluida.subscribe((v) => emitido.push(v));
    await c.excluirVisao(lista[1]);
    expect(servico.excluir).toHaveBeenCalledWith('r', 'm2');
    expect(emitido.map((v) => v.code)).toEqual(['m2']);
  });

  it('excluir pergunta ao editor ANTES do DELETE: "continuar editando" cancela tudo', async () => {
    alert.confirm.and.returnValue(Promise.resolve({ isConfirmed: true } as any));
    servico.excluir.and.returnValue(of(undefined));
    c.liberarExclusao = jasmine.createSpy('liberarExclusao').and.returnValue(Promise.resolve(false));
    const emitido: VisaoResumo[] = [];
    c.excluida.subscribe((v) => emitido.push(v));
    await c.excluirVisao(lista[1]);
    expect(c.liberarExclusao).toHaveBeenCalledWith(lista[1]);
    expect(servico.excluir).not.toHaveBeenCalled();
    expect(emitido).toEqual([]);
  });

  it('o lock so comeca depois da pergunta de descarte: durante ela o editor ainda nao esta ocupado', async () => {
    const eventos: boolean[] = [];
    c.ocupadoMudou.subscribe((b) => eventos.push(b));
    let durante: boolean[] = [];
    c.liberar = () => { durante = [...eventos]; return Promise.resolve(true); };
    servico.definirPadrao.and.returnValue(of(minhaCom(resumo('p1'))));
    await c.usarComoPadrao(lista[2]);
    expect(durante).toEqual([]);
    expect(eventos).toEqual([true, false]);
  });

  it('avisa o modal quando uma acao comeca e termina (o editor trava junto)', async () => {
    const eventos: boolean[] = [];
    c.ocupadoMudou.subscribe((b) => eventos.push(b));
    servico.obter.and.returnValue(of(detalhe(resumo('p1'))));
    await c.pre(lista[2]);
    expect(eventos).toEqual([true, false]);
  });

  it('resposta que chega depois de fechar o modal (destruida) nao emite nada', async () => {
    let chegou!: (v: any) => void;
    servico.definirPadrao.and.returnValue(new Observable((o) => { chegou = (v) => { o.next(v); o.complete(); }; }));
    const usados: any[] = [];
    c.usar.subscribe((m) => usados.push(m));
    const acao = c.usarComoPadrao(lista[2]);
    await Promise.resolve(); await Promise.resolve();
    c.ngOnDestroy();
    chegou(minhaCom(resumo('p1')));
    await acao;
    expect(usados).toEqual([]);
  });

  it('nova visualizacao: privada, com o layout do editor; sem layout (editor com erro) nao cria', async () => {
    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: 'Nova' } as any));
    servico.criar.and.returnValue(of(detalhe(resumo('n2'))));
    await c.nova();
    expect(servico.criar).not.toHaveBeenCalled();

    c.layoutNova = { v: 1, colunas: [], calculadas: [] };
    await c.nova();
    expect(servico.criar).toHaveBeenCalledWith('r', { nome: 'Nova', visibilidade: 'PRIVADA', layout: c.layoutNova });
  });

  it('erros 403, 404 e 409 viram mensagem clara; 404 e 409 recarregam a lista', async () => {
    alert.confirm.and.returnValue(Promise.resolve({ isConfirmed: true } as any));
    servico.listar.calls.reset();
    servico.excluir.and.returnValue(throwError(() => ({ status: 403 })));
    await c.excluirVisao(lista[1]);
    expect(c.erro).toContain('permissão');
    expect(servico.listar).not.toHaveBeenCalled();

    servico.excluir.and.returnValue(throwError(() => ({ status: 404 })));
    await c.excluirVisao(lista[1]);
    expect(c.erro).toContain('não existe mais');
    expect(servico.listar).toHaveBeenCalledTimes(1);

    alert.confirmWithInput.and.returnValue(Promise.resolve({ isConfirmed: true, value: 'X' } as any));
    servico.atualizar.and.returnValue(throwError(() => ({ status: 409, error: { erro: 'versao_conflitante' } })));
    await c.renomear(lista[0]);
    expect(c.erro).toContain('Alguém alterou');
    expect(c.erro).toContain('Recarregue');
    expect(servico.listar).toHaveBeenCalledTimes(2);

    // 409 nome_em_uso e outra coisa
    servico.atualizar.and.returnValue(throwError(() => ({ status: 409, error: { erro: 'nome_em_uso', mensagem: 'x' } })));
    await c.renomear(lista[0]);
    expect(c.erro).toBe('Já existe uma visualização sua com esse nome.');
  });

  it('uma acao por vez: enquanto ocupado as outras sao ignoradas', async () => {
    let liberou!: (v: boolean) => void;
    c.liberar = () => new Promise<boolean>((r) => (liberou = r));
    servico.definirPadrao.and.returnValue(of(minhaCom(resumo('p1'))));
    const primeira = c.usarComoPadrao(lista[2]);
    // a pergunta (descartar alteracoes) vem ANTES do lock
    expect(c.ocupado).toBeFalse();
    await c.pre(lista[3]);
    expect(servico.obter).not.toHaveBeenCalled();
    liberou(true);
    await primeira;
    expect(c.ocupado).toBeFalse();
    expect(servico.definirPadrao).toHaveBeenCalledTimes(1);
  });
});

describe('RelatorioVisoesListaComponent: botoes conforme a permissao (DOM)', () => {
  const lista = [
    resumo('m1', { nome: 'Minha' }),
    resumo('p1', { nome: 'Da Bia', minha: false, donoNome: 'Bia', visibilidade: 'PUBLICA', podeEditar: false }),
    resumo('p2', { nome: 'Do Caio', minha: false, donoNome: 'Caio', visibilidade: 'PUBLICA', podeEditar: true }),
  ];

  async function render() {
    const servico = jasmine.createSpyObj('RelatorioVisoesService', ['listar']);
    servico.listar.and.returnValue(of({ visoes: lista, truncada: false }));
    TestBed.configureTestingModule({
      declarations: [RelatorioVisoesListaComponent],
      imports: [FormsModule],
      providers: [{ provide: RelatorioVisoesService, useValue: servico }, { provide: AlertService, useValue: jasmine.createSpyObj('AlertService', ['confirm']) }],
    });
    const fixture = TestBed.createComponent(RelatorioVisoesListaComponent);
    fixture.componentInstance.relatorioId = 'r';
    fixture.detectChanges();
    return fixture;
  }
  const rotulos = (el: HTMLElement) => Array.from(el.querySelectorAll('button')).map((b) => b.getAttribute('aria-label') ?? '');
  const itens = (el: HTMLElement) => Array.from(el.querySelectorAll('li.visao-item')) as HTMLElement[];

  it('minha: tudo; publica de outro sem permissao: so usar, previa e copiar', async () => {
    const f = await render();
    const el = f.nativeElement as HTMLElement;
    const minha = rotulos(itens(el)[0]);
    expect(minha.some((t) => t.startsWith('Editar '))).toBeTrue();
    expect(minha.some((t) => t.startsWith('Renomear'))).toBeTrue();
    expect(minha.some((t) => t.startsWith('Tornar pública'))).toBeTrue();
    expect(minha.some((t) => t.startsWith('Excluir'))).toBeTrue();

    f.componentInstance.escolherAba('publicas');
    f.detectChanges();
    const [bia, caio] = itens(el).map(rotulos);
    expect(bia.map((t) => t.split(' ')[0])).toEqual(['Usar', 'Pré-visualizar', 'Copiar']);
    // admin numa publica de outro: renomeia e exclui, mas nao muda a visibilidade (so o dono)
    expect(caio.some((t) => t.startsWith('Editar '))).toBeTrue();
    expect(bia.some((t) => t.startsWith('Editar'))).toBeFalse();
    expect(caio.some((t) => t.startsWith('Renomear'))).toBeTrue();
    expect(caio.some((t) => t.startsWith('Excluir'))).toBeTrue();
    expect(caio.some((t) => t.startsWith('Tornar'))).toBeFalse();
  });

  it('nota "lista de publicas truncada" so na aba Publicas e so quando truncada', async () => {
    const f = await render();
    const el = f.nativeElement as HTMLElement;
    f.componentInstance.escolherAba('publicas');
    f.detectChanges();
    expect(el.textContent).not.toContain('truncada');
    f.componentInstance.truncada = true;
    f.detectChanges();
    expect(el.textContent).toContain('Lista de públicas truncada; refine a busca.');
    f.componentInstance.escolherAba('minhas');
    f.detectChanges();
    expect(el.textContent).not.toContain('truncada');
  });

  it('tablist com role/aria-selected e tabindex rovante', async () => {
    const f = await render();
    const el = f.nativeElement as HTMLElement;
    const abas = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLElement[];
    expect(el.querySelector('[role="tablist"]')).not.toBeNull();
    expect(abas.map((a) => a.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    expect(abas.map((a) => a.getAttribute('tabindex'))).toEqual(['0', '-1']);
    expect(el.querySelector('[role="tabpanel"]')!.getAttribute('aria-labelledby')).toBe('visoes-aba-minhas');
  });
});
