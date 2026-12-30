import { Component, EventEmitter, Input, OnDestroy, Output, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { AlertService } from '../../../../shared/service/alert.service';
import {
  AdiantamentoContratoService, AdiantamentoDoContrato, CandidatoVinculo, OperacaoContrato, PreviaVinculo,
} from '../../../service/adiantamento-contrato.service';
import { rotuloClasseAdiantamento } from '../classe-adiantamento';
import { avisarFalhaNoEnvio, mensagemErroVendaFutura } from '../mensagem-erro';
import { resultadoDesconhecido } from '../../../service/aguardar-operacao';

/**
 * Vincular um adiantamento pago e livre do cliente ao contrato e, opcionalmente, devolver
 * (nota de crédito, sequência Cancelado) os adiantamentos abertos que ele substitui.
 * A prévia é só informativa: o backend revalida tudo na hora de gravar.
 */
@Component({
  selector: 'app-vincular-adiantamento',
  templateUrl: './vincular-adiantamento.component.html',
  styleUrls: ['./vincular-adiantamento.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class VincularAdiantamentoComponent implements OnDestroy {
  @Input() contrato: number;
  @Output() concluido = new EventEmitter<OperacaoContrato>();

  previa: PreviaVinculo | null = null;
  carregando = false;
  /** A ultima previa falhou: a anterior nao vale mais (o saldo e os candidatos podem ter mudado). */
  erroPrevia = false;
  motivoErro = '';
  executando = false;
  substituir = new Set<number>();
  novo: number | null = null;
  resultado: OperacaoContrato | null = null;
  private previaEmCurso: Subscription | null = null;

  constructor(private service: AdiantamentoContratoService, private alertService: AlertService) {}

  private perguntaAberta = false;
  private saiu = false;

  /** Sair da tela fecha a pergunta aberta, e a resposta que ainda chegar vale como nao. */
  ngOnDestroy(): void {
    this.saiu = true;
    this.previaEmCurso?.unsubscribe();
    if (this.perguntaAberta) this.alertService.fechar();
  }

  private perguntar(...args: Parameters<AlertService['confirm']>): ReturnType<AlertService['confirm']> {
    this.perguntaAberta = true;
    return this.alertService.confirm(...args);
  }

  private confirmou(res: { isConfirmed: boolean }): boolean {
    this.perguntaAberta = false;
    return res.isConfirmed && !this.saiu;
  }

  private fechado = false;
  /** O conteudo continua vivo com o dialogo fechado: a previa que ainda repete para aqui, e reabrir le tudo de novo. */
  aoFechar(): void {
    this.fechado = true;
    this.previaEmCurso?.unsubscribe();
    this.carregando = false;
  }

  /** Só a última prévia vale (como um switchMap): marcar/desmarcar rápido cancela a anterior. */
  carregar(): void {
    if (this.fechado) return; // um vinculo pode terminar depois de fechar
    this.previaEmCurso?.unsubscribe();
    this.carregando = true;
    this.erroPrevia = false;
    this.resultado = null;
    this.previaEmCurso = this.service.previaVinculo(this.contrato, [...this.substituir]).subscribe({
      next: previa => {
        if (!this.mesmaSelecao(previa)) return;
        this.previa = previa;
        if (this.novo != null && !previa.candidatos.some(c => c.docEntry === this.novo && c.elegivel)) this.novo = null;
        this.carregando = false;
      },
      error: err => {
        this.previa = null; this.erroPrevia = true; this.carregando = false;
        this.motivoErro = mensagemErroVendaFutura(err, 'Não foi possível carregar a prévia do vínculo.');
      },
    });
  }

  /** A prévia responde para o conjunto de substituições que foi pedido; outro conjunto é resposta velha. */
  mesmaSelecao(previa: PreviaVinculo | null): boolean {
    const pedidos = previa?.substituir ?? [];
    return !!previa && pedidos.length === this.substituir.size && pedidos.every(e => this.substituir.has(e));
  }

  reiniciar(): void {
    this.fechado = false;
    this.previa = null;
    this.substituir.clear();
    this.novo = null;
    this.carregar();
  }

  alternarSubstituicao(a: AdiantamentoDoContrato): void {
    if (!a.substituivel) return;
    if (this.substituir.has(a.docEntry)) this.substituir.delete(a.docEntry);
    else this.substituir.add(a.docEntry);
    this.carregar();
  }

  escolher(c: CandidatoVinculo): void {
    if (c.elegivel) this.novo = c.docEntry;
  }

  get candidatosElegiveis(): CandidatoVinculo[] { return (this.previa?.candidatos ?? []).filter(c => c.elegivel); }
  get candidatosBloqueados(): CandidatoVinculo[] { return (this.previa?.candidatos ?? []).filter(c => !c.elegivel); }
  classeAdiantamento(classe: string): string {
    return rotuloClasseAdiantamento(classe);
  }

  get candidatoEscolhido(): CandidatoVinculo | null {
    return this.previa?.candidatos.find(c => c.docEntry === this.novo) ?? null;
  }

  get podeConfirmar(): boolean {
    const c = this.candidatoEscolhido;
    return !!this.previa && this.mesmaSelecao(this.previa) && !this.carregando && !this.executando &&
      this.previa.erros.length === 0 && !!c && c.elegivel;
  }

  /** Por que o Vincular está desabilitado; nulo quando pode confirmar ou já está processando. */
  get motivoNaoConfirma(): string | null {
    if (this.podeConfirmar || this.executando) return null;
    if (this.carregando) return 'Atualizando prévia...';
    if (this.previa?.erros.length) return 'Não é possível vincular: veja o motivo no topo.';
    if (!this.candidatosElegiveis.length) return 'Nenhum adiantamento disponível para vincular.';
    if (!this.candidatoEscolhido) return 'Escolha o adiantamento novo.';
    return 'Atualize a prévia para continuar.';
  }

  /** Texto para o leitor de tela enquanto a tela espera. */
  get anuncio(): string {
    if (this.executando) return 'Processando...';
    if (!this.carregando) return '';
    return this.previa ? 'Atualizando prévia...' : 'Consultando adiantamentos do contrato e do cliente...';
  }

  badgeComparacao(c: CandidatoVinculo): { texto: string; classe: string } {
    if (!c.elegivel) return { texto: 'Bloqueado', classe: 'badge-danger' };
    if (Number(c.diferenca) === 0) return { texto: 'OK', classe: 'badge-success' };
    return { texto: 'Dentro da tolerância', classe: 'badge-warning' };
  }

  moeda(valor: number): string {
    return Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  descricaoConfirmacao(): string {
    const c = this.candidatoEscolhido;
    const antigos = this.previa.adiantamentos.filter(a => this.substituir.has(a.docEntry));
    const devolver = antigos.map(a => `• Nº ${a.docNum} (DocEntry ${a.docEntry}, ${this.moeda(a.valor)})`).join('\n');
    return `Vincular o adiantamento Nº ${c.docNum} (DocEntry ${c.docEntry}, ${this.moeda(c.valor)}) ao contrato ${this.contrato}?` +
      (devolver && `\n\nSerão devolvidos (nota de crédito, sequência Cancelado) e desvinculados do contrato:\n${devolver}`) +
      '\n\nDepois de vincular, não é possível desfazer pelo portal.';
  }

  confirmar(): void {
    if (!this.podeConfirmar) return;
    this.perguntar(this.descricaoConfirmacao(), 'Confirmar vínculo', false, 'Cancelar', true).then(res => {
      if (!this.confirmou(res)) return;
      this.executando = true;
      this.service.vincular(this.contrato, {
        novoDocEntry: this.novo,
        substituirDocEntries: [...this.previa.substituir],
        valorConferido: this.previa.saldoNecessario,
      }).subscribe({
        next: op => this.acompanhar(op),
        error: err => {
          this.executando = false;
          if (avisarFalhaNoEnvio(this.alertService, err, 'O vínculo do adiantamento foi recusado.')) this.carregar();
        },
      });
    });
  }

  private acompanhar(op: OperacaoContrato): void {
    const terminar = (final: OperacaoContrato) => {
      this.executando = false;
      this.resultado = final;
      if (final.situacao === 'CONCLUIDO') {
        this.alertService.info('Adiantamento vinculado. ' + this.documentosTexto(final));
        this.concluido.emit(final);
      } else {
        if (resultadoDesconhecido(final))
          this.alertService.atencao('Não foi possível confirmar se o adiantamento foi vinculado. Confira os adiantamentos do contrato antes de repetir.',
            'Resultado não confirmado');
        else if (final.codigo === 'RESULTADO_INCERTO' && final.mensagem) this.alertService.atencao(final.mensagem);
        else this.alertService.error(final.mensagem ?? 'Não foi possível vincular o adiantamento.');
        this.carregar();
      }
    };
    if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') { terminar(op); return; }
    this.service.aguardar(this.contrato, op).subscribe({
      next: terminar,
      error: () => {
        this.executando = false;
        this.alertService.info('A operação continua em andamento. Reabra esta tela em instantes para conferir.');
      },
    });
  }

  documentosTexto(op: OperacaoContrato): string {
    const devolucoes = op.documentos.filter(d => d.tipo === 'DEVOLUCAO');
    if (!devolucoes.length) return '';
    return 'Notas de crédito: ' + devolucoes.map(d => `Nº ${d.docNum ?? '-'} (DocEntry ${d.docEntry})`).join(', ') + '.';
  }
}
