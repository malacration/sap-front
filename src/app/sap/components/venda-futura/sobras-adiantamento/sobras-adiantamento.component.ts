import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { SobraAdiantamento, SobraAdiantamentoService } from '../../../service/sobra-adiantamento.service';

/**
 * Aba "Pendentes de Baixa": centavos que sobraram no adiantamento depois de todas as entregas.
 * Somente leitura; o acerto dos casos existentes e manual no SAP. Os novos sao absorvidos na
 * apropriacao (venda-futura.sobra-tolerancia).
 */
@Component({
  selector: 'app-sobras-adiantamento',
  templateUrl: './sobras-adiantamento.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class SobrasAdiantamentoComponent implements OnChanges, OnDestroy {

  @Input()
  idContrato: number

  sobras: SobraAdiantamento[] = []
  loading = false
  erro = false

  constructor(private service: SobraAdiantamentoService, private ref: ChangeDetectorRef) {}

  ngOnChanges(): void {
    this.carregar()
  }

  private leitura: Subscription

  /** A leitura pode repetir por varios segundos: nao continua depois de sair nem responde por outro contrato. */
  ngOnDestroy(): void {
    this.leitura?.unsubscribe()
  }

  carregar(): void {
    this.leitura?.unsubscribe()
    if (!this.idContrato)
      return
    this.loading = true
    this.erro = false
    this.leitura = this.service.listar(this.idContrato).subscribe({
      next: it => { this.sobras = it ?? []; this.loading = false; this.ref.markForCheck() },
      error: () => { this.sobras = []; this.erro = true; this.loading = false; this.ref.markForCheck() }
    })
  }

  get total(): number {
    return this.sobras.reduce((acc, it) => acc + (it.Sobra ?? 0), 0)
  }
}
