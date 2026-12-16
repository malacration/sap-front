import { Component, EventEmitter, Input, OnInit, Output, ChangeDetectionStrategy } from '@angular/core';
import { Item } from '../../../model/item';
import { ComissaoService } from '../../../../modulos/sap-shared/_services/comissao.service';
import { Comissao } from '../../../model/comissao';

export const ERRO_COMISSAO = 'erro' as const

@Component({
    selector: 'card-itens',
    templateUrl: './itens.component.html',
    styleUrls: ['./itens.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ItensComponent implements OnInit {

  itens = new Array<Item>()
  showThumbnail = false

  //cache da Comissao vinculada a cada tabela de preco (Item.PriceList), pra saber o
  //desconto maximo permitido por item na tela de Vender. null = carregando; ERRO = falhou.
  //Falha fechada: enquanto o limite nao chega (ou se nao chegar) o teto e 0.
  private comissaoPorTabela : { [tabela : string] : Comissao | null | typeof ERRO_COMISSAO } = {}

  /**
   * Troca de venda futura: desconto acima do teto nao e bloqueado na tela, porque a propria troca
   * pede o codigo de liberacao (DESCONTO_CONTRATO). Na venda continua bloqueado.
   */
  @Input()
  permiteLiberacao = false

  @Input()
  branchId = undefined

  @Input()
  geralLoading = false

  @Input()
  title = "Produtos"

  @Input()
  set initialItems(value: Array<Item>) {
    if(value && value !== this.itens) {
      this.itens = value
      this.itens.forEach(item => this.carregarComissao(item.PriceList))
    }
  }

  @Output()
  changeItens = new EventEmitter<Array<Item>>();

  constructor(private comissaoService : ComissaoService){
  }

  ngOnInit(): void {

  }

  private carregarComissao(tabela : string){
    if(!tabela || this.comissaoPorTabela[tabela] !== undefined)
      return
    this.comissaoPorTabela[tabela] = null
    this.comissaoService.getByIdTabela(Number(tabela)).subscribe({
      next : (it) => this.comissaoPorTabela[tabela] = it ?? ERRO_COMISSAO,
      //sem o limite o desconto fica bloqueado (antes o teto sumia e liberava tudo); sai do
      //cache para tentar de novo quando o item for adicionado outra vez
      error : () => this.comissaoPorTabela[tabela] = ERRO_COMISSAO
    })
  }

  /** Teto (%) do item; 0 enquanto carrega ou se o limite nao pode ser lido. */
  descontoMaximoDoItem(item : Item) : number {
    if(!item?.PriceList)
      return 0
    const comissao = this.comissaoPorTabela[item.PriceList]
    if(!comissao || comissao === ERRO_COMISSAO)
      return 0
    return comissao.U_desconto ?? 0
  }

  limiteIndisponivel(item : Item) : boolean {
    return !item?.PriceList || this.comissaoPorTabela[item.PriceList] === ERRO_COMISSAO
  }

  carregandoLimite(item : Item) : boolean {
    return !!item?.PriceList && this.comissaoPorTabela[item.PriceList] === null
  }

  total() : number{
    return this.itens.reduce((acc, it) => acc+it.unitPriceLiquid()*it.quantidade,0)
  }

  addItem(item){
    if(!item) return;
    item.quantidade = 1
    this.itens.push(item)
    this.carregarComissao(item.PriceList)
    this.changeItens.emit(this.itens)
  }

  //o [(ngModel)] da quantidade altera o item no lugar, entao o pai nao tem
  //como perceber sozinho - sem esse emit o frete (que depende da quantidade
  //total) ficava parado no valor calculado quando o item foi adicionado
  quantidadeChange(){
    this.changeItens.emit(this.itens)
  }

  //o desconto tambem altera o item no lugar: sem o emit a previa da troca nao
  //fica desatualizada e o confirmar seguia liberado com valores antigos
  descontoChange(item, $event){
    item.aplicaDesconto($event)
    this.changeItens.emit(this.itens)
  }

  /** Tenta de novo ler o limite das tabelas que falharam. */
  recarregarLimites(){
    Object.keys(this.comissaoPorTabela)
      .filter(tabela => this.comissaoPorTabela[tabela] === ERRO_COMISSAO)
      .forEach(tabela => {
        delete this.comissaoPorTabela[tabela]
        this.carregarComissao(tabela)
      })
  }

  remover(item){
    var index = this.itens.indexOf(item);
    if (index !== -1) {
      this.itens.splice(index, 1);
      this.changeItens.emit(this.itens)
    }
  }

  arredondarParaTroco(){
    this.aplicarDescontoCentavos()
  }

  //Esse metodo gera valores totalmente inconsistentes, nao acredito que seria adequado
  aplicarDescontoCentavos() {
    // 1. Extrair centavos do total
    const centavos = Math.round((this.total() * 100) % 100);

    // 2. Achar o item com menor valor total
    const itemMaisBarato = this.itens.reduce((menor, atual) => {
      return atual.totalSemFormatacao() < menor.totalSemFormatacao() ? atual : menor;
    });
  
    // 3. Calcular o desconto percentual necessário
    const descontoPercentual = parseFloat(((centavos / itemMaisBarato.unitPriceLiquid())).toFixed(4));

    if(descontoPercentual > 0)
      itemMaisBarato.descontoVendedorPorcentagem = itemMaisBarato.descontoVendedorPorcentagem+descontoPercentual
    // 4. Aplicar o desconto ao item escolhido
    alert(descontoPercentual)
  }
  
}
