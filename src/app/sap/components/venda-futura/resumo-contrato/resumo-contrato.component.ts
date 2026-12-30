import { formatCurrency } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { ResumoContrato, VendaFuturaService } from '../../../service/venda-futura.service';

/** Contrato x adiantamentos e entregas, no alto do contrato aberto. As contas vêm prontas do servidor, pela mesma consulta da lista. */
@Component({
  selector: 'app-resumo-contrato',
  templateUrl: './resumo-contrato.component.html',
  styleUrls: ['./resumo-contrato.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class ResumoContratoComponent implements OnChanges, OnDestroy {
  @Input() contrato: number;

  /** Nulo = ainda não lido, ou a leitura falhou: nunca mostrar como zero. */
  resumo: ResumoContrato | null = null;
  erro = false;
  private leitura: Subscription;

  constructor(private vendaFuturaService: VendaFuturaService) {}

  ngOnChanges(): void { this.carregar(); }
  ngOnDestroy(): void { this.leitura?.unsubscribe(); }

  /** Tira da tela os valores de antes: quem chama está relendo o contrato e chama `carregar` quando terminar. */
  aguardar(): void {
    this.leitura?.unsubscribe();
    this.resumo = null;
    this.erro = false;
  }

  carregar(): void {
    this.aguardar();
    const contrato = this.contrato;
    if (contrato == null) return;
    this.leitura = this.vendaFuturaService.getResumo(contrato).subscribe({
      // a API antiga não conhece o resumo e responde com o contrato inteiro
      next: resumo => { if (resumo?.contrato === contrato) this.resumo = resumo; else this.erro = true; },
      error: () => this.erro = true,
    });
  }

  get desbalanceado(): boolean { return this.resumo?.situacao === 'FALTAM' || this.resumo?.situacao === 'SOBRAM'; }

  moeda(valor: number): string { return formatCurrency(Math.abs(valor), 'pt', 'R$'); }
}
