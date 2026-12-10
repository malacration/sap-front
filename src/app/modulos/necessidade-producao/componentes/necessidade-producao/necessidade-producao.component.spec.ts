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
