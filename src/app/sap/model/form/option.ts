
export class Option{
    value : string
    description : string
    /** Aparece na lista, mas não pode ser escolhida. Só no modo simples do app-select. */
    disabled? : boolean

    constructor(value, description, disabled = false){
        this.value = value;
        this.description = description;
        if(disabled)
            this.disabled = true;
    }
}

/**
 * Grupo de opções do modo multiple do app-select: o rótulo vira o nó pai, que é marcável (marca
 * as opções que o grupo oferece) e recolhível.
 */
export class OptionGroup{
    label : string
    options : Array<Option>

    constructor(label, options){
        this.label = label;
        this.options = options;
    }
}
