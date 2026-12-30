import { HttpContext } from '@angular/common/http';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, OnDestroy, OnInit, Output, ViewChild } from '@angular/core';
import { EMPTY, Observable, Subject, Subscription } from 'rxjs';
import { share, switchMap, takeUntil, tap } from 'rxjs/operators';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { BatchStock } from '../../../../modulos/sap-shared/_models/BatchStock.model';
import { OperacaoContrato } from '../../../service/adiantamento-contrato.service';
import { BloqueioDevolucao, DevolucaoAConcluir, DevolucaoEntregaService, ItensDevolucao, PedidoDevolucaoV2, PreviaDevolucaoV2 } from '../../../service/devolucao-entrega.service';
import { chaveGuardada, usuarioDoToken } from '../../../../core/guardados-por-usuario';
import { SILENT_ERRORS } from '../../../../interceptors/error.interceptor';
import { mensagemErroVendaFutura, semSessao } from '../mensagem-erro';
import { emAndamento, resultadoDesconhecido } from '../../../service/aguardar-operacao';
import { AcaoDevolucao, DocumentLines } from '../../../model/markting/future-delivery-sales';

type AcaoEmCurso = 'Emitir' | 'Retomar' | 'Concluir';

@Component({
  selector: 'app-devolucao-entrega', templateUrl: './devolucao-entrega.component.html',
  changeDetection: ChangeDetectionStrategy.Eager, standalone: false,
})
export class DevolucaoEntregaComponent implements OnInit, OnDestroy {
  static readonly PAPEL = 'vf_devolucao_entrega';
  @Output() concluida = new EventEmitter<OperacaoContrato>();
  @ViewChild('modal', { static: true }) modal: ModalComponent;
  contrato: number; nota: number; notaFiscal: string | number | null = null;
  itens: ItensDevolucao | null = null;
  previa: PreviaDevolucaoV2 | null = null;
  quantidades: Record<number, number> = {};
  lotesSelecionados: Record<number, BatchStock[]> = {};
  lotesDisponiveis: Record<number, BatchStock[]> = {};
  /** Lendo a previa: nada e gravado, entao a tela continua livre para mudar ou fechar. */
  calculando = false; previaDemorou = false;
  carregando = false; erroPrevia: string | null = null; erroItens = false;
  acaoEmCurso: AcaoEmCurso | null = null;
  tempoDecorrido = '0:00';
  private cronometro?: ReturnType<typeof setInterval>;
  resultado: OperacaoContrato | null = null;
  pendente: PedidoDevolucaoV2 | null = null;
  /** A última tentativa da operação pendente terminou em erro: oferece descartar. */
  erroPendente = false;
  /** Quando a confirmação pendente foi enviada. */
  pendenteEm: number | undefined;
  /** Devolução desta nota gravada no SAP e não terminada: concluir toma o lugar do formulário. */
  aConcluir: DevolucaoAConcluir | null = null;
  /** Ao abrir, o SAP não tinha devolução por concluir: a confirmação guardada pode ser descartada. */
  nadaNoSap = false;
  private chave = '';
  private revisao = 0;
  /** O botao que abriu o dialogo. */
  private acao: AcaoDevolucao = 'Emitir';

  constructor(private service: DevolucaoEntregaService, private alertService: AlertService,
              private authService: AuthService, private ref: ChangeDetectorRef) {}

  ngOnInit(): void {
    DocumentLines.podeEmitirDevolucao = this.authService.hasRole('admin') || this.authService.hasRole(DevolucaoEntregaComponent.PAPEL);
  }

  private perguntaAberta = false;
  private saiu = false;
  private readonly fechou = new Subject<void>();

  /** Sair da tela fecha a pergunta aberta, e a resposta que ainda chegar vale como nao. */
  ngOnDestroy(): void {
    this.saiu = true;
    this.aoFechar();
    if (this.perguntaAberta) this.alertService.fechar();
  }

  get executando(): boolean { return this.acaoEmCurso !== null; }

  get rotuloProgresso(): string {
    return this.acaoEmCurso ? { Emitir: 'Emitindo', Retomar: 'Retomando', Concluir: 'Concluindo' }[this.acaoEmCurso] : '';
  }

  private iniciarExecucao(acao: AcaoEmCurso): void {
    this.acaoEmCurso = acao;
    this.tempoDecorrido = '0:00';
    const inicio = Date.now();
    this.cronometro = setInterval(() => {
      const segundos = Math.max(0, Math.floor((Date.now() - inicio) / 1000));
      this.tempoDecorrido = `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`;
      this.ref.markForCheck();
    }, 1000);
    this.ref.markForCheck();
  }

  private pararCronometro(): void {
    clearInterval(this.cronometro);
    this.cronometro = undefined;
  }

  private terminarExecucao(): void {
    this.acaoEmCurso = null;
    this.pararCronometro();
  }

  aoFechar(): void {
    this.fechou.next();
    this.terminarExecucao();
    this.cancelarLeituras();
  }

  private leituraItens: Subscription;
  private leituraPrevia: Subscription;

  /** Uma leitura pode repetir por varios segundos: fechar, sair ou abrir outra nota a encerra. */
  cancelarLeituras(): void {
    this.leituraItens?.unsubscribe(); this.carregando = false;
    this.cancelarPrevia();
  }

  private cancelarPrevia(): void {
    this.leituraPrevia?.unsubscribe(); this.calculando = this.previaDemorou = false;
  }

  private perguntar(texto: string): ReturnType<AlertService['confirm']> {
    this.perguntaAberta = true;
    return this.alertService.confirm(texto);
  }

  private confirmou(res: { isConfirmed: boolean }): boolean {
    this.perguntaAberta = false;
    return res.isConfirmed && !this.saiu;
  }

  /** Comeca pelo botao clicado; o que o SAP responder corrige, porque a lista pode estar velha. */
  get titulo(): string {
    const retomar = !!this.aConcluir || (!!this.pendente && this.acaoEmCurso !== 'Emitir');
    const acao = retomar ? 'Retomar' : !this.itens || this.itens.bloqueios.length ? this.acao : this.nadaADevolver ? 'Conferir' : 'Emitir';
    return `${acao} devolução da entrega`;
  }

  abrir(contrato: number, nota: number, notaFiscal: string | number | null = null, acao: AcaoDevolucao = 'Emitir'): void {
    if (this.executando) return;
    this.acao = acao;
    this.cancelarLeituras();
    this.contrato = contrato; this.nota = nota; this.notaFiscal = notaFiscal; this.itens = null; this.previa = null;
    this.quantidades = {}; this.lotesSelecionados = {}; this.lotesDisponiveis = {};
    this.resultado = null; this.erroPrevia = null; this.erroPendente = false; this.aConcluir = null; this.revisao++;
    try {
      const gravado = localStorage.getItem(this.chaveArmazenamento());
      const salva: (PedidoDevolucaoV2 & { em?: number; incerto?: true }) | null = gravado ? JSON.parse(gravado) : null;
      this.pendenteEm = salva?.em;
      if (salva) { delete salva.em; delete salva.incerto; } // sao so do navegador, nao vao no pedido
      // sem a chave (a limpeza antiga deixava so a data) nao ha o que retomar; quem diz se algo parou e o SAP
      this.pendente = salva?.chave ? salva : null;
    } catch {
      this.pendente = null;
      this.erroPrevia = 'Não foi possível consultar a confirmação salva neste navegador.';
    }
    this.chave = this.pendente?.chave ?? DevolucaoEntregaComponent.novaChave();
    this.modal.openModal();
    if (!this.erroPrevia) this.conferir();
  }

  /** Ha confirmacao guardada neste navegador para a nota: a operacao ainda precisa ser retomada. */
  temPendente(contrato: number, nota: number): boolean {
    try { return !!localStorage.getItem(this.chaveArmazenamento(contrato, nota)); } catch { return false; }
  }

  /** O servidor nao conseguiu ler o que ja voltou: bloqueia, mas consultar de novo pode resolver. */
  naoVerificado(bloqueio: BloqueioDevolucao): boolean { return bloqueio.codigo === 'DEVOLVIDO_NAO_VERIFICADO'; }

  get nadaADevolver(): boolean {
    return !!this.itens && !this.itens.bloqueios.length && !this.itens.linhas.some(l => l.disponivel > 0);
  }

  /** Antes dos itens: uma devolução parada no meio, de qualquer usuário, tem de terminar primeiro. */
  conferir(): void {
    this.aConcluir = null; this.nadaNoSap = false; this.itens = null; this.previa = null;
    this.ler(this.service.pendente(this.contrato, this.nota).pipe(
      tap(devolucao => {
        this.aConcluir = devolucao; this.nadaNoSap = !devolucao;
        if (!devolucao && !this.pendente) this.esquecerChave();
      }),
      switchMap(devolucao => devolucao ? EMPTY : this.service.itens(this.contrato, this.nota)),
    ));
  }

  /** Uma falha pode ter vindo depois de gravar, e a prévia pode acusar a devolução de outra pessoa: se o SAP a tem, a tela passa a concluí-la. */
  private procurarPendente(): void {
    this.leituraItens?.unsubscribe();
    this.leituraItens = this.service.pendente(this.contrato, this.nota).subscribe({
      next: devolucao => {
        if (!devolucao) return;
        this.aConcluir = devolucao; this.itens = null; this.previa = null; this.ref.markForCheck();
      },
      error: () => { /* a tela já mostra o motivo, e abrir de novo confere outra vez */ },
    });
  }

  carregar(): void { this.ler(this.service.itens(this.contrato, this.nota)); }

  private ler(leitura: Observable<ItensDevolucao>): void {
    this.cancelarLeituras();
    this.carregando = true; this.erroPrevia = null; this.erroItens = false;
    this.leituraItens = leitura.subscribe({
      next: itens => {
        this.itens = itens;
        this.lotesDisponiveis = Object.fromEntries(itens.linhas.map(l => [l.linha, l.lotes.map(b => Object.assign(new BatchStock(), {
          DistNumber: b.lote, Quantity: b.disponivel, ItemCode: l.item, ExpDate: null,
        }))]));
        this.carregando = false; this.ref.markForCheck();
      },
      complete: () => { this.carregando = false; this.ref.markForCheck(); },
      error: err => { this.erroPrevia = mensagemErroVendaFutura(err, 'Não foi possível carregar os itens da nota.'); this.erroItens = true; this.carregando = false; this.ref.markForCheck(); },
    });
  }

  alterar(): void { this.cancelarPrevia(); this.previa = null; this.revisao++; }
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
    return !!this.itens && !this.pendente && !this.executando && !this.calculando && !this.carregando && !this.resultado &&
      this.itens.bloqueios.length === 0 && this.linhasPedidas.length > 0 && !this.itens.linhas.some(l => this.quantidadeInvalida(l.linha));
  }
  get podeConfirmar(): boolean {
    return this.podeConsultar && !!this.previa?.selecao && this.previa.bloqueios.length === 0;
  }
  consultarPrevia(): void {
    if (!this.podeConsultar) return;
    const pedido: PedidoDevolucaoV2 = { chave: this.chave, linhas: this.linhasPedidas };
    this.cancelarPrevia();
    this.calculando = true;
    this.leituraPrevia = this.service.previaSelecao(this.contrato, this.nota, pedido).subscribe({
      next: previa => {
        this.previa = previa; this.calculando = false; this.ref.markForCheck();
        if (previa.bloqueios.some(b => b.codigo === 'DEVOLUCAO_PENDENTE' || b.codigo === 'RECUPERACAO_PENDENTE')) this.procurarPendente();
      },
      error: err => { this.calculando = false; this.previaDemorou = emAndamento(err); if (!this.previaDemorou && !semSessao(err)) this.alertService.error(mensagemErroVendaFutura(err, 'Não foi possível calcular a prévia.')); this.ref.markForCheck(); },
    });
  }
  confirmar(): void {
    if (!this.podeConfirmar || !this.previa?.selecao) return;
    const revisao = this.revisao;
    const pedido: PedidoDevolucaoV2 = { chave: this.chave, linhas: this.linhasPedidas, previaEsperada: {
      assinatura: this.previa.assinatura, valorDevolucao: this.previa.selecao.valorDevolucao,
      valorLiberado: this.previa.apropriacao.valorLiberado,
    } };
    const ap = this.previa.apropriacao;
    const desfazer = ap?.situacao === 'APROPRIADA' && ap.documento
      ? ` A apropriação nº ${ap.documento.docNum ?? ap.documento.docEntry} será cancelada com data de ${this.data(ap.dataLancamentoCancelamento)}.`
      : '';
    this.perguntar(`Emitir a devolução fiscal estimada em ${this.moeda(pedido.previaEsperada!.valorDevolucao)}?${desfazer}`)
      .then(res => {
        if (!this.confirmou(res) || revisao !== this.revisao || !this.podeConfirmar) return;
        this.pendenteEm = Date.now();
        try { localStorage.setItem(this.chaveArmazenamento(), JSON.stringify({ ...pedido, em: this.pendenteEm })); }
        catch { this.alertService.error('Não foi possível guardar a confirmação. Verifique o armazenamento do navegador.'); return; }
        this.pendente = pedido;
        this.enviarPendente(true);
      });
  }
  /** Only a server-confirmed pre-write refusal, or SAP having nothing to finish when the screen opened, allows discarding the retry key. */
  get podeDescartar(): boolean { return !!this.pendente && !this.executando && (this.erroPendente || this.nadaNoSap); }
  descartarConfirmacao(): void {
    if (!this.podeDescartar) return;
    this.perguntar('Descartar a confirmação pendente e começar de novo? Se a devolução tiver sido gravada, ' +
      'ela aparece nas devoluções desta nota.').then(res => {
        if (!this.confirmou(res) || this.executando) return;
        this.descartarPendente();
        this.ref.markForCheck();
      });
  }
  enviarPendente(novo = false): void {
    if (!this.pendente || this.executando) return;
    this.leituraItens?.unsubscribe();
    this.erroPendente = false; this.nadaNoSap = false;
    this.iniciarExecucao(novo ? 'Emitir' : 'Retomar');
    this.observarEnvio(contexto => this.service.devolverV2(this.contrato, this.nota, this.pendente, contexto)).subscribe({
      next: op => this.acompanhar(op),
      error: err => {
        this.terminarExecucao();
        if (err?.status === 409 && err?.error?.codigo === 'PREVIA_DIVERGENTE') this.descartarPendente();
        else this.erroPendente = err?.error?.codigo === 'NADA_GRAVADO';
        if (!semSessao(err)) this.alertService.error(mensagemErroVendaFutura(err, 'Não foi possível confirmar o resultado. Repita com a mesma confirmação.'));
        if (this.pendente && !this.erroPendente && !semSessao(err)) this.procurarPendente();
        this.ref.markForCheck();
      },
    });
  }
  /** Termina no SAP a devolução já gravada, sem emitir outra. */
  concluir(): void {
    if (!this.aConcluir || this.executando) return;
    this.iniciarExecucao('Concluir');
    this.observarEnvio(contexto => this.service.concluir(this.contrato, this.nota, contexto)).subscribe({
      next: op => this.acompanhar(op),
      error: err => {
        this.terminarExecucao();
        if (!semSessao(err)) this.alertService.error(mensagemErroVendaFutura(err, 'Não foi possível concluir a devolução. Tente novamente.'));
        // ja nao ha o que concluir, ou o contrato esta ocupado: o SAP diz qual
        if (err?.status === 409) this.conferir();
        this.ref.markForCheck();
      },
    });
  }

  private observarEnvio(enviar: (contexto: HttpContext) => Observable<OperacaoContrato>): Observable<OperacaoContrato> {
    const contexto = new HttpContext();
    // O POST pode gravar no SAP. Ao sair, ele termina em segundo plano sem acionar a tela ou o interceptor.
    return enviar(contexto).pipe(
      share({ resetOnRefCountZero: false }),
      takeUntil(this.fechou.pipe(tap(() => contexto.set(SILENT_ERRORS, true)))),
    );
  }

  private acompanhar(op: OperacaoContrato): void {
    const terminar = (final: OperacaoContrato) => {
      this.terminarExecucao();
      if (final.situacao === 'CONCLUIDO') {
        this.esquecerChave(); this.pendente = null;
        this.resultado = final; this.concluida.emit(final);
      } else if (final.codigo === 'PREVIA_DIVERGENTE') {
        // a operação conferiu a prévia dentro da trava e não gravou nada: recomeça com nova confirmação
        this.descartarPendente();
        this.alertService.error(final.mensagem ?? 'A prévia mudou desde a confirmação; confira de novo.');
      } else {
        this.erroPendente = final.codigo === 'NADA_GRAVADO';
        if (resultadoDesconhecido(final))
          this.alertService.atencao('Não foi possível confirmar se a devolução foi gravada. Use “Concluir devolução” ou “Retomar confirmação”, a que aparecer na tela: as duas conferem no SAP o que já foi feito antes de continuar.',
            'Resultado não confirmado');
        else if (final.codigo === 'RESULTADO_INCERTO' && final.mensagem) this.alertService.atencao(final.mensagem);
        else this.alertService.error(final.mensagem ?? 'A operação precisa ser retomada com a mesma confirmação.');
        if (this.aConcluir && this.erroPendente) this.conferir();
        else if (!this.aConcluir && !this.erroPendente) this.procurarPendente();
      }
      this.ref.markForCheck();
    };
    if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') return terminar(op);
    this.service.aguardar(this.contrato, op).pipe(takeUntil(this.fechou)).subscribe({ next: terminar, error: err => {
      this.terminarExecucao();
      if (!semSessao(err)) {
        this.alertService.error('A operação ainda não foi confirmada. Use “Concluir devolução” ou “Retomar confirmação”, a que aparecer na tela.');
        if (!this.aConcluir) this.procurarPendente();
      }
      this.ref.markForCheck();
    } });
  }
  private esquecerChave(): void {
    try { localStorage.removeItem(this.chaveArmazenamento()); } catch { /* sem armazenamento: nada a limpar */ }
  }
  private descartarPendente(): void {
    this.esquecerChave();
    this.recomecar();
  }
  private recomecar(): void {
    this.pendente = null; this.previa = null; this.erroPendente = false;
    this.chave = DevolucaoEntregaComponent.novaChave(); this.carregar();
  }
  fechar(): void { if (!this.executando) this.modal.closeModal(); }
  data(valor: string | null | undefined): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(valor ?? '');
    return m ? `${m[3]}/${m[2]}/${m[1]}` : (valor ?? '');
  }
  rotuloExtra(tipo: string): string {
    return tipo === 'SOBRA' ? 'Ganho de sobra' : tipo === 'SPREAD' ? 'Perda de spread' : 'Lançamento';
  }
  rotuloDocumento(tipo: string): string {
    return ({
      DEVOLUCAO: 'Devolução (nota de crédito)', VFDV: 'Estorno da reclassificação (lançamento)',
      APROPRIACAO_CANCELADA: 'Apropriação cancelada', APROPRIACAO: 'Nova apropriação do saldo',
    } as Record<string, string>)[tipo] ?? tipo;
  }
  moeda(valor: number): string { return (valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  private readonly dono = usuarioDoToken();
  private chaveArmazenamento(contrato = this.contrato, nota = this.nota): string { return chaveGuardada(this.dono, `devolucao-entrega:${contrato}:${nota}`); }
  static novaChave(): string {
    const c: any = (globalThis as any).crypto;
    if (c?.randomUUID) return c.randomUUID();
    return 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
}
