import { of, Subject, throwError } from 'rxjs';
import { NecessidadeProducaoComponent } from './necessidade-producao.component';
import { CATALOGO_NECESSIDADE_PADRAO, DepositoNecessidade, NecessidadeProducaoLinha } from '../../modelos/necessidade-producao.model';

describe('NecessidadeProducaoComponent', () => {
  const depositos: DepositoNecessidade[] = [
    { whsCode: '500.01', whsName: 'PRODUTO ACABADO', filial: 2, filialNome: 'Matriz', estoque: 19780 },
    { whsCode: '500.05', whsName: 'NAO CONFORMIDADE', filial: 2, filialNome: 'Matriz', estoque: 323 },
    { whsCode: '502.06', whsName: 'REVENDA CD PVH', filial: 11, filialNome: 'Filial RO', estoque: 1589 },
    { whsCode: 'teste', whsName: 'TESTE', filial: 0, filialNome: null, estoque: 0 },
  ];

  const linha = (
    itemCode: string, estoque: number, pedido: number, semPrevisao = 0,
    linha: string | null = 'premium', linhaNome: string | null = 'OX PREMIUM', linhaOrdem: number | null = 4,
    emProducao = 0,
  ): NecessidadeProducaoLinha => ({
    itemCode, itemName: itemCode, grupo: null, linha, linhaNome, linhaOrdem, unidade: null, estoque, pedido,
    contratoVendaFutura: 0, semPrevisao, emProducao, emCarregamento: 0,
  });

  const resultado = (linhas: NecessidadeProducaoLinha[]) => ({
    linhas, depositos: ['500.01', '502.06'], filiais: [11], depositosExcluidos: [], utilizacoesSimplesFaturamento: [16],
  });

  let service: jasmine.SpyObj<any>;
  let router: jasmine.SpyObj<any>;
  let visoes: jasmine.SpyObj<any>;
  let modal: jasmine.SpyObj<any>;
  let component: NecessidadeProducaoComponent;

  beforeEach(() => {
    service = jasmine.createSpyObj('NecessidadeProducaoService', ['getDepositos', 'get', 'getDetalhe']);
    service.getDepositos.and.returnValue(of(depositos));
    router = jasmine.createSpyObj('Router', ['createUrlTree', 'serializeUrl']);
    visoes = jasmine.createSpyObj('RelatorioVisoesService', ['get']);
    visoes.get.and.returnValue(throwError(() => new Error('sem visao')));
    modal = jasmine.createSpyObj('BsModalService', ['show']);
    component = new NecessidadeProducaoComponent(service, jasmine.createSpyObj('AlertService', ['info']), router, visoes, modal);
    component.ngOnInit();
  });

  it('lista as filiais com venda e agrupa os depositos por filial', () => {
    expect(component.opcoesFiliais.map((it) => it.value)).toEqual(['2', '11']);
    expect(component.gruposDepositos.map((it) => it.options.length)).toEqual([2, 1, 1]);
  });

  it('filial marcada nao limita os depositos: venda da filial contra estoque da fabrica + filial', () => {
    service.get.and.returnValue(of(resultado([])));
    component.aoSelecionarDepositos(['500.01', '502.06']);
    component.aoSelecionarFiliais(['11']);

    expect(component.gruposDepositos.length).toBe(3);
    expect(component.depositosSelecionados).toEqual(['500.01', '502.06']);

    component.gerar();
    expect(service.get.calls.mostRecent().args[0]).toEqual(jasmine.objectContaining({ filiais: [11], depositos: ['500.01', '502.06'] }));
  });

  it('agrupa pela linha de produto na ordem do SAP, sem linha por ultimo, com subtotais', () => {
    service.get.and.returnValue(of(resultado([
      linha('A', 5, 50),
      linha('B', 10, 0, 0, null, null, null),
      linha('C', 100, 10, 0, 'mega', 'OX MEGA', 2),
      linha('D', 1, 20),
    ])));
    component.gerar();

    expect(component.grupos.map((it) => it.nome)).toEqual(['OX MEGA', 'OX PREMIUM', 'Sem linha']);
    const premium = component.grupos[1];
    expect(premium.linhas.map((it) => it.itemCode)).toEqual(['A', 'D']);
    expect(premium.totais.get('estoque')).toBe(6);
    expect(premium.totais.get('pedido')).toBe(70);
  });

  it('clique na celula abre o detalhe com a faixa e as filiais escolhidas ao gerar (nao as de agora) e leva o mesmo filtro para a nova aba', () => {
    service.get.and.returnValue(of(resultado([linha('A', 5, 50)])));
    service.getDetalhe.and.returnValue(of({ itemCode: 'A', detalhe: 'PEDIDO', documentos: [], filiais: [11], total: 0 }));
    component.aoSelecionarFiliais(['11']);
    component.gerar();
    component.aoSelecionarFiliais(['2']);
    component.itemDe = 'PAC0000001';

    component.abrirDetalhe(component.linhas[0], 'PEDIDO');
    expect(service.getDetalhe).toHaveBeenCalledWith({
      itemCode: 'A', detalhe: 'PEDIDO', filiais: [11], itemDe: 'PAC0000000', itemAte: 'PAC9999999',
    });
    expect(component.detalhe?.itemCode).toBe('A');

    router.serializeUrl.and.returnValue('/producao/necessidade-producao/detalhe?itemCode=A');
    spyOn(window, 'open');
    component.abrirDetalheNovaAba();
    expect(router.createUrlTree).toHaveBeenCalledWith(['/producao/necessidade-producao/detalhe'], {
      queryParams: {
        itemCode: 'A', detalhe: 'PEDIDO', filiais: [11], depositos: undefined, itemDe: 'PAC0000000', itemAte: 'PAC9999999', nome: 'A',
      },
    });
    expect(window.open).toHaveBeenCalledWith('/producao/necessidade-producao/detalhe?itemCode=A', '_blank', 'noopener');
  });

  it('sem filial escolhida o detalhe nao manda filiais (o backend resolve como na consulta)', () => {
    service.get.and.returnValue(of(resultado([linha('A', 5, 50)])));
    service.getDetalhe.and.returnValue(of({ itemCode: 'A', detalhe: 'PEDIDO', documentos: [], filiais: [11], total: 0 }));
    component.gerar();

    component.abrirDetalhe(component.linhas[0], 'PEDIDO');
    expect(service.getDetalhe.calls.mostRecent().args[0].filiais).toEqual([]);
  });

  it('manda as filiais como numero e mantem a ordem do backend', () => {
    service.get.and.returnValue(of(resultado([linha('B', 100, 10), linha('A', 5, 50), linha('C', 0, 0)])));
    component.aoSelecionarFiliais(['11']);
    component.gerar();

    expect(service.get.calls.mostRecent().args[0].filiais).toEqual([11]);
    expect(component.linhas.map((it) => it.itemCode)).toEqual(['B', 'A']);

    component.ocultarSemMovimento = false;
    expect(component.linhas.map((it) => it.itemCode)).toEqual(['B', 'A', 'C']);
    expect(component.totais().get('estoque')).toBe(105);
  });

  it('ocultar sem movimento considera a coluna em producao, mesmo oculta', () => {
    service.get.and.returnValue(of(resultado([linha('A', 0, 0, 0, 'premium', 'OX PREMIUM', 4, 7), linha('B', 0, 0)])));
    component.layout = component.layout.map((it) => ({ ...it, visivel: it.id != 'emProducao' }));
    (component as any).montarColunas();
    component.gerar();

    expect(component.linhas.map((it) => it.itemCode)).toEqual(['A']);
  });

  describe('configurar colunas', () => {
    const abrir = () => {
      const salvou = new Subject<any>();
      const onHidden = new Subject<void>();
      const content = jasmine.createSpyObj('conteudo', ['descartarEFechar', 'confirmarFechamento']);
      content.salvou = salvou;
      modal.show.and.returnValue({ content, onHidden });
      component.visaoCarregada = true;
      component.configurarColunas();
      return { salvou, onHidden, content };
    };
    const layoutServidor = {
      v: 1, calculadas: [],
      colunas: [{ id: 'emProducao', visivel: true, cor: null }, { id: 'estoque', visivel: true, cor: null }],
    };

    it('so edita depois de carregar a visao; falha mantem o padrao sem editar e "tentar novamente" refaz o GET', () => {
      const pendente = new Subject<any>();
      visoes.get.and.returnValue(pendente);
      component.ngOnInit();
      component.configurarColunas();
      expect(component.visaoCarregada).toBeFalse();
      expect(modal.show).not.toHaveBeenCalled();

      pendente.error(new Error('x'));
      expect(component.visaoErro).toBeTrue();
      expect(component.visaoCarregada).toBeFalse();
      expect(component.colunas.length).toBe(7);
      component.configurarColunas();
      expect(modal.show).not.toHaveBeenCalled();

      visoes.get.and.returnValue(of({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutServidor, salvo: true }));
      component.carregarVisao();
      expect(component.visaoErro).toBeFalse();
      expect(component.visaoCarregada).toBeTrue();
      expect(component.colunas[0].campo.id).toBe('emProducao');
      modal.show.and.returnValue({ content: { salvou: new Subject() }, onHidden: new Subject() });
      component.configurarColunas();
      expect(modal.show).toHaveBeenCalled();
    });

    it('depois de salvar a tela mostra o layout gravado, sem recarregar', () => {
      const { salvou } = abrir();
      salvou.next(layoutServidor);
      expect(component.colunas.map((it) => it.campo.id).slice(0, 2)).toEqual(['emProducao', 'estoque']);
    });

    it('a assinatura morre quando o modal fecha: gravacao tardia nao mexe na tela', () => {
      const { salvou, onHidden } = abrir();
      onHidden.next();
      salvou.next(layoutServidor);
      expect(component.colunas[0].campo.id).toBe('grupo');
    });

    it('canDeactivate: sem modal sai; com modal segue a decisao do descarte (cancelar mantem a rota; salvando bloqueia)', async () => {
      expect(component.podeSair()).toBeTrue();

      const { content } = abrir();
      content.confirmarFechamento.and.rejectWith(new Error('descarte recusado'));
      expect(await component.podeSair()).toBeFalse();

      content.confirmarFechamento.and.resolveTo();
      expect(await component.podeSair()).toBeTrue();
    });

    it('ao destruir a tela com o modal aberto, solta a assinatura e fecha o modal', () => {
      const { salvou, content } = abrir();
      component.ngOnDestroy();
      expect(content.descartarEFechar).toHaveBeenCalled();
      salvou.next(layoutServidor);
      expect(component.colunas[0].campo.id).toBe('grupo');
    });
  });

  describe('colunas do usuario', () => {
    const rotulos = () => component.colunas.map((it) => it.campo.rotulo);

    it('sem visao carregada usa o catalogo padrao completo, sem A fabricar', () => {
      expect(rotulos()).toEqual(['Grupo', 'Estoque', 'Pedido', 'Contrato', 'Sem previsão', 'Em produção', 'Em carregamento']);
    });

    it('segue a ordem e a visibilidade do layout salvo; id desconhecido e campo sem leitor nao viram coluna', () => {
      const catalogo = {
        id: 'necessidade-producao',
        campos: [
          ...CATALOGO_NECESSIDADE_PADRAO.campos,
          { id: 'constructor', rotulo: 'Nao existe', tipo: 'TEXTO' as const },
        ],
      };
      visoes.get.and.returnValue(of({
        catalogo, salvo: true,
        layout: {
          v: 1, calculadas: [],
          colunas: [
            { id: 'emProducao', visivel: true, cor: null },
            { id: 'estoque', visivel: false, cor: null },
            { id: 'pedido', visivel: true, cor: null },
            { id: 'constructor', visivel: true, cor: null },
            { id: 'inexistente', visivel: true, cor: null },
          ],
        },
      }));
      component.ngOnInit();

      expect(rotulos()).toEqual(['Em produção', 'Pedido', 'Grupo', 'Contrato', 'Sem previsão', 'Em carregamento']);
    });

    it('subtotais e total somam so as colunas de quantidade visiveis', () => {
      service.get.and.returnValue(of(resultado([linha('A', 5, 50, 3, 'premium', 'OX PREMIUM', 4, 2), linha('B', 1, 0, 0, 'premium', 'OX PREMIUM', 4, 8)])));
      component.layout = component.layout.map((it) => ({ ...it, visivel: ['grupo', 'estoque', 'emProducao'].includes(it.id) }));
      (component as any).montarColunas();
      component.gerar();

      const total = component.totais();
      expect([...total.keys()]).toEqual(['estoque', 'emProducao']);
      expect(total.get('estoque')).toBe(6);
      expect(total.get('emProducao')).toBe(10);
      expect(component.grupos[0].totais.get('emProducao')).toBe(10);
    });

    describe('colunas calculadas', () => {
      const calc = (id: string, formula: string, casas = 2, cor: string | null = null) => ({ id, nome: id.toUpperCase(), formula, cor, casas });
      const layoutCom = (calculadas: any[]) => ({
        v: 1 as const,
        colunas: [...CATALOGO_NECESSIDADE_PADRAO.campos.map((c) => ({ id: c.id, visivel: true, cor: null })), ...calculadas.map((c) => ({ id: c.id, visivel: true, cor: null }))],
        calculadas,
      });
      const carregar = (calculadas: any[]) => {
        visoes.get.and.returnValue(of({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutCom(calculadas), salvo: true }));
        component.ngOnInit();
      };
      const gerar = (...linhas: NecessidadeProducaoLinha[]) => {
        service.get.and.returnValue(of(resultado(linhas)));
        component.gerar();
      };

      it('soma que estoura (Infinity) vira estado de erro, sem mostrar infinito; o "*" das linhas excluidas continua', () => {
        carregar([calc('c_dobro', '{estoque} * 2'), calc('c_razao', '{estoque} / {pedido}')]);
        gerar(linha('A', 1e308, 1), linha('B', 1e308, 0));
        const dobro = component.colunas.find((it) => it.campo.id == 'c_dobro')!;
        const razao = component.colunas.find((it) => it.campo.id == 'c_razao')!;
        // 2e308 por linha ja e NAO_FINITO: as duas linhas ficam fora e a soma fica 0, com 2 erros
        expect(component.textoErro(dobro, component.linhas[0])).toBeTruthy();
        expect(component.totais().get('c_dobro')).toBe(0);
        expect(component.errosCalculadas().get('c_dobro')).toBe(2);
        // 1e308 + 1e308 nas fixas estoura a soma
        expect(component.totais().get('estoque')).toBe(Infinity);
        expect(component.totalInvalido(component.totais().get('estoque'))).toBeTrue();
        expect(component.totalInvalido(5)).toBeFalse();
        expect(component.totalInvalido(undefined)).toBeFalse();
        // razao: A = 1e308, B em erro (pedido 0)
        expect(component.errosCalculadas().get('c_razao')).toBe(1);
        expect(component.totalInvalido(component.totais().get('c_razao'))).toBeFalse();
      });

      it('soma de calculadas que estoura sem linha em erro tambem e invalida', () => {
        carregar([calc('c_a', '{estoque} / 1')]);
        gerar(linha('A', 1e308, 0), linha('B', 1e308, 0));
        expect(component.errosCalculadas().get('c_a')).toBe(0);
        expect(component.totalInvalido(component.totais().get('c_a'))).toBeTrue();
        expect(component.grupos[0].erros.get('c_a')).toBe(0);
      });

      it('totais, grupos e linhas ficam em cache enquanto nada muda e refazem quando muda', () => {
        carregar([calc('c_a', '{estoque} + 1')]);
        gerar(linha('A', 1, 0), linha('B', 0, 0));
        const grupos = component.grupos;
        expect(component.grupos).toBe(grupos);
        expect(component.totais()).toBe(component.totais());
        expect(component.linhas.length).toBe(1);

        component.ocultarSemMovimento = false;
        expect(component.grupos).not.toBe(grupos);
        expect(component.linhas.length).toBe(2);

        const antes = component.grupos;
        (component as any).montarColunas();
        expect(component.grupos).not.toBe(antes);
        gerar(linha('C', 5, 5));
        expect(component.linhas.map((it) => it.itemCode)).toEqual(['C']);
      });

      it('a ordem de calculo e feita uma vez por layout, nao por linha', () => {
        carregar([calc('c_b', '{c_a} * 2'), calc('c_a', '{estoque} + 1')]);
        expect((component as any).ordemCalculo).toEqual(['c_a', 'c_b']);
        gerar(linha('A', 1, 0), linha('B', 2, 0));
        const col = component.colunas.find((it) => it.campo.id == 'c_b')!;
        expect(component.linhas.map((l) => col.ler(l))).toEqual([4, 6]);
      });

      it('desenha a coluna calculada depois das fixas e calcula por linha', () => {
        carregar([calc('c_saldo', '{estoque} - {pedido}', 1)]);
        gerar(linha('A', 100, 30), linha('B', 10, 25));
        const col = component.colunas.at(-1)!;
        expect(col.campo.rotulo).toBe('C_SALDO');
        expect(col.calculada).toBeTruthy();
        expect(component.linhas.map((l) => col.ler(l))).toEqual([70, -15]);
        expect(component.celulaNumero(col, 70)).toBe('70,0');
      });

      it('erro vira marcador com texto, nunca 0, e fica fora da soma com "*"', () => {
        carregar([calc('c_razao', '{estoque} / {pedido}')]);
        gerar(linha('A', 100, 50), linha('B', 10, 0), linha('C', 30, 10));
        const col = component.colunas.at(-1)!;
        const [a, b, c] = component.linhas;
        expect(col.ler(a)).toBe(2);
        expect(col.ler(b)).toBeNull();
        expect(component.textoErro(col, b)).toBe('Divisão por zero');
        expect(component.textoErro(col, a)).toBeNull();
        // soma das linhas (2 + 3), sem a linha em erro
        expect(component.totais().get('c_razao')).toBe(5);
        expect(component.errosCalculadas().get('c_razao')).toBe(1);
        expect(component.grupos[0].totais.get('c_razao')).toBe(5);
        expect(component.grupos[0].erros.get('c_razao')).toBe(1);
        expect(component.textoErrosTotal(1)).toBe('1 linha com erro fora da soma');
        expect(component.textoErrosTotal(2)).toBe('2 linhas com erro fora da soma');
      });

      it('calculada que depende de outra e de coluna fixa oculta', () => {
        carregar([calc('c_a', '{estoque} + {pedido}'), calc('c_b', '{c_a} * 2')]);
        component.layout = component.layout.map((it) => ({ ...it, visivel: it.id == 'c_b' }));
        (component as any).montarColunas();
        gerar(linha('A', 1, 2));
        expect(component.colunas.map((it) => it.campo.id)).toEqual(['c_b']);
        expect(component.colunas[0].ler(component.linhas[0])).toBe(6);
      });

      it('coluna de erro propaga DEPENDENCIA e a celula nao mostra 0', () => {
        carregar([calc('c_a', '1 / 0'), calc('c_b', '{c_a} + 1')]);
        gerar(linha('A', 1, 2));
        const b = component.colunas.at(-1)!;
        expect(component.textoErro(b, component.linhas[0])).toContain('erro');
        expect(b.ler(component.linhas[0])).toBeNull();
      });

      it('formula que cita campo de texto ou desconhecido da erro, sem ler a linha por chave arbitraria', () => {
        carregar([calc('c_a', '{grupo} + {constructor}')]);
        gerar(linha('A', 1, 2));
        expect(component.textoErro(component.colunas.at(-1)!, component.linhas[0])).toBeTruthy();
      });

      it('cor propria vira estilo de cabecalho e celula, com texto de contraste', () => {
        carregar([calc('c_a', '1', 0, '#003366'), calc('c_b', '1', 0, null)]);
        const [a, b] = component.colunas.slice(-2);
        expect(component.estiloCabecalho(a)).toEqual({ 'background-color': '#003366', color: '#ffffff' });
        expect(component.estiloCelula(a)).toEqual({ 'background-color': '#00336626' });
        expect(component.estiloCabecalho(b)).toBeNull();
        expect(component.estiloCelula(b)).toBeNull();
      });

      it('"Colunas" leva as calculadas e a primeira linha como amostra', () => {
        carregar([calc('c_a', '{estoque}')]);
        gerar(linha('A', 7, 3));
        modal.show.and.returnValue({ content: { salvou: new Subject() }, onHidden: new Subject() });
        component.configurarColunas();
        const estado = modal.show.calls.mostRecent().args[1].initialState;
        expect(estado.calculadas.map((it: any) => it.id)).toEqual(['c_a']);
        expect(estado.amostra).toEqual(jasmine.objectContaining({ estoque: 7, pedido: 3 }));
      });

      it('depois de salvar a tela mostra as calculadas novas', () => {
        const salvou = new Subject<any>();
        modal.show.and.returnValue({ content: { salvou }, onHidden: new Subject() });
        visoes.get.and.returnValue(of({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutCom([]), salvo: true }));
        component.ngOnInit();
        gerar(linha('A', 5, 1));
        component.configurarColunas();
        salvou.next(layoutCom([calc('c_novo', '{estoque} * 2')]));
        expect(component.colunas.at(-1)!.ler(component.linhas[0])).toBe(10);
      });
    });

    it('em producao leva os depositos do relatorio no detalhe; pedido nao', () => {
      service.get.and.returnValue(of(resultado([linha('A', 5, 50)])));
      service.getDetalhe.and.returnValue(of({ itemCode: 'A', detalhe: 'EM_PRODUCAO', documentos: [], filiais: [11], total: 0 }));
      component.gerar();

      component.abrirDetalhe(component.linhas[0], 'EM_PRODUCAO');
      expect(service.getDetalhe).toHaveBeenCalledWith({
        itemCode: 'A', detalhe: 'EM_PRODUCAO', filiais: [], itemDe: 'PAC0000000', itemAte: 'PAC9999999', depositos: ['500.01', '502.06'],
      });

      component.abrirDetalhe(component.linhas[0], 'PEDIDO');
      expect(service.getDetalhe.calls.mostRecent().args[0].depositos).toBeUndefined();

      service.getDetalhe.calls.reset();
      component.abrirDetalhe(component.linhas[0], 'QUALQUER');
      expect(service.getDetalhe).not.toHaveBeenCalled();
    });
  });

  describe('visualizacoes (padrao, previa, aviso)', () => {
    const resumo = (extra: any = {}) => ({
      code: 'v1', nome: 'Minha padrao', dono: 'u1', donoNome: 'Ana', visibilidade: 'PRIVADA', minha: true, podeEditar: true, padrao: true, versao: 1, ...extra,
    });
    const layoutCom = (ids: string[]) => ({
      v: 1 as const, calculadas: [], colunas: CATALOGO_NECESSIDADE_PADRAO.campos.map((c) => ({ id: c.id, visivel: ids.includes(c.id), cor: null })),
    });
    const carregar = (extra: any = {}) => {
      visoes.get.and.returnValue(of({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutCom(['estoque', 'pedido']), salvo: true, visao: resumo(), aviso: null, ...extra }));
      component.ngOnInit();
    };
    const ids = () => component.colunas.map((it) => it.campo.id);
    const minhaCom = (visao: any, ids2: string[], aviso: string | null = null) => ({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutCom(ids2), salvo: true, visao, aviso });
    /** Abre o "modal" falso com todos os outputs; devolve os subjects e o initialState que o relatorio passou. */
    const abrirModal = () => {
      const c = { salvou: new Subject<any>(), exibir: new Subject<any>(), recarregar: new Subject<any>(), padraoDefinido: new Subject<any>(), padraoMudou: new Subject<void>(), sairPrevia: new Subject<void>(), previaExcluida: new Subject<void>() };
      modal.show.and.returnValue({ content: c, onHidden: new Subject() });
      component.configurarColunas();
      return { ...c, estado: modal.show.calls.mostRecent().args[1].initialState };
    };
    const emPrevia = (code = 'p1', layoutIds = ['emProducao']) =>
      (component as any).aplicarExibicao({ visao: resumo({ code, nome: 'Previa ' + code, padrao: false, minha: false, podeEditar: false }), layout: layoutCom(layoutIds), modo: 'previa' });

    beforeEach(() => {
      (NecessidadeProducaoComponent as any).avisosDispensados.clear();
      try { sessionStorage.clear(); } catch { /* sem storage */ }
    });

    it('aviso aparece uma vez por sessao: dispensado, nao volta nas proximas cargas (memoria e sessionStorage)', () => {
      const texto = 'Sua visualização padrão foi excluída; usando o padrão do sistema.';
      carregar({ aviso: texto, visao: null });
      expect(component.aviso).toBe(texto);
      component.dispensarAviso();
      expect(component.aviso).toBeNull();
      expect(sessionStorage.getItem('visao-aviso:necessidade-producao:' + texto)).toBe('1');
      carregar({ aviso: texto, visao: null });
      expect(component.aviso).toBeNull();
      // outra aba/sessao em memoria nova: o sessionStorage ainda lembra
      (NecessidadeProducaoComponent as any).avisosDispensados.clear();
      carregar({ aviso: texto, visao: null });
      expect(component.aviso).toBeNull();
      // aviso diferente aparece
      carregar({ aviso: 'Outro aviso.', visao: null });
      expect(component.aviso).toBe('Outro aviso.');
    });

    it('sem sessionStorage o aviso ainda e lembrado em memoria', () => {
      spyOn(Storage.prototype, 'setItem').and.throwError('bloqueado');
      spyOn(Storage.prototype, 'getItem').and.throwError('bloqueado');
      carregar({ aviso: 'Aviso X', visao: null });
      component.dispensarAviso();
      carregar({ aviso: 'Aviso X', visao: null });
      expect(component.aviso).toBeNull();
    });

    it('"Usar padrão do sistema" chama PUT /padrao null, aplica a resposta e o aviso some', () => {
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom(null, ['estoque'], 'Aviso que repetiria')));
      carregar({ aviso: 'Aviso que repetiria', visao: null });
      component.usarPadraoDoSistema();
      expect(visoes.definirPadrao).toHaveBeenCalledWith('necessidade-producao', null);
      expect(component.aviso).toBeNull();
      expect(component.visaoPadrao).toBeNull();
      expect(ids()).toEqual(['estoque']);
    });

    it('mostra o nome da minha padrao e o aviso do backend, que o usuario dispensa', () => {
      carregar({ aviso: 'Sua visualização padrão foi excluída; usando o padrão do sistema.', visao: null });
      expect(component.nomeVisao).toBe('Colunas pessoais');
      expect(component.aviso).toContain('foi excluída');
      component.dispensarAviso();
      expect(component.aviso).toBeNull();
      carregar();
      expect(component.nomeVisao).toBe('Minha padrao');
      expect(component.aviso).toBeNull();
    });

    it('previa muda so a tela: badge/nome da previa, nada e gravado; "Sair da prévia" volta a padrao', () => {
      visoes.definirPadrao = jasmine.createSpy('definirPadrao');
      visoes.salvar = jasmine.createSpy('salvar');
      carregar();
      const dela = resumo({ code: 'p1', nome: 'Da Bia', donoNome: 'Bia', minha: false, podeEditar: false, padrao: false });
      (component as any).aplicarExibicao({ visao: dela, layout: layoutCom(['emProducao']), modo: 'previa' });
      expect(ids()).toEqual(['emProducao']);
      expect(component.previa).toEqual(dela);
      expect(component.nomeVisao).toBe('Da Bia');
      expect(component.visaoPadrao!.code).toBe('v1');

      component.sairDaPrevia();
      expect(component.previa).toBeNull();
      expect(ids()).toEqual(['estoque', 'pedido']);
      expect(component.nomeVisao).toBe('Minha padrao');
      expect(visoes.definirPadrao).not.toHaveBeenCalled();
      expect(visoes.salvar).not.toHaveBeenCalled();
    });

    it('"Definir prévia como padrão" grava a padrao e recarrega a que vale; so ai a previa deixa de existir', () => {
      carregar();
      const dela = resumo({ code: 'p1', nome: 'Da Bia', minha: false, podeEditar: false, padrao: false });
      (component as any).aplicarExibicao({ visao: dela, layout: layoutCom(['emProducao']), modo: 'previa' });
      // o PUT /padrao responde o corpo do GET /minha: a tela o aplica sem outro GET
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom({ ...dela, padrao: true }, ['emProducao'])));
      visoes.get.calls.reset();
      component.definirPreviaComoPadrao();
      expect(visoes.get).not.toHaveBeenCalled();
      expect(visoes.definirPadrao).toHaveBeenCalledWith('necessidade-producao', 'p1');
      expect(component.previa).toBeNull();
      expect(component.visaoPadrao!.code).toBe('p1');
      expect(ids()).toEqual(['emProducao']);
    });

    it('falha ao definir a previa como padrao: mensagem clara e a previa continua', () => {
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(throwError(() => ({ status: 404 })));
      carregar();
      const dela = resumo({ code: 'p1', minha: false, podeEditar: false, padrao: false });
      (component as any).aplicarExibicao({ visao: dela, layout: layoutCom(['emProducao']), modo: 'previa' });
      component.definirPreviaComoPadrao();
      expect(component.erroPadrao).toContain('não existe mais');
      expect(component.previa).toEqual(dela);
      expect(component.definindoPadrao).toBeFalse();
    });

    it('salvar a padrao no modal (exibir modo padrao) atualiza a padrao SEM tirar uma previa da tela; o modal recebe visao e previaDe', () => {
      carregar();
      emPrevia('p1');
      const m = abrirModal();
      expect(m.estado.previaDe.code).toBe('p1');
      expect(m.estado.visao.code).toBe('p1');
      expect(typeof m.estado.definirPadrao).toBe('function');
      expect(typeof m.estado.padraoEmUso).toBe('function');

      m.exibir.next({ visao: resumo({ code: 'p2' }), layout: layoutCom(['pedido']), modo: 'padrao' });
      expect(component.previa!.code).toBe('p1');
      expect(component.visaoPadrao!.code).toBe('p2');
      expect(ids()).toEqual(['emProducao']);
      component.sairDaPrevia();
      expect(ids()).toEqual(['pedido']);
    });

    it('GET /minha atrasado (resposta em ordem trocada) nao sobrescreve o que ja foi aplicado depois', () => {
      carregar();
      const primeira = new Subject<any>(); const segunda = new Subject<any>();
      visoes.get.and.returnValues(primeira, segunda);
      component.carregarVisao();
      component.carregarVisao();
      segunda.next(minhaCom(resumo({ code: 'nova' }), ['pedido']));
      primeira.next(minhaCom(resumo({ code: 'velha' }), ['estoque']));
      expect(component.visaoPadrao!.code).toBe('nova');
      expect(ids()).toEqual(['pedido']);
      expect(component.carregandoVisao).toBeFalse();
    });

    it('GET /minha que ficou para tras nao desfaz um PUT /padrao ("Usar padrao do sistema") que terminou antes', () => {
      carregar({ aviso: 'Aviso', visao: resumo({ code: 'antiga' }) });
      const atrasado = new Subject<any>();
      visoes.get.and.returnValue(atrasado);
      component.carregarVisao();
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom(null, ['estoque'])));
      component.usarPadraoDoSistema();
      expect(component.visaoPadrao).toBeNull();
      atrasado.next(minhaCom(resumo({ code: 'antiga' }), ['pedido'], 'Aviso'));
      expect(component.visaoPadrao).toBeNull();
      expect(component.aviso).toBeNull();
      expect(ids()).toEqual(['estoque']);
    });

    it('reload de fundo atrasado nao sobrescreve a padrao que o modal acabou de definir (escreverPadrao)', () => {
      carregar();
      const atrasado = new Subject<any>();
      visoes.get.and.returnValue(atrasado);
      const m = abrirModal();
      m.padraoMudou.next(); // GET /minha a caminho
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom(resumo({ code: 'p2' }), ['pedido'])));
      m.estado.definirPadrao('p2').subscribe();
      atrasado.next(minhaCom(resumo({ code: 'v1' }), ['estoque']));
      expect(component.visaoPadrao!.code).toBe('p2');
      expect(ids()).toEqual(['pedido']);
    });

    it('erro de um GET /minha superado e ignorado (nao mostra "tentar novamente" por cima do estado novo)', () => {
      carregar();
      const velha = new Subject<any>(); const nova = new Subject<any>();
      visoes.get.and.returnValues(velha, nova);
      component.carregarVisao();
      component.carregarVisao();
      nova.next(minhaCom(resumo({ code: 'ok' }), ['pedido']));
      velha.error({ status: 500 });
      expect(component.visaoErro).toBeFalse();
      expect(component.visaoPadrao!.code).toBe('ok');
    });

    it('"usar como padrao" pelo modal passa por escreverPadrao: aplica o corpo completo, some o aviso antigo e a previa', () => {
      carregar({ aviso: 'Aviso velho', visao: null });
      emPrevia('p1');
      const m = abrirModal();
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(of(minhaCom(resumo({ code: 'p2' }), ['pedido'], 'Aviso que o backend ainda repetiria')));
      m.estado.definirPadrao('p2').subscribe();
      expect(visoes.definirPadrao).toHaveBeenCalledWith('necessidade-producao', 'p2');
      expect(component.aviso).toBeNull();
      expect(component.visaoPadrao!.code).toBe('p2');
      expect(component.previa).toBeNull();
      expect(ids()).toEqual(['pedido']);
      expect(component.definindoPadrao).toBeFalse();
    });

    it('UMA escrita da padrao por vez: com o PUT do banner pendente, o da lista e recusado e os botoes ficam desabilitados', () => {
      carregar();
      emPrevia('p1');
      const pendente = new Subject<any>();
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(pendente);
      const m = abrirModal();
      component.definirPreviaComoPadrao();
      expect(component.definindoPadrao).toBeTrue();
      expect(m.estado.padraoEmUso()).toBeTrue();

      let erro: any;
      m.estado.definirPadrao('p2').subscribe({ error: (e: any) => (erro = e) });
      expect(visoes.definirPadrao).toHaveBeenCalledTimes(1);
      expect(erro.error.mensagem).toContain('em andamento');
      component.usarPadraoDoSistema();
      expect(visoes.definirPadrao).toHaveBeenCalledTimes(1);

      pendente.next(minhaCom(resumo({ code: 'p1', padrao: true }), ['emProducao']));
      pendente.complete();
      expect(component.definindoPadrao).toBeFalse();
      expect(m.estado.padraoEmUso()).toBeFalse();
      expect(component.visaoPadrao!.code).toBe('p1');
    });

    it('so depois do primeiro PUT terminar o segundo pode comecar, e o ultimo a escrever vence', () => {
      carregar();
      const a = new Subject<any>(); const b = new Subject<any>();
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValues(a, b);
      component.usarPadraoDoSistema();
      component.usarPadraoDoSistema(); // recusado
      a.next(minhaCom(null, ['estoque'])); a.complete();
      component.usarPadraoDoSistema();
      b.next(minhaCom(resumo({ code: 'z' }), ['pedido'])); b.complete();
      expect(visoes.definirPadrao).toHaveBeenCalledTimes(2);
      expect(component.visaoPadrao!.code).toBe('z');
    });

    it('GET /minha iniciado durante o PUT nao desfaz o resultado do PUT (o PUT invalida os GET ao terminar)', () => {
      carregar();
      const put = new Subject<any>(); const get = new Subject<any>();
      visoes.definirPadrao = jasmine.createSpy('definirPadrao').and.returnValue(put);
      component.usarPadraoDoSistema();
      visoes.get.and.returnValue(get);
      component.carregarVisao(); // pode ter lido antes do commit
      put.next(minhaCom(null, ['estoque'])); put.complete();
      get.next(minhaCom(resumo({ code: 'antiga' }), ['pedido']));
      expect(component.visaoPadrao).toBeNull();
      expect(ids()).toEqual(['estoque']);
    });

    it('padrao excluida durante a previa A: o reload volta mesmo depois de abrir a previa B; sair da previa mostra a padrao NOVA (sistema)', () => {
      carregar({ visao: resumo({ code: 'padrao-velha' }) });
      emPrevia('A', ['emProducao']);
      const m = abrirModal();
      const reload = new Subject<any>();
      visoes.get.and.returnValue(reload);
      m.padraoMudou.next(); // a padrao foi excluida: GET /minha a caminho
      emPrevia('B', ['pedido']); // abre a previa B antes de o reload voltar
      reload.next(minhaCom(null, ['estoque'], null)); // sistema
      expect(component.visaoPadrao).toBeNull();
      expect(component.previa!.code).toBe('B');
      expect(ids()).toEqual(['pedido']); // a previa B continua na tela
      component.sairDaPrevia();
      expect(component.visaoPadrao).toBeNull();
      expect(ids()).toEqual(['estoque']); // padrao mais nova, nao a excluida
    });

    it('padrao de fundo mudou atras de uma previa: atualiza a padrao e MANTEM a previa na tela; sem previa aplica tudo', () => {
      carregar();
      const dela = resumo({ code: 'p1', minha: false, podeEditar: false, padrao: false });
      (component as any).aplicarExibicao({ visao: dela, layout: layoutCom(['emProducao']), modo: 'previa' });
      const padraoMudou = new Subject<void>();
      modal.show.and.returnValue({ content: { salvou: new Subject(), exibir: new Subject(), recarregar: new Subject(), padraoDefinido: new Subject(), padraoMudou, sairPrevia: new Subject() }, onHidden: new Subject() });
      component.configurarColunas();
      visoes.get.and.returnValue(of(minhaCom(null, ['estoque'], null)));
      padraoMudou.next();
      expect(component.previa).toEqual(dela);
      expect(component.visaoPadrao).toBeNull();
      expect(ids()).toEqual(['emProducao']);
      component.sairDaPrevia();
      expect(ids()).toEqual(['estoque']);

      (component as any).previa = null;
      visoes.get.and.returnValue(of(minhaCom(resumo({ code: 'v7' }), ['pedido'])));
      padraoMudou.next();
      expect(component.visaoPadrao!.code).toBe('v7');
      expect(ids()).toEqual(['pedido']);
    });

    it('"Sair da prévia" pedido pelo modal volta a padrao', () => {
      carregar();
      (component as any).aplicarExibicao({ visao: resumo({ code: 'p1', padrao: false }), layout: layoutCom(['emProducao']), modo: 'previa' });
      const sairPrevia = new Subject<void>();
      modal.show.and.returnValue({ content: { salvou: new Subject(), exibir: new Subject(), recarregar: new Subject(), padraoDefinido: new Subject(), padraoMudou: new Subject(), sairPrevia }, onHidden: new Subject() });
      component.configurarColunas();
      sairPrevia.next();
      expect(component.previa).toBeNull();
      expect(ids()).toEqual(['estoque', 'pedido']);
    });

    it('o modal pediu recarregar com mensagem (padrao mudou em outra aba): busca /minha e mostra a mensagem como aviso', () => {
      carregar();
      const m = abrirModal();
      visoes.get.calls.reset();
      visoes.get.and.returnValue(of({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutCom(['pedido']), salvo: true, visao: resumo({ code: 'v9' }), aviso: null }));
      m.recarregar.next('A visualização padrão mudou em outra aba. Recarregue.');
      expect(visoes.get).toHaveBeenCalledTimes(1);
      expect(component.aviso).toBe('A visualização padrão mudou em outra aba. Recarregue.');
      expect(component.visaoPadrao!.code).toBe('v9');
      expect(ids()).toEqual(['pedido']);
      // so uma vez
      carregar();
      expect(component.aviso).toBeNull();
    });

    it('recarregar pedido pelo modal NAO tira a previa; a previa so sai quando ela mesma foi excluida (previaExcluida)', () => {
      carregar();
      emPrevia('p1', ['emProducao']);
      const m = abrirModal();
      visoes.get.and.returnValue(of({ catalogo: CATALOGO_NECESSIDADE_PADRAO, layout: layoutCom(['estoque']), salvo: false, visao: null, aviso: 'Sua visualização foi excluída.' }));
      m.recarregar.next(undefined);
      expect(component.previa!.code).toBe('p1');
      expect(ids()).toEqual(['emProducao']);
      expect(component.aviso).toContain('excluída');

      m.previaExcluida.next();
      expect(component.previa).toBeNull();
      expect(ids()).toEqual(['estoque']);
    });
  });
});
