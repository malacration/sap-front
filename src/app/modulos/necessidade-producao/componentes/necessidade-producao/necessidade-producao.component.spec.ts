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
});
