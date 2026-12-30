import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { BatchStockService } from '../../_services/BatchStockService';
import { BatchStock } from '../../_models/BatchStock.model';
import { Column } from '../../../../shared/components/table/column.model';

@Component({
  selector: 'selecao-lote',
  templateUrl: './selecao-lote.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class SelecaoLoteComponent implements OnChanges, OnInit {

  _itemCode
  
  @Input()
  itemCode : string

  @Input()
  codDeposito : string

  @Input()
  quantidade : number

  /** When supplied, use the document's batch balances instead of warehouse stock. */
  @Input() lotesDisponiveis: ReadonlyArray<BatchStock> | null = null

  /** Allow selecting a positive quantity below the requested maximum. */
  @Input() parcial = false

  @Output()
  lotesSelecionados : EventEmitter<Array<BatchStock>> = new EventEmitter<Array<BatchStock>>();

  lotes : Array<BatchStock> = new Array()

  definition = [
    new Column('Número do lote', 'DistNumber'),
    new Column('Quantidade disponível', 'Quantity'),
    new Column('Quantidade selecionada', 'quantitySelecionadaEditable'),
    new Column('Data Vencimento', 'ExpDate')
  ]

  loading = false
  private requisicao = 0

  constructor(private service : BatchStockService){

  }
  
  ngOnInit(): void {
    this.change();
  }


  ngOnChanges(changes: SimpleChanges): void {
    if (changes['itemCode'] || changes['codDeposito'] || changes['lotesDisponiveis']) {
      this.change();
    }
  }

  change(){
    const requisicao = ++this.requisicao
    if (this.lotesDisponiveis !== null) {
      this.loading = false
      this.lotes = this.lotesDisponiveis.map(lote => Object.assign(new BatchStock(), lote))
      return
    }
    this.loading = true
    this.lotes = []
    this.service.get(this.itemCode,this.codDeposito).subscribe(it =>{
      if (requisicao !== this.requisicao) return
      this.lotes = it
      this.loading = false
    })
  }

  totalSelecionado() : number{
    return this.lotes.reduce((acc, it)  => (Number(it.quantitySelecionadaEditable?? 0)) + acc,0)
  }

  isDisable(){
    const total = this.parcial ? Number(this.totalSelecionado().toFixed(10)) : this.totalSelecionado()
    if (this.parcial) {
      return !Number.isFinite(total) || total <= 0 || total > this.quantidade || this.lotes.some(lote => {
        const selecionada = Number(lote.quantitySelecionadaEditable ?? 0)
        return !Number.isFinite(selecionada) || selecionada < 0 || selecionada > Number(lote.Quantity)
      })
    }
    return total != this.quantidade
  }

  confirmar(){
    if (this.isDisable()) return
    const lotes = this.lotes.filter(it => it.quantitySelecionadaEditable > 0)
      .map(it => Object.assign(new BatchStock(), it, { Quantity: it.quantitySelecionadaEditable }))
    this.lotesSelecionados.emit(lotes)
  }
}
