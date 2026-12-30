import { ChangeDetectionStrategy, Component, NgZone, OnDestroy, OnInit, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { filter, Subscription } from 'rxjs';
import { AlertService } from '../../shared/service/alert.service';
import { RascunhosAbertosService } from './rascunhos-abertos.service';

/** O navegador so procura versao nova ao abrir o sistema: a aba que fica aberta precisa perguntar. */
const CONFERIR_A_CADA_MS = 30 * 60 * 1000;

/** Avisa que ha versao nova ja baixada. Nunca recarrega sozinho: quem escolhe a hora e a pessoa. */
@Component({
    selector: 'app-nova-versao',
    templateUrl: './nova-versao.component.html',
    styleUrls: ['./nova-versao.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false
})
export class NovaVersaoComponent implements OnInit, OnDestroy {
  readonly disponivel = signal(false);
  private versoes: Subscription;
  private relogio: ReturnType<typeof setInterval>;

  constructor(private atualizacao: SwUpdate, private rascunhos: RascunhosAbertosService, private alerta: AlertService, private zona: NgZone) {}

  ngOnInit(): void {
    if (!this.atualizacao.isEnabled) return;
    this.versoes = this.atualizacao.versionUpdates.pipe(filter(it => it.type === 'VERSION_READY')).subscribe(() => this.disponivel.set(true));
    // fora da zona: o relogio nao deve redesenhar a tela. Sem rede a consulta falha, e a proxima tenta de novo.
    this.zona.runOutsideAngular(() => this.relogio = setInterval(() => this.atualizacao.checkForUpdate().catch(() => false), CONFERIR_A_CADA_MS));
  }

  ngOnDestroy(): void {
    this.versoes?.unsubscribe();
    clearInterval(this.relogio);
  }

  /** O aviso volta na proxima versao; recarregar a pagina por conta propria tambem atualiza. */
  depois(): void { this.disponivel.set(false); }

  async recarregar(): Promise<void> {
    const situacao = this.rascunhos.situacao;
    if (situacao === 'enviando') {
      this.alerta.atencao('Há uma retirada ou troca sendo enviada. Espere terminar para recarregar.');
      return;
    }
    if (situacao === 'rascunho') {
      const resposta = await this.alerta.confirm('Há uma retirada ou troca em preenchimento. Se recarregar agora, os dados digitados serão perdidos.',
        'Recarregar', true, 'Voltar');
      if (!resposta.isConfirmed) return;
      this.rascunhos.descartados = true;
    }
    this.recarregarPagina();
  }

  protected recarregarPagina(): void { window.location.reload(); }
}
