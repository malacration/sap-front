import { formatCurrency } from "@angular/common";
import { Action, ActionReturn } from "../../../shared/components/action/action.model";

export class EntregaPendenteBaixa {
  DocEntry: number;
  DocNum: number;
  ValorNota: number;
  ValorAplicavel: number;
  /** O que os adiantamentos pagos nao cobrem da nota; 0 = cobrem tudo. A sobra do cliente nunca vem aqui, nem e baixada. */
  Diferenca: number;
  TemAdiantamento: boolean;
  acoesBloqueadas = false;

  get valorNotaCurrency() {
    return formatCurrency(this.ValorNota, 'pt', 'R$');
  }

  get valorAplicavelCurrency() {
    return formatCurrency(this.ValorAplicavel, 'pt', 'R$');
  }

  get diferencaCurrency() {
    return formatCurrency(this.Diferenca, 'pt', 'R$');
  }

  private get temSaldo(): boolean { return this.TemAdiantamento && Number(this.ValorAplicavel) > 0; }
  private get falta(): boolean { return Number(this.Diferenca) > 0; }

  get orientacao(): string {
    if (!this.temSaldo) return 'Sem adiantamento pago para apropriar';
    return this.falta ? '' : 'Os adiantamentos cobrem a nota: a rotina automática faz a baixa. Se ela continuar aqui, use "Correção de pendências"';
  }

  getActions(): Action[] {
    if (this.acoesBloqueadas || !this.temSaldo || !this.falta)
      return [];
    return [
      new Action("Baixar c/ Spread", new ActionReturn("baixarSpread", this), "fa-solid fa-coins", "warning"),
    ];
  }
}
