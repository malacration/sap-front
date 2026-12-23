import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { EventoContrato, HistoricoContratoService } from '../../../service/historico-contrato.service';

/** Nome do documento do SAP pela tabela que o backend manda (DocTipo). */
const DOCUMENTOS: Record<string, string> = {
  ORDR: 'Pedido', OQUT: 'Cotação', ODPI: 'Adiantamento', OINV: 'Nota', ORIN: 'Devolução', OJDT: 'Lançamento',
}

/**
 * Aba "Histórico": o que foi feito no contrato, por quem e quando (@AR_CF_EVENTO). Somente leitura.
 * O backend confere papel e filial (403 vira aviso) e so manda o login para admin: a coluna Usuário
 * so aparece quando algum evento o traz.
 */
@Component({
  selector: 'app-historico-contrato',
  templateUrl: './historico-contrato.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false
})
export class HistoricoContratoComponent implements OnChanges, OnDestroy {

  @Input()
  idContrato: number

  eventos: EventoContrato[] = []
  loading = false
  erro: string | null = null
  /** Consultar de novo nao muda a permissao: o aviso vem sem o botao. */
  semPermissao = false

  constructor(private service: HistoricoContratoService, private ref: ChangeDetectorRef) {}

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
    this.erro = null
    this.semPermissao = false
    this.leitura = this.service.listar(this.idContrato).subscribe({
      next: it => { this.eventos = [...(it ?? [])].reverse(); this.loading = false; this.ref.markForCheck() },
      error: e => {
        this.eventos = []
        this.semPermissao = e?.status === 403
        this.erro = this.semPermissao
          ? 'Sem permissão para ver o histórico deste contrato.'
          : 'Não foi possível consultar o histórico do contrato.'
        this.loading = false
        this.ref.markForCheck()
      }
    })
  }

  get mostraUsuario(): boolean {
    return this.eventos.some(it => !!it.usuario)
  }

  documento(evento: EventoContrato): string {
    if (!evento.docTipo || (!evento.docNum && !evento.docEntry))
      return ''
    const nome = DOCUMENTOS[evento.docTipo] ?? evento.docTipo
    return evento.docNum ? `${nome} nº ${evento.docNum}` : `${nome} (DocEntry ${evento.docEntry})`
  }

  quando(evento: EventoContrato): string {
    const [ano, mes, dia] = (evento.data ?? '').split('-')
    const data = dia ? `${dia}/${mes}/${ano}` : ''
    return [data, evento.hora ?? ''].filter(it => it).join(' ')
  }

  temFrete(evento: EventoContrato): boolean {
    return evento.freteAntes != null || evento.freteDepois != null
  }
}
