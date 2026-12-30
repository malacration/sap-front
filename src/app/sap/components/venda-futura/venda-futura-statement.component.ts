import { Component, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { BranchSelectComponent } from '../../../modulos/sap-shared/componentes/branch/branch-select.component';
import { BusinesPartnerSearchComponent } from '../../../modulos/sap-shared/componentes/busines-partner-search/busines-partner-search.component';
import { AuthService } from '../../../shared/service/auth.service';
import { Page } from '../../model/page.model';
import { Column } from '../../../shared/components/table/column.model';
import { ActionReturn } from '../../../shared/components/action/action.model';
import { VendaFuturaService } from '../../service/venda-futura.service';
import { VendaFutura } from '../../model/venda/venda-futura';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { finalize } from 'rxjs/operators';
import { ParameterService } from '../../../shared/service/parameter.service';
import { AlertService } from '../../../shared/service/alert.service';
import { mensagemErroVendaFutura } from './mensagem-erro';
import { FutureDeliverySalesService } from '../../service/FutureDeliverySales.service';
import { DocumentLines } from '../../model/markting/future-delivery-sales';
import { VendaFuturaSingleComponent } from './single/single.component';
import { Option } from '../../model/form/option';
import { ReplaceFilial } from '../../../utils/replaceFilial';
import {
  combinacaoImpossivel, FILTROS_CONTRATO, FiltrosContratos, filtrosDaUrl, filtrosParaUrl, semFiltros, SituacaoFiltro, STATUS_CONTRATO,
  statusEmTexto, StatusFiltro, todosOsStatus, valeTodos,
} from './filtros-contratos';
import { UsuarioAtualService } from '../../../modulos/sap-shared/_services/usuario-atual.service';

/** Handlebars escapa os textos. Os dois primeiros problemas ficam a vista; os demais, num toque. */
const SITUACAO_HTML = `<div class="situacao-contrato">{{value.status}}
{{#each value.avisos}}<span class="badge badge-pill {{classe}}">{{texto}}</span> {{/each}}
{{#each value.problemas}}<small class="d-block">{{this}}</small>{{/each}}
{{#if value.outros.length}}<details><summary><small>e mais {{value.outros.length}}</small></summary>
{{#each value.outros}}<small class="d-block">{{this}}</small>{{/each}}</details>{{/if}}
{{#if value.naoConferido}}<small class="d-block text-muted">Problemas não conferidos agora</small>{{/if}}</div>`;

@Component({
    selector: 'app-venda-futura-statement',
    templateUrl: './venda-futura-statement.component.html',
    styleUrls: ['./venda-futura-statement.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class VendaFuturaStatementComponent implements OnInit, OnDestroy {
  @ViewChild(BranchSelectComponent) filialSelect: BranchSelectComponent;
  @ViewChild(BusinesPartnerSearchComponent) parceiroSearch: BusinesPartnerSearchComponent;
  @ViewChild(VendaFuturaSingleComponent) contratoAberto: VendaFuturaSingleComponent;
  nomeUsuario: string;
  loading = false;
  /** Ja houve uma busca concluida: so entao a tabela vazia vira a mensagem de "nenhum contrato". */
  carregado = false;
  /** A ultima busca falhou: nao mostra "nenhum contrato" de uma busca que nao terminou. */
  erroBusca = false;
  mensagemBusca = '';
  /** A pagina seguinte falhou: as linhas ja carregadas continuam valendo. */
  erroMais = '';
  private listagem: Subscription;
  pageContent: Page<VendaFutura> = new Page();
  selected: VendaFutura = null;
  all = false;

  /** Filiais oferecidas no filtro: null = todas; undefined enquanto o /me nao respondeu. */
  filiaisDoFiltro: number[] | null | undefined = null;
  /** O /me falhou ou veio sem filial (o backend responde vazio quando a leitura do SAP falha). */
  semFiliaisDoUsuario = false;
  avisoFilial = '';
  /** O que esta escolhido na tela; so vale depois de "Filtrar". */
  filtros = semFiltros();
  /** O que a lista na tela usou. */
  aplicados = semFiltros();
  readonly opcoesStatus = STATUS_CONTRATO;
  readonly opcoesSituacao = FILTROS_CONTRATO;
  /** Vazio para quem so ve a propria carteira: o filtro nem aparece. */
  vendedores: Option[] = [];
  erroVendedores = false;
  /** Nome do que foi escolhido na tela. Vindo so da URL, vale o da linha da lista ou o codigo. */
  private nomes: { filial?: string; cliente?: string } = {};

  routeSubscriptions: Array<Subscription> = new Array();

  /** O que decide vem primeiro: no celular, vendedor, filial e pedido ficam depois da rolagem. */
  definition = [
    new Column('ID', 'routerLinkContrato').withNoWrap(),
    new Column('Nome', 'U_cardName').withWrap(),
    new Column('Situação', 'situacao', SITUACAO_HTML),
    new Column('Valor do contrato', 'U_valorProdutosCurrency').withNoWrap().withAlignRight(),
    new Column('Entregue', 'entregueCurrency').withNoWrap().withAlignRight(),
    new Column('A entregar', 'aEntregarCurrency').withNoWrap().withAlignRight(),
    new Column('Vendedor', 'SalesEmployeeName'),
    new Column('Filial', 'filialFormatada'),
    new Column('Pedido Origem', 'routerLinkPedidoOrigem'),
    new Column('Criado em', 'dataCriacao'),
  ];

  constructor(
    private futureDeliverySalesService: FutureDeliverySalesService,
    private auth: AuthService,
    private route: ActivatedRoute,
    private alertService: AlertService,
    private parameterService: ParameterService,
    private service: VendaFuturaService,
    private usuarioAtual: UsuarioAtualService
  ) {
    this.nomeUsuario = auth.getUser();
  }

  ngOnInit(): void {
    this.filtros = filtrosDaUrl(this.route.snapshot.queryParamMap);
    const cliente = this.filtros.cliente;
    if (cliente) this.clienteInicial = { CardCode: cliente, toString: () => cliente };
    this.loadInicial();

    this.routeSubscriptions = this.parameterService.subscribeToParam(
      this.route,
      'id',
      (id) => this.abrirContrato(id)
    );
    this.carregarVendedores();
    this.carregarFiliaisDoFiltro();
  }

  /** Quem so tem a propria carteira nao escolhe vendedor. O servidor decide de novo: a lista dele so traz quem o login pode ver. */
  carregarVendedores(): void {
    if (!['admin', 'vendedor_admin', 'vf_adiantamento', 'vf_devolucao_entrega', 'vendedor_viewer'].some((it) => this.auth.hasRole(it))) return;
    this.erroVendedores = false;
    this.routeSubscriptions.push(this.service.getVendedores().subscribe({
      next: (it) => (this.vendedores = it?.length ? [new Option('', 'Todos'), ...it.map((v) => new Option(String(v.codigo), v.nome))] : []),
      error: () => (this.erroVendedores = true),
    }));
  }

  /**
   * O backend so lista ao vendedor_admin os contratos das filiais dele e os proprios, mas o /branch devolve todas.
   * Sem saber quais sao, a tela avisa e o filtro oferece todas: quem limita o resultado e o backend.
   */
  private carregarFiliaisDoFiltro(): void {
    if (this.auth.hasRole('admin') || !this.auth.hasRole('vendedor_admin')) return;
    this.filiaisDoFiltro = undefined;
    this.routeSubscriptions.push(this.usuarioAtual.get(true).subscribe({
      next: (it) => this.definirFiliaisDoFiltro(it.bussinesPlace, it.avisoFilial),
      error: () => this.definirFiliaisDoFiltro([]),
    }));
  }

  private definirFiliaisDoFiltro(filiais: number[], aviso?: string | null): void {
    this.semFiliaisDoUsuario = !filiais?.length;
    this.avisoFilial = aviso || 'Não foi possível carregar suas filiais.';
    this.filiaisDoFiltro = this.semFiliaisDoUsuario ? null : filiais;
  }

  /** Contrato que nao abriu, ou abriu sem os itens: a tela diz o que faltou e oferece tentar de novo. */
  erroAbertura: { id: string; mensagem: string; semRepetir?: true } | null = null;
  abrindo = false;
  private abertura: Subscription;

  /** canDeactivate: o contrato aberto pergunta antes de perder um rascunho de retirada ou troca. */
  podeSair(destino?: string): boolean | Promise<boolean> {
    return this.contratoAberto?.podeSair(/^\/login(?![^?#])/.test(destino ?? '')) ?? true;
  }

  abrirContrato(id: string | null): void {
    if (!id && this.contratoAberto?.impedeVoltar) {
      // o dialogo ja pergunta se descarta: ate la o contrato fica, com o id de volta na URL
      const aberto = String(this.selected.DocEntry);
      setTimeout(() => this.parameterService.setParam(this.route, 'id', aberto));
      return;
    }
    // ja aberto: reler trocaria as linhas que um rascunho de retirada ou troca esta usando
    if (id && !this.erroAbertura && String(this.selected?.DocEntry) === id) return;
    // a resposta atrasada de outro contrato nao pode abrir por cima deste
    this.abertura?.unsubscribe();
    this.erroAbertura = null;
    if (!id) { this.selected = null; return; }
    const contrato = this.pageContent.content.find((it) => it.DocEntry.toString() == id);
    if (contrato) {
      this.selected = contrato;
      contrato.itensLoading = true;
      this.abertura = this.service.getAllItens(contrato.DocEntry)
        .pipe(finalize(() => (contrato.itensLoading = false)))
        .subscribe({
          next: (it) => contrato.definirItens(it),
          error: (err) => this.falhaAoAbrir(id, err, 'Não foi possível carregar os itens do contrato.'),
        });
      return;
    }
    // enquanto o outro nao abre, o anterior nao pode ficar na tela com o id novo na URL
    if (String(this.selected?.DocEntry) !== id) this.selected = null;
    this.abrindo = true;
    this.abertura = this.service.get(id).pipe(finalize(() => (this.abrindo = false))).subscribe({
      next: (it) => (this.selected = it),
      error: (err) => this.falhaAoAbrir(id, err, `Não foi possível abrir o contrato ${id}.`),
    });
  }

  /** 400: o id da URL nao e de contrato; 403: nao pode ver este; 404: nao existe. Repetir daria no mesmo. */
  private falhaAoAbrir(id: string, err: any, padrao: string): void {
    this.erroAbertura = { id, mensagem: mensagemErroVendaFutura(err, padrao), ...([400, 403, 404].includes(err?.status) && { semRepetir: true as const }) };
  }

  /** "Filtrar": os filtros vao para a URL, para voltar de um contrato ou recarregar a pagina com a mesma lista. */
  filtrar(): void {
    this.loadInicial();
    this.parameterService.updateParams(this.route, filtrosParaUrl(this.aplicados));
  }

  loadInicial() {
    this.listagem?.unsubscribe();
    this.loading = true;
    this.erroMais = '';
    const f = (this.aplicados = { ...this.filtros, contrato: this.buscaPorId ? String(this.filtros.contrato).trim() : '', status: [...this.filtros.status], situacoes: [...this.filtros.situacoes] });
    this.listagem = this.service
      .getAll(f.filial || '-1', f.contrato || '-1', statusEmTexto(f.status), f.cliente || '-1', { vendedor: f.vendedor, situacoes: f.situacoes })
      .subscribe({
        next: (it: Page<any>) => {
          this.pageContent = it;
          this.carregado = true;
          this.erroBusca = false;
        },
        error: (err) => {
          this.erroBusca = true;
          // as linhas e a pagina seguinte sao dos filtros anteriores: abrir uma delas seria abrir o contrato errado
          this.pageContent = new Page();
          this.mensagemBusca = mensagemErroVendaFutura(err, 'Não foi possível buscar contratos com estes filtros. Tente novamente.');
          this.loading = false;
        },
        complete: () => {
          this.loading = false;
        },
      });
  }

  changePageFunction(nextLink) {
    this.listagem?.unsubscribe();
    this.loading = true;
    this.erroMais = '';
    this.listagem = this.service.getNextLink(nextLink).subscribe({
      next: (it) => {
        it.content = [...this.pageContent.content, ...it.content];
        this.pageContent = it;
        this.loading = false;
      },
      error: (err) => {
        this.erroMais = mensagemErroVendaFutura(err, 'Não foi possível carregar mais contratos.');
        this.loading = false;
      },
    });
  }

  action(event: ActionReturn) {
    if (event.type == 'selected') {
      this.parameterService.setParam(this.route, 'id', event.data.DocEntry);
    }
  }

  close(): void {
    this.selected = null;
    this.parameterService.removeParam(this.route, 'id');
  }

  ngOnDestroy(): void {
    this.routeSubscriptions.forEach((it) => it.unsubscribe());
    this.abertura?.unsubscribe();
    this.listagem?.unsubscribe();
  }

  /** Com ID informado a busca ignora o status (o back tambem). O campo numerico vazio vale null. */
  get buscaPorId(): boolean {
    return this.filtros.contrato != null && String(this.filtros.contrato).trim() !== '';
  }

  get semResultado(): boolean {
    return this.carregado && !this.erroBusca && !this.loading && !(this.pageContent?.content?.length > 0);
  }

  get avisoCombinacao(): string | null {
    return combinacaoImpossivel({ ...this.filtros, contrato: this.buscaPorId ? String(this.filtros.contrato) : '' });
  }

  /** Mostrados acima da lista: o que ela usou, e nao o que ainda esta so escolhido. */
  get ativos(): Array<{ campo: keyof FiltrosContratos; valor?: SituacaoFiltro; texto: string }> {
    const f = this.aplicados;
    const linha = this.pageContent?.content?.[0];
    return [
      ...(f.contrato ? [{ campo: 'contrato' as const, texto: `Contrato ${f.contrato}` }] : []),
      ...(!f.contrato && statusEmTexto(f.status) !== 'aberto' ? [{ campo: 'status' as const, texto: `Status: ${this.rotuloStatus(f.status)}` }] : []),
      ...(f.filial ? [{ campo: 'filial' as const, texto: `Filial: ${this.nomes.filial ?? linha?.filialFormatada ?? f.filial}` }] : []),
      ...(f.cliente ? [{ campo: 'cliente' as const, texto: `Cliente: ${this.nomes.cliente ?? linha?.U_cardName ?? f.cliente}` }] : []),
      ...(f.vendedor ? [{ campo: 'vendedor' as const, texto: `Vendedor: ${this.vendedores.find((it) => it.value === f.vendedor)?.description ?? linha?.SalesEmployeeName ?? f.vendedor}` }] : []),
      ...FILTROS_CONTRATO.filter((it) => f.situacoes.includes(it.valor)).map((it) => ({ campo: 'situacoes' as const, valor: it.valor, texto: it.rotulo })),
    ];
  }

  private rotuloStatus(status: StatusFiltro[]): string {
    return valeTodos(status) ? 'Todos' : STATUS_CONTRATO.filter((it) => status.includes(it.valor)).map((it) => it.rotulo).join(', ');
  }

  get todosLigado(): boolean {
    return valeTodos(this.filtros.status);
  }

  alternarStatus(valor: StatusFiltro): void {
    const atuais = this.filtros.status;
    // na ordem da tela, seja qual for a ordem dos toques
    this.filtros.status = todosOsStatus().filter((it) => (it === valor) !== atuais.includes(it));
  }

  ligarTodos(): void {
    this.filtros.status = todosOsStatus();
  }

  /** Volta a lista de antes sem este filtro; o que estava escolhido e ainda nao filtrado e descartado. */
  remover(ativo: { campo: keyof FiltrosContratos; valor?: SituacaoFiltro }): void {
    this.filtros = {
      ...this.aplicados,
      [ativo.campo]: ativo.campo === 'situacoes' ? this.aplicados.situacoes.filter((it) => it !== ativo.valor) : semFiltros()[ativo.campo],
    };
    if (ativo.campo === 'filial') this.limparFilial();
    if (ativo.campo === 'cliente') this.limparCliente();
    this.filtrar();
  }

  alternarSituacao(valor: SituacaoFiltro): void {
    const atuais = this.filtros.situacoes;
    this.filtros.situacoes = atuais.includes(valor) ? atuais.filter((it) => it !== valor) : [...atuais, valor];
  }

  selectBranch($event) {
    this.filtros.filial = String($event.Bplid);
    this.nomes.filial = ReplaceFilial.limparFilial($event.Bplname) || undefined;
  }

  private limparFilial(): void {
    this.nomes.filial = undefined;
    this.filialSelect?.limpar();
  }

  private limparCliente(): void {
    this.parceiroSearch?.limpar();
    this.selectParceiro(null);
  }

  limpar() {
    this.filtros = semFiltros();
    this.limparFilial();
    this.limparCliente();
    this.filtrar();
  }

  selectParceiro($event) {
    this.filtros.cliente = $event?.CardCode ?? '';
    this.nomes.cliente = $event?.CardName;
    this.clienteInicial = $event ?? null;
  }

  /** Quem voltou de um contrato ou abriu pela URL ve no campo o cliente que esta filtrando. */
  clienteInicial: { CardCode: string; toString(): string } | null = null;

  abrirManual(): void {
    const url = new URL('assets/docs/venda-futura/index.html', document.baseURI).href;
    window.open(url, '_blank');
  }
}
