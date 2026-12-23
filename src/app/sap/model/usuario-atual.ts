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

    get temVendedor() : boolean {
        return !!this.vendedor
    }

    origemLabel() : string {
        return ORIGEM_LABEL[this.origin] || this.origin
    }
}
