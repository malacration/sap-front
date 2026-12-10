import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { EMPTY, Subject, Subscription, catchError, switchMap } from 'rxjs';
import { Page } from '../../../sap/model/page.model';
import { AuthService } from '../../../shared/service/auth.service';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertService } from '../../../shared/service/alert.service';
import { ParameterService } from '../../../shared/service/parameter.service';
import { OrdemCarregamentoFilter, OrdemCarregamentoService } from '../service/ordem-carregamento.service';
import { ActionReturn } from '../../../shared/components/action/action.model';
import { OrdemCarregamento } from '../models/ordem-carregamento';

@Component({
    selector: 'ordem-carregamento-statement',
    templateUrl: './statement.html',
    styleUrls: ['./statement.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class OrdemCarregamentoStatementComponent implements OnInit, OnDestroy {
  nomeUsuario: string;
  loading = false;
  pageContent: Page<OrdemCarregamento> = new Page<OrdemCarregamento>();

  selected: OrdemCarregamento | null = null;

  // switchMap: resposta atrasada de uma ordem anterior nao substitui a ordem da rota atual.
  // null cancela o GET pendente (criar nova ordem, voltar para a lista).
  private carregamento$ = new Subject<string | null>();
  private carregamentoSub = this.carregamento$
    .pipe(switchMap(id => id == null ? EMPTY : this.service.get(id).pipe(
      catchError(() => { this.carregandoOrdem = false; this.erroCarga = true; return EMPTY; }))))
    .subscribe(ordem => { this.carregandoOrdem = false; this.handleOrdemSelection(ordem); });

  // Id da rota em carga: a tela so aparece quando selected e essa ordem (nunca a anterior).
  carregandoOrdem = false;
  erroCarga = false;
  private idCarga: string | null = null;

  private selectionSequence = 0;

  private selectionState: { selected: number; edit: number } = { selected: 0, edit: 0 };
  private readonly targetParamMap: Record<'selected' | 'edit', 'id' | 'edit'> = {
    selected: 'id',
    edit: 'edit',
  };
  all = false;
  readonly pageChangeHandler = (page: number) => this.pageChange(page);

  private routeSubscriptions: Subscription[] = [];
  
  page: (page: number) => void;
  filtroId = '';
  filtroStatus = 'Aberto';
  filtroCreateDateFrom = this.getTodayDate();
  filtroCreateDateTo = this.getTodayDate();
  readonly statusOptions: string[] = ['Aberto', 'Fechado', 'Cancelado'];

  constructor(
    private auth: AuthService,
    private route: ActivatedRoute,
    private router: Router,
    private alertService: AlertService,
    private parameterService: ParameterService,
    private service: OrdemCarregamentoService,
  ) {
    this.nomeUsuario = this.auth.getUser();
  }

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      // edit tem precedencia sobre id (id fica na URL so para voltar ao detalhe).
      if (params['edit']) {
        if (params['edit'] == '-1') {
          this.cancelarCarga();
          this.selected = new OrdemCarregamento();
        } else {
          this.loadOrdemCarregamento(params['edit']);
        }
      } else if (params['id']) {
        this.loadOrdemCarregamento(params['id']);
      } else {
        this.cancelarCarga();
        this.pageChange(0)
      }
    });
  }

  novo(){
    this.cancelarCarga();
    this.removeParams()
    this.selected = new OrdemCarregamento();
    this.parameterService.setParam(this.route,"edit",'-1')
  }

  private pageSeq = 0;

  pageChange(page: number): void {
    this.loading = true;
    // Filtro e paginacao podem se cruzar: so a ultima pagina pedida atualiza a lista e desliga o overlay.
    const seq = ++this.pageSeq;
    this.service.getAll(page, this.all, this.getFilters()).subscribe({
      next: (pageData: Page<OrdemCarregamento>) => {
        if (seq !== this.pageSeq) return;
        this.pageContent = pageData;
      },
      // erro ou fim: so a ultima pagina pedida desliga o overlay
      error: () => { if (seq === this.pageSeq) this.loading = false; },
      complete: () => { if (seq === this.pageSeq) this.loading = false; }
    })
  }

  filtrar(): void {
    if (!this.isDateRangeValid()) {
      this.alertService.error('A data final do filtro deve ser maior ou igual à data inicial.');
      return;
    }

    this.pageChange(0);
  }

  limparFiltros(): void {
    this.filtroId = '';
    this.filtroStatus = 'Aberto';
    this.filtroCreateDateFrom = this.getTodayDate();
    this.filtroCreateDateTo = this.getTodayDate();
    this.pageChange(0);
  }

  action(event: ActionReturn): void {
    this.cancelarCarga();
    if (event.type == 'selected') {
      this.selected = event.data
      this.parameterService.setParam(this.route,"id",event.data.DocEntry)
    }
    if (event.type == 'editar') {
      this.selected = event.data
      this.parameterService.setParam(this.route,"edit",event.data.DocEntry)
    }
    if(this.selected){
      this.handleOrdemSelection(this.selected)
    }
  }

  showList(): boolean {
    return !this.hasParam('id') && !this.hasParam('edit');
  }

  showView(): boolean {
    return this.hasParam('id') && !this.hasParam('edit') && this.selecionadaDaRota();
  }

  showEdit(): boolean {
    return this.hasParam('edit') && this.selecionadaDaRota() && !this.showView();
  }

  // Carga pendente ou com erro: selected pode ser o objeto velho da MESMA ordem (detalhe -> edicao), nao serve.
  // idCarga nulo = sem carga (ordem nova ou clique na lista).
  private selecionadaDaRota(): boolean {
    return !!this.selected && !this.carregandoOrdem && !this.erroCarga
      && (this.idCarga == null || String(this.selected.DocEntry) === this.idCarga);
  }

  private cancelarCarga(): void {
    this.idCarga = null;
    this.carregandoOrdem = false;
    this.erroCarga = false;
    this.carregamento$.next(null);
  }

  handleFormBack(): void {
    this.cancelarCarga();
    this.unsubscribe();
    this.removeParams(); 
    this.selected = null;
      this.pageChange(0);
  }

  close(): void {
    this.cancelarCarga();
    this.selected = null;
    this.selectionState.selected = 0;
    this.parameterService.removeParam(this.route, 'id');
  }

  onToggleAll(): void {
    this.all = !this.all;
    this.pageChange(0);
  }

  ngOnDestroy(): void {
    this.carregamentoSub.unsubscribe();
    this.unsubscribe()
  }

  unsubscribe(){
    this.routeSubscriptions.forEach(sub => sub.unsubscribe());
  }

  private registerRouteParam(param: string): void {
    this.unsubscribe()
    this.routeSubscriptions = this.parameterService.subscribeToParam(this.route, param, (value: string | null) => {
      if(value != '-1'){
        this.loadOrdemCarregamento(value);
      }        
    });
  }

  private loadOrdemCarregamento(id: string): void {
    // Sempre busca no backend: o objeto da lista/selecionado fica velho (ex.: custo do frete) apos salvar ou gerar NF.
    this.idCarga = String(id);
    this.carregandoOrdem = true;
    this.erroCarga = false;
    this.carregamento$.next(id);
  }

  // As linhas da ordem sao buscadas por quem mostra: selected.ts (detalhe) e formulario (edicao).
  public handleOrdemSelection(ordem: OrdemCarregamento): void {
    this.selected = ordem
    ordem.pedidosVendaCarregados = false;
  }

  private removeParams(): void {
    this.router.navigate([],{
        relativeTo: this.route,
        queryParams: null 
      }
    );
  }

  private hasParam(param: 'id' | 'edit'): boolean {
    return this.parameterService.hasParam(this.route, param);
  }

  private getFilters(): OrdemCarregamentoFilter {
    const id = this.filtroId.trim();

    return {
      id: id.length ? id : null,
      status: this.filtroStatus || null,
      createDateFrom: this.filtroCreateDateFrom || null,
      createDateTo: this.filtroCreateDateTo || null,
    };
  }

  private isDateRangeValid(): boolean {
    if (!this.filtroCreateDateFrom || !this.filtroCreateDateTo) {
      return true;
    }

    return this.filtroCreateDateFrom <= this.filtroCreateDateTo;
  }

  private getTodayDate(): string {
    return new Date().toISOString().split('T')[0];
  }

  abrirManual(): void {
    const url = new URL('assets/docs/ordem-carregamento/index.html', document.baseURI).href;
    window.open(url, '_blank');
  }
}
