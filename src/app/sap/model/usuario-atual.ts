export class VendedorVinculado {
    salesEmployeeCode : number
    salesEmployeeName : string
}

const ORIGEM_LABEL : { [origem : string] : string } = {
    SalePerson : 'Vendedor',
    EmployeesInfo : 'Funcionário',
    BusinessPartner : 'Cliente',
}

export class UsuarioAtual {
    id : string
    userName : string
    emailAddress : string
    origin : string
    bussinesPlace : Array<number> = []
    roles : Array<string> = []
    /** Vendedor vinculado ao login, qualquer que seja a origem. Ausente enquanto o back nao o envia. */
    salesPersonCode? : number | null
    vendedor : VendedorVinculado = null
    /** O que falta no cadastro do SAP quando o login esta sem filial (texto pronto do back). */
    avisoFilial? : string | null

    get temVendedor() : boolean {
        return !!this.vendedor
    }

    origemLabel() : string {
        return ORIGEM_LABEL[this.origin] || this.origin
    }
}
