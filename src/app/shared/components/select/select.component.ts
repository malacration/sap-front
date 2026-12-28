import { Component, ElementRef, EventEmitter, HostListener, OnChanges, SimpleChanges, Input, OnInit, Output, ChangeDetectionStrategy } from '@angular/core';
import { Option, OptionGroup } from '../../../sap/model/form/option';



@Component({
    selector: 'app-select',
    templateUrl: './select.component.html',
    styleUrls: ['./select.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class SelectComponent implements OnInit, OnChanges {
  constructor(private elementRef : ElementRef){
  }

  private static total = 0
  // Liga o rotulo ao campo: sem isso o leitor de tela nao diz o que se escolhe.
  readonly idCampo = `app-select-${++SelectComponent.total}`

  @Input()
  label = 'Selecione'

  @Input()
  loading : boolean = false

  @Input()
  options : Array<Option> = [

  ]

  selected = 'inicial'

  @Input()
  initialSelect : any

  // Modo multiple: troca o <select> nativo por um dropdown de checkbox. Nativo com
  // multiple exige ctrl+click e ocupa a altura de uma listbox - nao cabe numa linha de filtro.
  @Input()
  multiple : boolean = false

  // Pre-selecao do modo multiple, em Option.value. E setter porque a lista de opcoes
  // costuma chegar depois do ngOnInit (branch-select busca as filiais no backend), entao
  // quem usa so consegue informar a pre-selecao num segundo ciclo.
  @Input()
  set initialSelectMany(valores : Array<any>){
    this.selecionados = valores ? [...valores] : []
  }

  /**
   * Modo multiple AGRUPADO: em vez da lista plana de checkbox, um nó pai por grupo - marcável,
   * com estado intermediário quando parte do grupo está marcada - e as opções recolhíveis
   * embaixo. Quem passa `options` continua no modo plano, sem mudança nenhuma.
   */
  @Input()
  set grupos(grupos : Array<OptionGroup>){
    this.gruposInternos = grupos ?? []
    // Quem so liga [grupos] (deposito) e recebe [] enquanto carrega nao e modo plano com busca.
    this.gruposLigado = true
    // Todos recolhidos menos o primeiro: grupo grande (24 meses, no filtro de cobranca) abriria
    // o painel com uma lista que o usuario tem que rolar pra achar o que quer.
    this.recolhidos = new Set(this.gruposInternos.slice(1).map(grupo => grupo.label))
  }

  get grupos() : Array<OptionGroup>{
    return this.gruposInternos
  }

  // Texto do botao quando nada esta marcado. No modo agrupado, selecao vazia costuma significar
  // "sem restricao" (a tela de cobranca passa "Todos"), nao "nada escolhido".
  @Input()
  rotuloSemSelecao = 'Selecione'

  // Substantivo da contagem no botao: "3 selecionadas", "3 meses".
  @Input()
  nomeNoPlural = 'selecionadas'

  selecionados : Array<any> = []
  aberto = false
  // Filtro do modo plano; limpo quando o menu fecha.
  busca = ''

  private gruposInternos : Array<OptionGroup> = []
  gruposLigado = false
  private recolhidos = new Set<string>()

  @Output()
  selectedOut = new EventEmitter<any>();

  onChange($event){
    this.initialSelect = this.selected
    this.selectedOut.emit(this.selected)
  }

  ngOnInit(): void {
    if(this.initialSelect)
      this.selected = this.initialSelect
  }

  // initialSelect pode mudar depois que o componente ja existe - ex.: trocar o
  // cliente na tela de venda troca a lista de enderecos de entrega e o
  // endereco default. Sem sincronizar aqui, o <select> continuaria mostrando a
  // selecao antiga (ou nada, quando o valor nao existe mais nas options novas)
  // enquanto o pai ja trabalha com outro valor.
  ngOnChanges(changes: SimpleChanges): void {
    if(changes['initialSelect'] && !changes['initialSelect'].firstChange)
      this.selected = this.initialSelect ?? 'inicial'
  }

  unselect(){
    this.selected = 'inicial'
    this.selecionados = []
  }

  toggleAberto(){
    this.aberto = !this.aberto
    if(!this.aberto)
      this.busca = ''
  }

  // Mesmo padrao do dropdown de acoes da venda futura: fecha no clique fora sem depender
  // do JS do Admin LTE (que e jQuery).
  //
  // Testa o proprio host, nao a classe .app-select-multi: a classe casa com QUALQUER
  // multi-select da pagina, entao dois na mesma tela (o SCSS ja preve filial e cobrador)
  // nunca se fechariam - clicar em um deixaria os dois menus abertos e sobrepostos.
  @HostListener('document:click', ['$event'])
  onDocumentClick(event : MouseEvent){
    if(this.multiple && !this.elementRef.nativeElement.contains(event.target)){
      this.aberto = false
      this.busca = ''
    }
  }

  private normalizar(texto : string){
    return (texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  }

  // Opcoes do modo plano que passam no filtro (sem acento e sem diferenciar maiuscula).
  get opcoesVisiveis() : Array<Option>{
    const termo = this.normalizar(this.busca.trim())
    return termo ? this.options.filter(it => this.normalizar(it.description).includes(termo)) : this.options
  }

  get todosVisiveisMarcados(){
    const visiveis = this.opcoesVisiveis
    return visiveis.length == 0 || visiveis.every(it => this.estaSelecionado(it))
  }

  // Mantem o que ja estava marcado (inclusive o que o filtro esconde) e soma os visiveis.
  marcarTodos(){
    // Set: valor visivel repetido nao entra duas vezes; mantem a referencia original (objeto).
    const marcados = new Set(this.selecionados)
    this.opcoesVisiveis.forEach(it => marcados.add(it.value))
    this.selecionados = [...marcados]
    this.selectedOut.emit([...this.selecionados])
  }

  estaSelecionado(it : Option){
    return this.selecionados.includes(it.value)
  }

  // O menu NAO fecha ao marcar: quem abre um filtro multiple normalmente marca mais de um.
  alternar(it : Option){
    this.selecionados = this.estaSelecionado(it)
      ? this.selecionados.filter(valor => valor !== it.value)
      : [...this.selecionados, it.value]
    this.selectedOut.emit([...this.selecionados])
  }

  limparSelecao(){
    this.selecionados = []
    this.selectedOut.emit([])
  }

  get agrupado(){
    return this.gruposInternos.length > 0
  }

  get semSelecao(){
    return this.selecionados.length == 0
  }

  estaRecolhido(label : string){
    return this.recolhidos.has(label)
  }

  alternarRecolhido(label : string){
    if(this.recolhidos.has(label))
      this.recolhidos.delete(label)
    else
      this.recolhidos.add(label)
  }

  // Cobre as opcoes que o grupo OFERECE: grupo da ponta pode ter menos itens que o esperado
  // (com janela de 24 meses, 2024 comeca em setembro) e e isso que o painel mostra.
  grupoMarcado(grupo : OptionGroup){
    return grupo.options.length > 0 && grupo.options.every(it => this.estaSelecionado(it))
  }

  grupoParcial(grupo : OptionGroup){
    const marcados = grupo.options.filter(it => this.estaSelecionado(it)).length
    return marcados > 0 && marcados < grupo.options.length
  }

  // Marcar o grupo marca as opcoes dele, nao o grupo como valor: quem escuta recebe sempre
  // valores de opcao.
  alternarGrupo(grupo : OptionGroup){
    const valoresDoGrupo = grupo.options.map(it => it.value)
    const semOGrupo = this.selecionados.filter(valor => !valoresDoGrupo.includes(valor))
    this.selecionados = this.grupoMarcado(grupo) ? semOGrupo : [...semOGrupo, ...valoresDoGrupo]
    this.selectedOut.emit([...this.selecionados])
  }

  /**
   * "(Todos)" do modo agrupado: selecao vazia, isto e, sem restricao.
   *
   * A caixa precisa ser reposta na mao. No clique o browser desmarca sozinho e, quando ja estava
   * tudo limpo, o [checked] continua valendo true - sem mudanca de binding o Angular nao reescreve
   * a propriedade e a caixa ficava desmarcada pra sempre.
   */
  limparSelecaoDeTodos(evento? : Event){
    const caixa = evento?.target as HTMLInputElement | undefined
    if(caixa)
      caixa.checked = true
    if(this.semSelecao)
      return
    this.limparSelecao()
  }

  get resumoSelecao(){
    if(this.selecionados.length == 0)
      return this.rotuloSemSelecao
    if(this.selecionados.length == 1)
      return this.descricaoDe(this.selecionados[0])
    return `${this.selecionados.length} ${this.nomeNoPlural}`
  }

  // No modo agrupado a descricao sozinha e ambigua ("Julho" de qual ano?), entao o rotulo do
  // grupo entra junto.
  private descricaoDe(valor : any){
    const grupo = this.gruposInternos.find(it => it.options.some(opcao => opcao.value === valor))
    if(grupo){
      const opcao = grupo.options.find(it => it.value === valor)
      return opcao ? `${opcao.description}/${grupo.label}` : ''
    }
    return this.options.find(it => it.value === valor)?.description ?? ''
  }

  // Mantém os <option> estáveis entre ciclos de change detection.
  // Sem isso, getters que retornam um novo array a cada CD fazem o Angular
  // recriar todos os <option>, o que no Firefox fecha o dropdown nativo aberto.
  trackByOption(_: number, it: Option){
    return it?.value;
  }
}
