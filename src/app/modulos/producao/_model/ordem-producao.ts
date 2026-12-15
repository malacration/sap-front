import { Option } from "../../../sap/model/form/option"

// Valores aceitos pelo backend em ?status= (StatusOrdemProducao no sap-rovema).
export const STATUS_ORDEM_PRODUCAO : Array<Option> = [
    new Option('PLANEJADA', 'Planejada'),
    new Option('LIBERADA', 'Liberada'),
    new Option('FECHADA', 'Fechada'),
    new Option('CANCELADA', 'Cancelada'),
]

// Prefixo do produto aceito pelo backend em ?tipo=.
export const TIPOS_ORDEM_PRODUCAO : Array<Option> = [
    new Option('INS', 'Insumo (INS)'),
    new Option('PDC', 'Produto (PDC)'),
    new Option('PAC', 'Ensacado (PAC)'),
]

const ROTULO_STATUS_SAP : Record<string, string> = {
    boposPlanned: 'Planejada',
    boposReleased: 'Liberada',
    boposClosed: 'Fechada',
    boposCancelled: 'Cancelada',
}

// O Service Layer devolve data como "2026-10-20" ou "2026-10-20T00:00:00Z"; a tela e o PDF mostram dd/mm/aaaa.
export function dataBr(valor : string) : string {
    const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ?? '')
    return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : (valor ?? '')
}

// AAAA-MM-DD que existe no calendario (2027-02-31 nao existe; new Date "conserta" para 03/03, entao confere).
export function isoDataValida(texto : string) : boolean {
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto ?? '')
    if(!partes)
        return false
    const [ano, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])]
    const data = new Date(Date.UTC(ano, mes - 1, dia))
    return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia
}

// Data que veio do Service Layer ("2027-03-27" ou "2027-03-27T00:00:00Z") -> AAAA-MM-DD; qualquer outra
// coisa -> null. O timestamp inteiro tem de ser valido (hora 00-23, minuto/segundo 00-59, fuso Z ou
// +-hh:mm ate 14:59), senao um valor corrompido como 2027-03-27T99:99:99+99:99 viraria uma validade "boa".
// So para valor do servidor: texto digitado pelo usuario nao passa por aqui.
const DATA_DO_SERVICE_LAYER = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)?)?$/

export function dataDoServiceLayer(valor : string) : string | null {
    const partes = DATA_DO_SERVICE_LAYER.exec((valor ?? '').trim())
    return partes && isoDataValida(partes[1]) ? partes[1] : null
}

export function numeroBr(valor : number, casas = 2) : string {
    if(valor == null || isNaN(valor))
        return ''
    return valor.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: casas })
}

// Soma dias a uma data do Service Layer e devolve dd/mm/aaaa (validade = fabricacao + dias do cadastro).
export function somaDiasBr(valor : string, dias : number) : string {
    const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ?? '')
    if(!partes || dias == null)
        return ''
    const data = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]) + dias))
    return dataBr(data.toISOString())
}

// Cadastro do produto acabado (OITM + estrutura), montado pelo backend no detalhe da ordem.
export class ProdutoDaOrdem {
    ValidadeDias : number
    PesoSaco : number
    UnidadeVenda : string
    Formula : number
}

export class OrdemProducaoLinha {
    LineNumber : number
    ItemNo : string
    ItemName : string
    // pit_Item (materia-prima), pit_Resource (recurso/maquina) ou pit_Text
    ItemType : string
    BaseQuantity : number
    PlannedQuantity : number
    IssuedQuantity : number
    Warehouse : string
}

export class OrdemProducao {
    AbsoluteEntry : number
    DocumentNumber : number
    ItemNo : string
    ProductDescription : string
    ProductionOrderStatus : string
    PlannedQuantity : number
    CompletedQuantity : number
    RejectedQuantity : number
    PostingDate : string
    StartDate : string
    DueDate : string
    Warehouse : string
    Remarks : string
    // Numero de bateladas (campo do SysFeed na OWOR). Vem so no detalhe.
    U_LbrOne_Batelada : number
    // Numero da ordem no SysFeed, lote e validade do produto acabado (campos de usuario da OWOR).
    // Lote e validade sao digitados no detalhe (autosave); validade vem como data do Service Layer.
    U_sysfeed_numero : string
    U_lote_producao : string
    U_validade_producao : string
    ProductionOrderLines : Array<OrdemProducaoLinha> = []
    // So no detalhe.
    Produto : ProdutoDaOrdem

    // Campos derivados para a tabela (app-table le propriedade, nao chama metodo).
    status : string
    produto : string
    lancamento : string
    inicio : string
    vencimento : string
    planejado : string
    concluido : string
    rejeitado : string

    static from(json : any) : OrdemProducao {
        const ordem = Object.assign(new OrdemProducao(), json)
        ordem.ProductionOrderLines = ordem.ProductionOrderLines ?? []
        ordem.status = ROTULO_STATUS_SAP[ordem.ProductionOrderStatus] ?? ordem.ProductionOrderStatus
        ordem.produto = [ordem.ItemNo, ordem.ProductDescription].filter(Boolean).join(' - ')
        ordem.lancamento = dataBr(ordem.PostingDate)
        ordem.inicio = dataBr(ordem.StartDate)
        ordem.vencimento = dataBr(ordem.DueDate)
        // Premix vem em kg com 3 casas (69.899); zero fica em branco, como o SAP mostra.
        ordem.planejado = numeroBr(ordem.PlannedQuantity || null, 3)
        ordem.concluido = numeroBr(ordem.CompletedQuantity || null, 3)
        ordem.rejeitado = numeroBr(ordem.RejectedQuantity || null, 3)
        return ordem
    }

    // Produto com codigo, como no cadastro: "PDC0000002 - OX REPRODUÇÃO".
    get produtoComCodigo() : string {
        return [this.ItemNo, this.ProductDescription].filter(Boolean).join(' - ')
    }

    get dataFabricacao() : string {
        return this.StartDate || this.PostingDate
    }

    // Validade impressa: a digitada na ordem; sem ela (ou se nao for uma data de verdade), a calculada
    // pelo cadastro do produto.
    get validade() : string {
        const gravada = dataDoServiceLayer(this.U_validade_producao)
        return gravada ? dataBr(gravada) : this.validadeCalculada
    }

    // Fabricacao + dias de validade do cadastro (U_ValidadeProduto do item).
    get validadeCalculada() : string {
        return somaDiasBr(this.dataFabricacao, this.Produto?.ValidadeDias)
    }

    // Copia com lote e validade trocados (o que esta digitado na tela), para o PDF nao esperar o autosave.
    comLoteValidade(lote : string, validade : string) : OrdemProducao {
        return OrdemProducao.from({ ...this, U_lote_producao: lote || null, U_validade_producao: validade || null })
    }

    // Ordem de embalagem: produto ensacado (PAC). A quantidade planejada dela ja e em sacos.
    get ensacado() : boolean {
        return (this.ItemNo ?? '').toUpperCase().startsWith('PAC')
    }

    get sacosPrevistos() : number {
        return this.ensacado ? this.PlannedQuantity : null
    }

    get pesoSaco() : number {
        return this.ensacado ? this.Produto?.PesoSaco : null
    }

    // Saco da ordem de embalagem: a linha de embalagem (EMB...) da estrutura, ex.: "SACARIA POWER 60x90".
    get sacaria() : OrdemProducaoLinha {
        return this.ProductionOrderLines.find(it => (it.ItemNo ?? '').toUpperCase().startsWith('EMB'))
    }

    get tamanhoSacaria() : string {
        return /(\d+\s*[xX]\s*\d+)/.exec(this.sacaria?.ItemName ?? '')?.[1] ?? ''
    }

    get bateladas() : number {
        return this.U_LbrOne_Batelada > 0 ? this.U_LbrOne_Batelada : null
    }

    // Peso de uma batida (kg): quantidade planejada dividida pelas bateladas.
    get pesoBatida() : number {
        return this.bateladas ? this.PlannedQuantity / this.bateladas : null
    }

    // Insumos que vao na batida: tudo que nao e recurso (maquina/mao de obra) nem linha de texto.
    get materiasPrimas() : Array<OrdemProducaoLinha> {
        return this.ProductionOrderLines.filter(it => it.ItemType != 'pit_Resource' && it.ItemType != 'pit_Text')
    }

    kgPorBatida(linha : OrdemProducaoLinha) : number {
        return this.bateladas ? linha.PlannedQuantity / this.bateladas : null
    }
}
