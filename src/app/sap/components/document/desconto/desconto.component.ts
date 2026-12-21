import { ChangeDetectorRef, Component, EventEmitter, Input, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { formatCurrency } from '@angular/common';
import Big from 'big.js';

@Component({
    selector: 'desconto',
    templateUrl: './desconto.component.html',
    styleUrls: ['./desconto.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class DescontoComponent {

  //TODO input
  @Input()
  valor
  desconto : number = 0

  //desconto maximo (%) permitido pela Comissao vinculada a tabela de preco do item; o card de
  //itens manda 0 enquanto o limite carrega ou se ele nao pode ser lido (falha fechada)
  @Input()
  descontoMaximo : number = null

  @Input()
  limiteIndisponivel = false

  @Input()
  carregandoLimite = false

  /** Troca de venda futura: acima do teto confirma, e a troca pede o codigo de liberacao. */
  @Input()
  permiteLiberacao = false

  @Output()
  recarregarLimite = new EventEmitter<void>()

  @Output()
  descontoPercentual : EventEmitter<any> = new EventEmitter<any>();

  tipoDesconto: string = 'percentual';
  valorDesconto: number | null = null;

  @ViewChild('digitacao', {static: true}) descontoModal: ModalComponent;

  constructor(private ref: ChangeDetectorRef){
  }

  onTipoDescontoChange(tipo: string) {
    if(this.tipoDesconto == 'percentual' && tipo == 'absoluto')
      this.desconto=Big(1).minus(this.percentual).times(this.valor).toFixed(4, Big.roundHalfUp)
    else(this.tipoDesconto == 'absoluto' && tipo == 'percentual' )
      this.desconto=this.porcentagemDesconto
    
      
    this.tipoDesconto = tipo;
    this.ref.detectChanges()
  }
  
  get placeHolderDesconto() : string{
    return this.tipoDesconto == 'percentual' ? 'Digite o desconto em %' : 'Digite o desconto em R$'

  }

  get valorCurrency() {
    return formatCurrency(this.valor, 'pt', 'R$');
  } 

  get resultadoCurrency(){
    return formatCurrency(this.resultado, 'pt', 'R$');
  }

  get resultado() : Big{
    let aux : Big = Big(1)
    if(this.tipoDesconto == 'percentual'){
      //TODO arrumar depois
      aux = Big(this.valor).times((1-(this.desconto/100)))
    }
    else{
      aux = this.valor - this.desconto
    }  
    return Big(aux).toFixed(4, Big.roundHalfUp);
  }

  //Esse valor e o percentual que deve ser atribuido ao preco
  get percentual() : Big{
    return Big(this.resultado).div(Big(this.valor).toFixed(6, Big.roundHalfUp))
  }

  get porcentagemDesconto() : Big{
    return Big(1).minus(this.percentual).times(100).toFixed(4, Big.roundHalfUp)
  }

  get excedeDescontoMaximo() : boolean{
    return this.descontoMaximo != null && Number(this.porcentagemDesconto) > this.descontoMaximo
  }

  /** Acima do teto so confirma na troca (que pede liberacao); na venda bloqueia. */
  get bloqueado() : boolean {
    return this.excedeDescontoMaximo && !this.permiteLiberacao
  }

  confirmarDesconto(){
    if(this.bloqueado)
      return
    this.descontoPercentual.emit(this.porcentagemDesconto)
    this.descontoModal.closeModal()
  }

  cancelar(){
    this.descontoModal.closeModal()
  }

  openModal(){
    this.descontoModal.openModal()
  }
}