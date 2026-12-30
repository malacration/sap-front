import { Component, EventEmitter, Input, OnInit, OnDestroy, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { BranchService } from '../../../../sap/service/branch.service';
import { Branch } from '../../../../sap/model/branch';
import { Option } from '../../../../sap/model/form/option';
import { ReplaceFilial } from '../../../../utils/replaceFilial';

/** Valor da opcao "Todas": precisa ser verdadeiro para o app-select marcar. */
const TODAS = 'todas'

@Component({
    selector: 'app-branch-select',
    templateUrl: './branch-select.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class BranchSelectComponent implements OnInit, OnDestroy {

  constructor(private service : BranchService){

  }

  @ViewChild(SelectComponent) private selectComponent: SelectComponent;
  limpar(): void {
    this.selected = null;
    this.selectComponent?.unselect();
    if (this.permiteTodas && this.selectComponent) this.selectComponent.selected = TODAS;
  }

  /** Para filtro: a primeira opcao e "Todas" (emite null), e a filial escolhida que nao esta na lista aparece pelo codigo. */
  @Input()
  permiteTodas = false

  private selectedValue : string | number | Branch = null
  selectedBranch : Branch = null
  selecaoDoFiltro : Branch | string = TODAS

  @Input()
  set selected(value : string | number | Branch){
    this.selectedValue = value
    this.recalculaSelecaoUnica()
  }

  get selected() : string | number | Branch {
    return this.selectedValue
  }

  /** So estas filiais (Bplid) entram na lista; null = todas; undefined = quem usa ainda esta descobrindo quais. */
  @Input()
  set somente(ids : Array<string | number> | null | undefined){
    this.idsPermitidos = ids
    this.montaOpcoes()
  }

  get somente() : Array<string | number> | null | undefined {
    return this.idsPermitidos
  }

  private idsPermitidos : Array<string | number> | null | undefined = null
  private todas : Array<Branch> = []

  @Input()
  multiple : boolean = false

  // Bplids pre-selecionados no modo multiple (ex.: drill-down do dashboard chega por
  // query param). Casar id -> Branch acontece aqui porque a lista de filiais e daqui.
  //
  // Setter, nao campo: os ids e a lista de filiais chegam em momentos diferentes (a lista vem
  // do backend) e o valor muda depois do ngOnInit - "Limpar" na tela de cobranca manda [] aqui.
  // Calcular so uma vez no ngOnInit deixava o dropdown marcado enquanto a consulta ja tinha
  // saido sem filial nenhuma.
  @Input()
  set selectedMany(ids : Array<string | number>){
    this.idsPreSelecionados = ids ?? []
    this.recalculaPreSelecao()
  }

  get selectedMany() : Array<string | number>{
    return this.idsPreSelecionados
  }

  private idsPreSelecionados : Array<string | number> = []

  branches: Array<Branch> = [];
  opcoes: Array<Option> = [];
  filiaisIniciais: Array<Branch> = [];

  loading = false
  erro = ''
  /** O login nao tem filial nenhuma no SAP, ou a consulta de la falhou: o backend responde vazio nos dois casos. */
  semFilial = false
  private readonly destruir = new Subject<void>()

  @Output()
  selectedOut = new EventEmitter<Branch>();

  @Output()
  selectedManyOut = new EventEmitter<Array<Branch>>();

  onChange($event){
    if(this.multiple)
      this.selectedManyOut.emit($event ?? [])
    else
      this.selectedOut.emit($event === TODAS ? null : $event)
  }

  ngOnInit(): void {
    this.carregar()
  }

  carregar(): void {
    this.loading = true;
    this.erro = '';
    this.semFilial = false;
    this.service.get().pipe(takeUntil(this.destruir)).subscribe({next: data => {
      this.todas = data;
      this.semFilial = !data?.length;
      this.montaOpcoes();
      this.loading = false;
    }, error: () => {
      this.loading = false;
      this.erro = 'Não foi possível carregar as filiais.';
    }})
  }

  ngOnDestroy(): void {
    this.destruir.next();
    this.destruir.complete();
  }

  private montaOpcoes(){
    const ids = this.idsPermitidos === undefined ? [] : this.idsPermitidos?.map(String)
    this.branches = ids ? this.todas.filter(it => ids.includes(String(it.Bplid ?? it.BPLID))) : this.todas
    this.opcoes = this.branches.map(it => new Option(it, this.descricaoDe(it)))
    this.recalculaSelecaoUnica()
    this.recalculaPreSelecao()
  }

  // Referencia nova so aqui: e ela que o app-select observa pra reaplicar a selecao, entao
  // trocar a cada change detection zeraria o que o usuario acabou de marcar.
  private recalculaPreSelecao(){
    this.filiaisIniciais = this.branches.filter(it => this.estaPreSelecionada(it))
  }

  private recalculaSelecaoUnica(){
    const selectedId = this.selectedValue instanceof Object
      ? this.selectedValue.Bplid ?? this.selectedValue.BPLID
      : this.selectedValue
    this.selectedBranch = this.branches.find(branch =>
      String(branch.Bplid ?? branch.BPLID) === String(selectedId)
    ) ?? null
    if(!this.permiteTodas)
      return
    const fora = selectedId && !this.selectedBranch ? String(selectedId) : null
    this.selecaoDoFiltro = this.selectedBranch ?? fora ?? TODAS
    this.opcoes = [new Option(TODAS, 'Todas'), ...(fora ? [new Option(fora, `Filial ${fora}`)] : []),
      ...this.branches.map(it => new Option(it, this.descricaoDe(it)))]
  }

  private estaPreSelecionada(branch : Branch){
    return this.idsPreSelecionados.some(id => String(id) === String(branch.Bplid ?? branch.BPLID))
  }

  // Toda filial vem do SAP prefixada pela mesma razao social, e o prefixo e maior que a
  // largura do controle - sem limpar, as opcoes ficam visualmente identicas e o que as
  // diferencia e justamente a parte cortada. Mesma limpeza que a coluna Filial da tabela usa.
  private descricaoDe(branch : Branch){
    const nome = branch.Bplname || branch.BPLName || ''
    return ReplaceFilial.limparFilial(nome) || nome || String(branch.Bplid ?? branch.BPLID)
  }
}
