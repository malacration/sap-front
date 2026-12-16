import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, OnInit, Output, ViewChild } from '@angular/core';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { OperacaoContrato } from '../../../service/adiantamento-contrato.service';
import { DevolucaoEntregaService, PreviaDevolucaoEntrega } from '../../../service/devolucao-entrega.service';
import { DocumentLines } from '../../../model/markting/future-delivery-sales';

/**
 * Emitir devolução de uma nota de entrega NÃO apropriada (aba Entregas do contrato). A prévia é
 * informativa: o backend revalida tudo na hora de emitir. A chave da operação nasce ao abrir o
 * modal e é reaproveitada ao tentar de novo, para um reenvio nunca virar uma segunda devolução.
 */
@Component({
  selector: 'app-devolucao-entrega',
  templateUrl: './devolucao-entrega.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class DevolucaoEntregaComponent implements OnInit {

  static readonly PAPEL = 'vf_devolucao_entrega';

  @Output() concluida = new EventEmitter<OperacaoContrato>();
  @ViewChild('modal', { static: true }) modal: ModalComponent;

  contrato: number;
  nota: number;
  previa: PreviaDevolucaoEntrega | null = null;
  quantidades: { [linha: number]: number } = {};
  carregando = false;
  executando = false;
  erroPrevia: string | null = null;
  resultado: OperacaoContrato | null = null;
  private chave = '';

  constructor(private service: DevolucaoEntregaService, private alertService: AlertService,
              private authService: AuthService, private ref: ChangeDetectorRef) {}

  ngOnInit(): void {
    // a acao "Emitir devolucao" da linha de entrega so aparece para quem pode emitir
    DocumentLines.podeEmitirDevolucao = this.authService.hasRole('admin') || this.authService.hasRole(DevolucaoEntregaComponent.PAPEL);
  }

  abrir(contrato: number, nota: number): void {
    this.contrato = contrato;
    this.nota = nota;
    this.previa = null;
    this.quantidades = {};
    this.resultado = null;
    this.erroPrevia = null;
    this.chave = DevolucaoEntregaComponent.novaChave();
    this.modal.openModal();
    this.carregar();
  }

  carregar(): void {
    this.carregando = true;
    this.service.previa(this.contrato, this.nota).subscribe({
      next: previa => { this.previa = previa; this.carregando = false; this.ref.markForCheck(); },
      error: err => {
        this.erroPrevia = err?.error?.message ?? 'Não foi possível carregar a nota.';
        this.carregando = false;
        this.ref.markForCheck();
      },
    });
  }

  get linhasPedidas(): Array<{ linha: number; quantidade: number }> {
    return Object.entries(this.quantidades)
      .map(([linha, quantidade]) => ({ linha: Number(linha), quantidade: Number(quantidade) || 0 }))
      .filter(it => it.quantidade > 0);
  }

  get valorEstimado(): number {
    return this.linhasPedidas.reduce((acc, it) => {
      const linha = this.previa?.linhas.find(l => l.linha === it.linha);
      return acc + (linha ? linha.precoUnitario * it.quantidade : 0);
    }, 0);
  }

  quantidadeInvalida(linha: number): boolean {
    const q = Number(this.quantidades[linha] ?? 0);
    const disponivel = this.previa?.linhas.find(l => l.linha === linha)?.disponivel ?? 0;
    return q < 0 || q > disponivel;
  }

  get podeConfirmar(): boolean {
    return !!this.previa && this.previa.bloqueios.length === 0 && !this.executando && !this.resultado
      && this.linhasPedidas.length > 0 && !this.previa.linhas.some(l => this.quantidadeInvalida(l.linha));
  }

  confirmar(): void {
    if (!this.podeConfirmar || !this.previa) return;
    const itens = this.linhasPedidas.map(it => {
      const l = this.previa!.linhas.find(x => x.linha === it.linha)!;
      return `${l.item}: ${it.quantidade} ${l.unidade ?? ''}`;
    }).join('; ');
    this.alertService.confirm(
      `Emitir a devolução fiscal da NF ${this.previa.notaNum} (${this.previa.clienteNome ?? this.previa.cliente}, filial ${this.previa.filial})? ` +
      `Itens: ${itens}. Valor estimado ${this.moeda(this.valorEstimado)}; o SAP calcula os valores fiscais.`
    ).then(it => { if (it.isConfirmed) this.enviar(); });
  }

  private enviar(): void {
    this.executando = true;
    this.service.devolver(this.contrato, this.nota, { chave: this.chave, linhas: this.linhasPedidas }).subscribe({
      next: op => this.acompanhar(op),
      error: err => {
        this.executando = false;
        this.alertService.error(err?.error?.message ?? 'Não foi possível enviar a devolução.');
        this.ref.markForCheck();
      },
    });
  }

  private acompanhar(op: OperacaoContrato): void {
    const terminar = (final: OperacaoContrato) => {
      this.executando = false;
      if (final.situacao === 'CONCLUIDO') {
        this.resultado = final;
        this.concluida.emit(final);
      } else {
        // ERRO: a mesma chave tenta de novo e o backend confere o que ja foi gravado
        this.alertService.error(final.mensagem ?? 'Não foi possível emitir a devolução.');
      }
      this.ref.markForCheck();
    };
    if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') {
      terminar(op);
      return;
    }
    this.service.aguardar(this.contrato, op).subscribe({
      next: terminar,
      error: () => {
        this.executando = false;
        this.alertService.error('A devolução ainda está em processamento. Abra a entrega de novo em instantes para conferir.');
        this.ref.markForCheck();
      },
    });
  }

  fechar(): void {
    this.modal.closeModal();
  }

  moeda(valor: number): string {
    return (valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  static novaChave(): string {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) return c.randomUUID();
    return 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
}
