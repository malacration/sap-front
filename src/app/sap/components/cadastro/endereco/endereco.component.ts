import { ChangeDetectorRef, Component, Input, OnChanges, ChangeDetectionStrategy } from '@angular/core';
import { Option } from '../../../model/form/option';
import { BPAddress } from '../../../model/business-partner/business-partner';

/** Endereco no formulario publico de atualizacao cadastral. A localidade define o frete: o cliente nao a ve nem altera. */
@Component({
    selector: 'app-endereco',
    templateUrl: './endereco.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class EnderecoComponent implements OnChanges {

  constructor(private ref: ChangeDetectorRef){

  }

  @Input()
  endereco : BPAddress

  tipos = [new Option("bo_ShipTo","ENTREGA"),new Option("bo_BillTo","COBRANCA")]

  ngOnChanges(): void {
    this.ref.detectChanges()
  }

  changeEstado($event){
    this.endereco.State = $event
  }

  changeCidade($event){
    this.endereco.County = $event
  }

  changeTipo($event){
    this.endereco.AddressType = $event
  }

}
