
import { LinhasPedido } from "../document/pedido-venda.model"
import { Item } from "../item"
import { ItemRetirada } from "./item-retirada"



/** Impressao digital da previa confirmada (PreviaTroca.assinatura + valores que o vendedor viu). */
export interface PreviaEsperada {
    diferencaTotal : number
    freteNovo : number
    assinatura : string
}

export class PedidoTroca{
    docEntry : number
    itemSaida : Array<ItemRetirada> 
    itemRecebido : Array<LinhasPedido>
    /** Nonces de liberacao (POST {docEntry}/liberacao) que o usuario ja trocou nesta troca. */
    liberacoes : Array<string> = []
    /** Frete digitado por unidade para a quantidade liquida adicionada (exige FRETE_TROCA). */
    freteManualPorUnidade : number | null = null
    /** So na confirmacao: o que o vendedor viu. O back recalcula dentro da trava e recusa (409) se divergir. */
    previaEsperada : PreviaEsperada | null = null
    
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
