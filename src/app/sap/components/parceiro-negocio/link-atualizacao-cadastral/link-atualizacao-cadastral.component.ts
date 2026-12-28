import { ChangeDetectionStrategy, Component, DestroyRef, Input, ViewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { RotaAcessivelService } from '../../../../core/rota-acessivel.service';
import { BusinessPartnerService, LinkAtualizacaoCadastral } from '../../../../modulos/sap-shared/_services/business-partners.service';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { BusinessPartner } from '../../../model/business-partner/business-partner';
import { envioIncerto, mensagemErroVendaFutura, semSessao } from '../../venda-futura/mensagem-erro';

/** Botao que gera o link publico de atualizacao do cadastro. Cada geracao invalida o link anterior: so por clique e confirmacao. */
@Component({
  selector: 'app-link-atualizacao-cadastral',
  templateUrl: './link-atualizacao-cadastral.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class LinkAtualizacaoCadastralComponent {
  @Input() cliente: BusinessPartner;
  @ViewChild('modalLink') modalLink: ModalComponent;

  gerando = false;
  gerado: LinkAtualizacaoCadastral | null = null;
  copiado = false;

  constructor(private service: BusinessPartnerService, private alerta: AlertService, private rotas: RotaAcessivelService,
              private destroyRef: DestroyRef) {}

  get podeGerar(): boolean {
    return this.rotas.podeFazer('gerarLinkCadastro');
  }

  async gerar(): Promise<void> {
    if (this.gerando) return;
    const { CardCode, CardName } = this.cliente;
    this.gerando = true;
    const resposta = await this.alerta.confirm(
      `Gerar um novo link de atualização cadastral para ${CardName || CardCode}?\nO link anterior deixará de funcionar.\n` +
      'O novo link também será enviado por e-mail ao vendedor e ao comercial e publicado no grupo do Telegram.', 'Gerar link');
    if (!resposta.isConfirmed) {
      this.gerando = false;
      return;
    }
    this.service.gerarLinkAtualizacao(CardCode)
      .pipe(finalize(() => this.gerando = false), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: gerado => {
          this.gerado = gerado;
          this.copiado = false;
          this.modalLink.openModal();
        },
        error: err => this.avisarFalha(err),
      });
  }

  private avisarFalha(err: any): void {
    if (semSessao(err)) return;
    if (envioIncerto(err)) {
      this.alerta.atencao('Não foi possível confirmar se o link foi gerado, e o link anterior pode não funcionar mais. Gere o link de novo.',
        'Resultado não confirmado');
      return;
    }
    this.alerta.atencao(mensagemErroVendaFutura(err, 'Não foi possível gerar o link.'));
  }

  async copiar(campo: HTMLInputElement): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.gerado.link);
      this.copiado = true;
    } catch {
      // sem acesso a area de transferencia: deixa selecionado para copiar com o teclado
      campo.focus();
      campo.select();
    }
  }
}
