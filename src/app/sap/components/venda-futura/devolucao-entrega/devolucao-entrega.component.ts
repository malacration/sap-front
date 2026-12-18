import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, OnInit, Output, ViewChild } from '@angular/core';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { BatchStock } from '../../../../modulos/sap-shared/_models/BatchStock.model';
import { OperacaoContrato } from '../../../service/adiantamento-contrato.service';
import { DevolucaoEntregaService, ItensDevolucao, PedidoDevolucaoV2, PreviaDevolucaoV2 } from '../../../service/devolucao-entrega.service';
import { DocumentLines } from '../../../model/markting/future-delivery-sales';

@Component({
  selector: 'app-devolucao-entrega', templateUrl: './devolucao-entrega.component.html',
  changeDetection: ChangeDetectionStrategy.Eager, standalone: false,
})
export class DevolucaoEntregaComponent implements OnInit {
  static readonly PAPEL = 'vf_devolucao_entrega';
  @Output() concluida = new EventEmitter<OperacaoContrato>();
  @ViewChild('modal', { static: true }) modal: ModalComponent;
  contrato: number; nota: number;
  itens: ItensDevolucao | null = null;
  previa: PreviaDevolucaoV2 | null = null;
  quantidades: Record<number, number> = {};
  lotesSelecionados: Record<number, BatchStock[]> = {};
  lotesDisponiveis: Record<number, BatchStock[]> = {};
  carregando = false; executando = false; erroPrevia: string | null = null;
  resultado: OperacaoContrato | null = null;
  pendente: PedidoDevolucaoV2 | null = null;
  private chave = '';
  private revisao = 0;

  constructor(private service: DevolucaoEntregaService, private alertService: AlertService,
              private authService: AuthService, private ref: ChangeDetectorRef) {}

  ngOnInit(): void {
    DocumentLines.podeEmitirDevolucao = this.authService.hasRole('admin') || this.authService.hasRole(DevolucaoEntregaComponent.PAPEL);
  }

  abrir(contrato: number, nota: number): void {
    if (this.executando || this.carregando) return;
    this.contrato = contrato; this.nota = nota; this.itens = null; this.previa = null;
    this.quantidades = {}; this.lotesSelecionados = {}; this.lotesDisponiveis = {};
    this.resultado = null; this.erroPrevia = null; this.revisao++;
    try {
      const gravado = localStorage.getItem(this.chaveArmazenamento());
      this.pendente = gravado ? JSON.parse(gravado) : null;
    } catch {
      this.pendente = null;
      this.erroPrevia = 'Não foi possível consultar a confirmação salva neste navegador.';
    }
    this.chave = this.pendente?.chave ?? DevolucaoEntregaComponent.novaChave();
    this.modal.openModal();
    if (!this.erroPrevia) this.carregar();
  }

  carregar(): void {
    this.carregando = true; this.erroPrevia = null;
    this.service.itens(this.contrato, this.nota).subscribe({
      next: itens => {
        this.itens = itens;
        this.lotesDisponiveis = Object.fromEntries(itens.linhas.map(l => [l.linha, l.lotes.map(b => Object.assign(new BatchStock(), {
          DistNumber: b.lote, Quantity: b.disponivel, ItemCode: l.item, ExpDate: null,
        }))]));
        this.carregando = false; this.ref.markForCheck();
      },
      error: err => { this.erroPrevia = err?.error?.message ?? 'Não foi possível carregar os itens da nota.'; this.carregando = false; this.ref.markForCheck(); },
    });
  }

  alterar(): void { this.previa = null; this.revisao++; }
  editarLotes(linha: number): void {
    delete this.lotesSelecionados[linha];
    this.quantidades[linha] = 0;
    this.alterar();
  }
  selecionarLotes(linha: number, lotes: BatchStock[]): void {
    this.lotesSelecionados[linha] = lotes;
    this.quantidades[linha] = Number(lotes.reduce((total, lote) => total + Number(lote.Quantity), 0).toFixed(10));
    this.alterar();
  }
  get linhasPedidas(): PedidoDevolucaoV2['linhas'] {
    return (this.itens?.linhas ?? []).filter(l => Number(this.quantidades[l.linha]) > 0).map(l => ({
      linha: l.linha, item: l.item, quantidade: Number(this.quantidades[l.linha]),
      lotes: (this.lotesSelecionados[l.linha] ?? []).map(b => ({ lote: b.DistNumber, quantidade: Number(b.Quantity) })),
    }));
  }
  quantidadeInvalida(linha: number): boolean {
    const q = Number(this.quantidades[linha] ?? 0);
    const disponivel = this.itens?.linhas.find(l => l.linha === linha)?.disponivel ?? 0;
    return !Number.isFinite(q) || q < 0 || q > disponivel;
  }
  get podeConsultar(): boolean {
    return !!this.itens && !this.pendente && !this.executando && !this.carregando && !this.resultado &&
      this.itens.bloqueios.length === 0 && this.linhasPedidas.length > 0 && !this.itens.linhas.some(l => this.quantidadeInvalida(l.linha));
  }
  get podeConfirmar(): boolean {
    return this.podeConsultar && !!this.previa?.selecao && this.previa.bloqueios.length === 0;
  }
  consultarPrevia(): void {
    if (!this.podeConsultar) return;
    const revisao = this.revisao;
    const pedido: PedidoDevolucaoV2 = { chave: this.chave, linhas: this.linhasPedidas };
    this.executando = true;
    this.service.previaSelecao(this.contrato, this.nota, pedido).subscribe({
      next: previa => { if (revisao === this.revisao) this.previa = previa; this.executando = false; this.ref.markForCheck(); },
      error: err => { this.executando = false; this.alertService.error(err?.error?.message ?? 'Não foi possível calcular a prévia.'); this.ref.markForCheck(); },
    });
  }
  confirmar(): void {
    if (!this.podeConfirmar || !this.previa?.selecao) return;
    const revisao = this.revisao;
    const pedido: PedidoDevolucaoV2 = { chave: this.chave, linhas: this.linhasPedidas, previaEsperada: {
      assinatura: this.previa.assinatura, valorDevolucao: this.previa.selecao.valorDevolucao,
      valorLiberado: this.previa.apropriacao.valorLiberado,
    } };
    this.alertService.confirm(`Emitir a devolução fiscal estimada em ${this.moeda(pedido.previaEsperada!.valorDevolucao)}?`)
      .then(result => {
        if (!result.isConfirmed || revisao !== this.revisao || !this.podeConfirmar) return;
        try { localStorage.setItem(this.chaveArmazenamento(), JSON.stringify(pedido)); }
        catch { this.alertService.error('Não foi possível guardar a confirmação. Verifique o armazenamento do navegador.'); return; }
        this.pendente = pedido;
        this.enviarPendente();
      });
  }
  enviarPendente(): void {
    if (!this.pendente || this.executando) return;
    this.executando = true;
    this.service.devolverV2(this.contrato, this.nota, this.pendente).subscribe({
      next: op => this.acompanhar(op),
      error: err => {
        this.executando = false;
        if (err?.status === 409 && err?.error?.codigo === 'PREVIA_DIVERGENTE') {
          localStorage.removeItem(this.chaveArmazenamento()); this.pendente = null; this.previa = null;
          this.chave = DevolucaoEntregaComponent.novaChave(); this.carregar();
        }
        this.alertService.error(err?.error?.message ?? 'Não foi possível confirmar o resultado. Repita com a mesma confirmação.');
        this.ref.markForCheck();
      },
    });
  }
  private acompanhar(op: OperacaoContrato): void {
    const terminar = (final: OperacaoContrato) => {
      this.executando = false;
      if (final.situacao === 'CONCLUIDO') {
        localStorage.removeItem(this.chaveArmazenamento()); this.pendente = null;
        this.resultado = final; this.concluida.emit(final);
      } else this.alertService.error(final.mensagem ?? 'A operação precisa ser retomada com a mesma confirmação.');
      this.ref.markForCheck();
    };
    if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') return terminar(op);
    this.service.aguardar(this.contrato, op).subscribe({ next: terminar, error: () => {
      this.executando = false; this.alertService.error('A operação ainda não foi confirmada. Repita com a mesma confirmação.'); this.ref.markForCheck();
    } });
  }
  fechar(): void { this.modal.closeModal(); }
  moeda(valor: number): string { return (valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  private chaveArmazenamento(): string { return `devolucao-entrega:${this.contrato}:${this.nota}`; }
  static novaChave(): string {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) return c.randomUUID();
    return 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
}
