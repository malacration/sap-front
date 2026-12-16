
import { LinhasPedido } from "../document/pedido-venda.model"
import { Item } from "../item"
import { ItemRetirada } from "./item-retirada"



export class PedidoTroca{
    docEntry : number
    itemSaida : Array<ItemRetirada> 
    itemRecebido : Array<LinhasPedido>
    /** Nonces de liberacao (POST {docEntry}/liberacao) que o usuario ja trocou nesta troca. */
    liberacoes : Array<string> = []
    /** Frete digitado por unidade para a quantidade liquida adicionada (exige FRETE_TROCA). */
    freteManualPorUnidade : number | null = null
    
    constructor(
        docEntry : number, 
        itemSaida : Array<ItemRetirada>,
        itemRecebido : Array<LinhasPedido>,
        liberacoes : Array<string> = [],
        freteManualPorUnidade : number | null = null){
        this.docEntry = docEntry
        this.itemSaida = itemSaida
        this.itemRecebido = itemRecebido
        this.liberacoes = liberacoes
        this.freteManualPorUnidade = freteManualPorUnidade
    }
}


export class ItemTroca{
    id : string
    quantidade : number
}
