import { forkJoin, finalize, Subscription } from 'rxjs';
import { Component, EventEmitter, HostListener, Input, OnDestroy, OnInit, Output, ViewChild, ChangeDetectionStrategy, inject } from '@angular/core';
import { BoletoBanco, BoletoVf, DownPaymentService } from '../../../service/DownPaymentService';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { Column } from '../../../../shared/components/table/column.model';
import { FutureDeliverySalesService } from '../../../service/FutureDeliverySales.service';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { DocumentLines, FutureDeliverySales } from '../../../model/markting/future-delivery-sales';
import { EntregaPendenteBaixa } from '../../../model/venda/entrega-pendente-baixa';
import { GerarPdfComponent } from '../gerar-pdf/gerar-pdf.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { PixPagamentoStatus, PixService } from '../../../service/pix.service';
import { ActionReturn } from '../../../../shared/components/action/action.model';
import { DevolucaoEntregaComponent } from '../devolucao-entrega/devolucao-entrega.component';
import { Icons } from '../../../../shared/icons';
import { AuthService } from '../../../../shared/service/auth.service';
import { chaveGuardada, entradaVenceu, guardadasCom, usuarioDoToken, venceu } from '../../../../core/guardados-por-usuario';
import { RascunhosAbertosService, SituacaoRascunho } from '../../../../core/nova-versao/rascunhos-abertos.service';
import { ResumoContratoComponent } from '../resumo-contrato/resumo-contrato.component';
import { RetiradaComponent } from '../retirada/retirada.component';
import { TrocaComponent } from '../troca/troca.component';
import { VincularAdiantamentoComponent } from '../vincular-adiantamento/vincular-adiantamento.component';
import { AdiantamentoContratoService, OperacaoContrato } from '../../../service/adiantamento-contrato.service';
import { avisarFalhaNoEnvio, envioIncerto, mensagemErroVendaFutura, semSessao } from '../mensagem-erro';
import { aguardarPrevia, emAndamento, resultadoDesconhecido } from '../../../service/aguardar-operacao';
import { rotuloClasseAdiantamento } from '../classe-adiantamento';
import { AcaoContrato, podeEmitirAdiantamentos, podeVincularAdiantamentos, respondePeloContrato, podeNoContrato, QuemUsa } from '../papeis-contrato';
import { UsuarioAtualService } from '../../../../modulos/sap-shared/_services/usuario-atual.service';

type Avisos = Pick<AlertService, 'info' | 'atencao' | 'error'>;
interface EmissaoPendente { chave: string; valorConferido: number; tentativas: number; em?: number; incerto?: true; }



@Component({
    selector: 'app-venda-futura-single',
    templateUrl: './single.component.html',
    styleUrls: ['./single.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class VendaFuturaSingleComponent implements OnInit, OnDestroy {

  readonly icons = Icons;

  constructor(
    private downPaymentService: DownPaymentService,
    private alertService: AlertService,
    private vendaFuturaService: VendaFuturaService,
    private futureDeliverySalesService: FutureDeliverySalesService,
    private pixService: PixService,
    private authService: AuthService,
    private adiantamentoContratoService: AdiantamentoContratoService,
    private usuarioAtualService: UsuarioAtualService,
  ) {}

  // Só admin enxerga a aba - o backend também restringe (pendentes-baixa/baixar-com-spread),
  // isso aqui é só pra não oferecer na UI algo que vai dar 403 pro resto dos papéis.
  get podeVerPendentesBaixa(): boolean {
    return this.authService.hasRole('admin');
  }

  /** Vincular/substituir e devolver adiantamento: financeiro (vf_adiantamento) da filial do contrato, ou admin. */
  get podeGerirAdiantamentos(): boolean {
    return podeVincularAdiantamentos(this.selected, this.usuario, papel => this.authService.hasRole(papel));
  }

  /** So esconde o que o papel nao pode fazer; o 403 do backend continua tratado. */
  pode(acao: AcaoContrato): boolean {
    return podeNoContrato(acao, papel => this.authService.hasRole(papel));
  }

  private usuario: QuemUsa | null | undefined;

  /** Cancelar, retirar e trocar. */
  get respondePeloContrato(): boolean {
    return respondePeloContrato(this.selected, this.usuario, papel => this.authService.hasRole(papel));
  }

  get podeEmitirAdiantamentos(): boolean {
    return podeEmitirAdiantamentos(this.selected, this.usuario, papel => this.authService.hasRole(papel));
  }

  /** Uma vez montado, o formulario fica: os papeis somem com o token quando a sessao cai, e o rascunho iria junto. */
  montarRetirada = false;
  private definirRetirada(): void { this.montarRetirada ||= this.respondePeloContrato; }

  /** Filial e codigo de vendedor nao vem no token do SSO; admin e quem nao tem papel que dependa deles nao precisam. */
  private carregarUsuario(): void {
    if (this.usuario || this.authService.hasRole('admin')) return;
    if (!['vendedor', 'vendedor_admin', 'vf_adiantamento'].some(papel => this.authService.hasRole(papel))) return;
    const definir = (it: QuemUsa | null) => { this.usuario = it; this.definirRetirada(); };
    this.usuarioAtualService.get(true).subscribe({ next: definir, error: () => definir(null) });
  }

  /** Sem nenhuma acao dentro, o menu nem aparece. */
  get temMenuFinanceiro(): boolean {
    return this.podeEmitirAdiantamentos || this.podeGerirAdiantamentos || this.podeVerPendentesBaixa ||
      (this.podeGerarPix && this.pode('gerarPix'));
  }

  /** DocEntry do pedido e chave interna do SAP: so admin precisa dela na tela. */
  get podeVerDocEntryPedido(): boolean {
    return this.authService.hasRole('admin');
  }

  /**
   * So leitura: cancelado, e concluido sem saldo a entregar. Concluido com saldo aceita tudo, porque o back o
   * reabre ao gravar. Enquanto o saldo nao foi conferido, o concluido fica bloqueado.
   */
  get contratoEncerrado(): boolean {
    return this.selected?.U_status === 'cancelado' || (this.selected?.U_status === 'concluido' && this.saldoDevolvido === 0);
  }

  get motivoBloqueioEncerrado(): string {
    if (this.selected?.U_status === 'cancelado') return 'Contrato cancelado: não há o que cancelar nem cobrar.';
    if (!this.contratoEncerrado) return '';
    if (this.loadingSaldo) return 'Conferindo o saldo do contrato...';
    if (this.erroSaldo) return 'Não foi possível conferir o saldo do contrato. Tente novamente na aba Produtos.';
    return 'Contrato concluído: entregas e financeiro já fechados.';
  }

  /**
   * Saldo que voltou por devolucao num contrato que ainda consta entregue/concluido. O status e
   * gravado no contrato e revisto pelo back (devolucao pelo portal e ConcluiContratosSchedule);
   * enquanto ele nao volta para aberto, o cabecalho explica a diferenca em vez de esconder.
   */
  get saldoDevolvido(): number {
    if (this.selected?.U_status !== 'concluido' && this.selected?.U_status !== 'entregue') return 0;
    // mesmo minimo do SaldoContratoVendaFuturaService.temSaldo
    return (this.selected.saldo ?? []).filter(it => it.aEntregar >= 0.0001).reduce((acc, it) => acc + it.aEntregar, 0);
  }

  get saldoDevolvidoLabel(): string {
    return this.saldoDevolvido.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  }

  /** Só quem tem a role pix_admin pode dispensar o juros de mora. */
  autorizadoPixSemJuros = false;

  @Input()
  selected: VendaFutura = null;

  boletos: BoletoVf[] = [];
  entregas = Array<DocumentLines>();
  entregasDocs = Array<FutureDeliverySales>();
  pedidos = Array<DocumentLines>();
  pendentesBaixa = Array<EntregaPendenteBaixa>();

  vincularDevolucaoDocNum: number = null;
  vincularNotaSaidaDocEntry: number = null;
  vinculandoDevolucao = false;

  // Grupo de ações aberto no momento ('financeiro' | 'produtos' | 'reversoes' | null)
  menuAberto: string | null = null;

  toggleMenu(nome: string): void {
    this.menuAberto = this.menuAberto === nome ? null : nome;
  }

  /** O item some com o menu: o foco vai antes para o botao do grupo, e e a ele que o dialogo o devolve ao fechar. */
  fecharMenuDoItem(evento: Event): void {
    (evento.currentTarget as HTMLElement).closest('.acoes-dropdown')?.querySelector<HTMLElement>('.dropdown-toggle')?.focus();
    this.menuAberto = null;
  }

  @HostListener('document:keydown.escape') fecharMenu(): void { this.menuAberto = null; }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!(event.target as HTMLElement).closest('.acoes-dropdown')) {
      this.menuAberto = null;
    }
  }

  erroBoletos = false; erroEntregas = false; erroSaldo = false; erroPedidos = false; erroPendentes = false;
  loadingBoletos = true;
  loadingEntregas = true;
  loadingSaldo = true;
  loadingPedidos = true;
  loadingPendentes = true;
  gerarPixLoading = false;

  pixConsultandoMap: { [key: string]: boolean } = {};
  copiadoSet: { [key: string]: boolean } = {};

  @Output()
  close = new EventEmitter();

  @ViewChild('retirada', { static: true }) retiradaModal: ModalComponent;
  @ViewChild('troca', { static: true }) trocaModal: ModalComponent;
  @ViewChild('vincularDevolucao', { static: true }) vincularDevolucaoModal: ModalComponent;
  @ViewChild(GerarPdfComponent) gerarPdfComponent: GerarPdfComponent;
  @ViewChild('devolucaoEntrega', { static: true }) devolucaoEntrega: DevolucaoEntregaComponent;
  @ViewChild(ResumoContratoComponent) resumo: ResumoContratoComponent;
  @ViewChild('retiradaConteudo') retiradaConteudo: RetiradaComponent;
  @ViewChild('trocaConteudo') trocaConteudo: TrocaComponent;
  @ViewChild('previewModal', { static: true }) previewModal: ModalComponent;
  @ViewChild('modalPagamentoPix', { static: true }) modalPagamentoPix: ModalComponent;
  @ViewChild('vincularAdiantamento', { static: true }) vincularAdiantamentoModal: ModalComponent;
  @ViewChild(VincularAdiantamentoComponent) vincularAdiantamentoComponent: VincularAdiantamentoComponent;

  pagamentoPixData: PixPagamentoStatus | null = null;
  pagamentoPixLoading = false;

  /**
   * Depois de devolucao, troca, retirada, vinculo ou baixa: o back pode ter mudado o status (ex.: reabrir um
   * contrato concluido) e as linhas do contrato. Rele o contrato e as linhas antes de recarregar as abas; sem
   * isso a tela seguia com o status antigo e os botoes desabilitados errado.
   */
  recarregar(): void {
    const id = this.selected?.DocEntry;
    if (id == null || !this.vendaFuturaService?.get) { this.ngOnInit(); return; }
    // a leitura pode levar varios segundos: ate la as abas mostram que estao carregando, e nao o que valia antes
    this.cancelarLeiturasContrato();
    this.resumo?.aguardar();
    this.erroContrato = false;
    this.loadingSaldo = this.loadingBoletos = this.loadingBoletosBanco = this.loadingEntregas = this.loadingPedidos = this.loadingPendentes = true;
    this.leituraContrato = forkJoin({ contrato: this.vendaFuturaService.get(String(id)), itens: this.vendaFuturaService.getAllItens(id) }).subscribe({
      next: ({ contrato, itens }) => {
        Object.assign(this.selected, contrato, { AR_CF_LINHACollection: itens });
        this.ngOnInit();
      },
      error: () => { this.erroContrato = true; this.ngOnInit(); },
    });
  }

  /** O contrato nao pode ser relido depois de uma operacao: status e itens na tela podem ser os de antes. */
  erroContrato = false;
  private leituraContrato: Subscription;
  private leituraBoletos: Subscription;
  private leituraEntregas: Subscription;
  private leituraPedidos: Subscription;
  private leituraPendentes: Subscription;

  /** Uma leitura que ainda repete nao pode responder por cima da nova, nem continuar depois de sair. */
  private cancelarLeiturasContrato(): void {
    [this.leituraContrato, this.leituraSaldo, this.leituraBoletos, this.leituraBoletosBanco, this.leituraEntregas, this.leituraPedidos, this.leituraPendentes]
      .forEach(it => it?.unsubscribe());
  }

  ngOnInit(): void {
    this.loadingBoletos = true;
    this.loadingEntregas = true;
    this.loadingPedidos = true;
    this.autorizadoPixSemJuros = this.authService.podePixSemJuros;

    this.lerVencidos();
    this.carregarUsuario();
    this.definirRetirada();
    this.carregarBoletos();
    this.carregarBoletosBanco();

    this.carregarSaldo();
    this.carregarEntregas();
    this.carregarPedidos();

    if (this.podeVerPendentesBaixa)
      this.carregarPendentesBaixa();
    else
      this.loadingPendentes = false;
  }

  /** Envios sem confirmacao que venceram neste navegador; cada aviso fica na tela ate o usuario dizer que viu. */
  vencidos: { nome: string; texto: string }[] = [];
  private entradasVencidas(nome: string) { return guardadasCom(this.dono, nome).filter(it => venceu(it.valor.em)); }

  private lerVencidos(): void {
    const id = this.selected.DocEntry;
    this.vencidos = [
      { nome: `retirada:${id}:`, envio: 'A retirada enviada', fazer: 'Verifique as cotações deste contrato antes de criar de novo.' },
      { nome: this.nomeEmissao(id), envio: 'A geração de adiantamentos enviada', fazer: 'Verifique os adiantamentos deste contrato antes de gerar de novo.' },
    ].flatMap(({ nome, envio, fazer }) => this.entradasVencidas(nome).slice(0, 1).map(it => {
      const quando = new Date(it.valor.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
      return { nome, texto: `${envio} em ${quando} ficou sem confirmação e já não pode ser repetida. ${fazer}` };
    }));
  }

  cienteDoVencido(nome: string): void {
    try { this.entradasVencidas(nome).forEach(it => localStorage.removeItem(it.entrada)); } catch { /* sem armazenamento: nada a apagar */ }
    this.lerVencidos();
  }

  private leituraSaldo: Subscription;

  /** O saldo vem pronto do servidor, com a mesma conta que valida a retirada. Sem resposta, e erro, nunca saldo zero. */
  carregarSaldo(): void {
    this.leituraSaldo?.unsubscribe();
    const contrato = this.selected;
    this.loadingSaldo = true; this.erroSaldo = false;
    contrato.definirSaldo(null);
    this.leituraSaldo = this.vendaFuturaService.getSaldo(contrato.DocEntry).pipe(finalize(() => {
      this.loadingSaldo = false;
      this.atualizarBloqueioDasLinhas();
    })).subscribe({
      next: saldo => { if (saldo?.length) contrato.definirSaldo(saldo); else this.erroSaldo = true; },
      error: () => this.erroSaldo = true,
    });
  }

  carregarEntregas(): void {
    this.leituraEntregas?.unsubscribe();
    this.loadingEntregas = true; this.erroEntregas = false;
    this.leituraEntregas = this.vendaFuturaService.getEntregas(this.selected.DocEntry).pipe(finalize(() => {
      this.loadingEntregas = false;
      this.atualizarBloqueioDasLinhas();
    })).subscribe({ next: response => {
      this.entregasDocs = response;
      this.entregas = response.flatMap(entrega =>
        entrega.DocumentLines.map(line => Object.assign(new DocumentLines(), line, entrega))
      );
      DocumentLines.anotarDevolucoes(this.entregas);
      this.entregas.filter(it => it.notaDevolvida)
        .forEach(it => it.devolucaoPendente = this.devolucaoEntrega.temPendente(this.selected.DocEntry, it.DocEntry));
    }, error: () => { this.erroEntregas = true; this.entregas = []; this.entregasDocs = []; } });

  }

  /** O bloqueio depende do saldo; ele e as abas carregam em qualquer ordem. */
  private atualizarBloqueioDasLinhas(): void {
    [...(this.entregas ?? []), ...(this.pendentesBaixa ?? [])].forEach(it => it.acoesBloqueadas = this.contratoEncerrado);
  }

  carregarPedidos(): void {
    this.leituraPedidos?.unsubscribe();
    this.loadingPedidos = true; this.erroPedidos = false;
    this.leituraPedidos = this.futureDeliverySalesService.getPedidosByContrato(this.selected.DocEntry).pipe(finalize(() => this.loadingPedidos = false)).subscribe({ next: response => {
      this.pedidos = response.flatMap(entrega =>
        entrega.DocumentLines.map(line => {
          return Object.assign(new DocumentLines(), line, entrega)
        }));

    }, error: () => { this.erroPedidos = true; this.pedidos = []; } })
  }

  carregarPendentesBaixa(): void {
    this.leituraPendentes?.unsubscribe();
    this.loadingPendentes = true; this.erroPendentes = false;
    this.leituraPendentes = this.vendaFuturaService.listarPendentesBaixa(this.selected.DocEntry).pipe(finalize(() => this.loadingPendentes = false)).subscribe({
      next: (it) => { this.pendentesBaixa = it; this.atualizarBloqueioDasLinhas(); },
      error: () => { this.erroPendentes = true; this.pendentesBaixa = []; }
    });
  }

  /** Toda releitura dos adiantamentos rele o resumo junto. Na abertura ele ainda nao existe, e le sozinho. */
  carregarBoletos(): void {
    this.resumo?.carregar();
    this.leituraBoletos?.unsubscribe();
    this.loadingBoletos = true; this.erroBoletos = false;
    this.leituraBoletos = this.downPaymentService.getByContrato(this.selected.DocEntry).pipe(finalize(() => this.loadingBoletos = false)).subscribe({
      next: (it) => { this.boletos = it; },
      error: () => { this.erroBoletos = true; this.boletos = []; }
    });
  }

  boletosBanco: BoletoBanco[] | null = null;
  loadingBoletosBanco = false;
  erroBoletosBanco = '';
  private leituraBoletosBanco: Subscription;

  carregarBoletosBanco(): void {
    this.leituraBoletosBanco?.unsubscribe();
    const id = this.selected?.DocEntry;
    if (id == null || this.saiu) return;
    this.loadingBoletosBanco = true;
    this.erroBoletosBanco = '';
    this.leituraBoletosBanco = this.downPaymentService.getBoletosBanco(id).pipe(
      finalize(() => this.loadingBoletosBanco = false),
    ).subscribe({
      next: boletos => {
        // ativos, depois os encerrados e por ultimo os cancelados; dentro de cada grupo fica a ordem do servidor
        const ordem = (it: BoletoBanco) => Number(this.boletoEncerrado(it)) + Number(this.boletoCancelado(it));
        this.boletosBanco = [...boletos].sort((a, b) => ordem(a) - ordem(b));
      },
      error: err => {
        if (semSessao(err)) { this.boletosBanco = null; return; }
        this.erroBoletosBanco = mensagemErroVendaFutura(err, 'Não foi possível consultar os boletos no banco.');
      },
    });
  }

  get alertasBoletosBanco(): BoletoBanco[] {
    return this.boletosBanco?.filter(boleto => this.boletoEmRisco(boleto)) ?? [];
  }

  /** O `alerta` do servidor so descarta o cancelado; o pago ou baixado tambem nao pode mais ser cobrado. */
  boletoEmRisco(boleto: BoletoBanco): boolean {
    return boleto.alerta && !this.boletoEncerrado(boleto);
  }

  /** Descricoes finais do banco: Baixado, Cancelado, Rejeitado, Baixa..., Liquidado... Status vazio ou novo segue como ativo. */
  boletoEncerrado(boleto: BoletoBanco): boolean {
    return /^(baixado|baixa|cancelado|rejeitado|liquidado)\b/i.test(boleto.status?.trim() ?? '');
  }

  /** A cobranca ja pediu o cancelamento e o banco ainda nao confirmou: segue em risco, mas nao vai mais para o cliente. */
  cancelamentoPedido(boleto: BoletoBanco): boolean {
    return /^aguardando cancelamento\b/i.test(boleto.status?.trim() ?? '');
  }

  /** O que o aviso pede a cobranca: so vale para os boletos sem pedido de cancelamento. */
  pedidoDeCancelamento(alertas: BoletoBanco[]): string {
    const faltam = alertas.filter(it => !this.cancelamentoPedido(it)).length;
    if (!faltam) return '';
    return faltam === alertas.length ? 'Peça à cobrança para cancelar esses boletos.' : 'Peça à cobrança para cancelar os que ainda não têm pedido de cancelamento.';
  }

  boletoCancelado(boleto: BoletoBanco): boolean {
    return boleto.status?.trim().toLowerCase() === 'cancelado';
  }

  /**
   * O adiantamento por onde sai o PDF deste boleto, ou nada se ele nao pode ser entregue ao cliente. E a unica regra: as duas
   * abas passam por aqui. Sem as duas leituras prontas nao ha resposta.
   */
  adiantamentoDoPdf(boleto: BoletoBanco): BoletoVf | undefined {
    if (this.loadingBoletos || this.erroBoletos || this.loadingBoletosBanco || this.erroBoletosBanco ||
        boleto.adiantamentoDesfeito || boleto.alerta ||
        boleto.parcela == null || !boleto.status?.trim() || this.boletoEncerrado(boleto) || this.cancelamentoPedido(boleto)) return;

    // O servidor entrega o boleto mais recente da parcela. So ofereca no boleto que a rota vai trazer.
    if (this.boletosBanco?.some(outro => outro.id > boleto.id && outro.adiantamento === boleto.adiantamento &&
      outro.parcela === boleto.parcela && !this.boletoCancelado(outro))) return;

    // pago com o titulo ainda aberto (falta de ate R$ 0,01): o cliente poderia pagar de novo
    return this.boletos.find(it => it.DocEntry === boleto.adiantamento && it.InstallmentId === boleto.parcela &&
      it.DocStatus === 'O' && it.StatusPagamento !== 'PAGO' && !it.Devolucao);
  }

  /** O boleto do banco que a parcela pode entregar em PDF. */
  boletoComPdf(adiantamento: BoletoVf): BoletoBanco | undefined {
    return this.boletosBanco?.find(boleto => this.adiantamentoDoPdf(boleto) === adiantamento);
  }

  descricaoBoletoPdf(adiantamento: BoletoVf, boleto: BoletoBanco): string {
    return 'Fazer download do PDF do boleto ' + (boleto.nossoNumero?.trim() ? `nº ${boleto.nossoNumero.trim()}`
      : `do adiantamento nº ${adiantamento.DocNum}, parcela ${adiantamento.InstallmentId}`);
  }

  // ── PIX ──────────────────────────────────────────────────────────────────

  /**
   * Mesma noção de elegibilidade do backend: o RequestPixDueDateSemContaBuilder regera o PIX de
   * parcelas cujo QR já expirou (filtra por !isPixValido()). Olhar só o U_pix_reference esconderia
   * o botão justamente nos boletos vencidos com PIX expirado — que são os que precisam de juros.
   */
  get podeGerarPix(): boolean { return this.parcelasSemPix.length > 0; }

  private get parcelasSemPix(): BoletoVf[] {
    // pago com o titulo ainda aberto (falta de ate R$ 0,01): o servidor nao gera
    return this.boletos.filter(b => b.DocStatus === 'O' && b.StatusPagamento !== 'PAGO' && (!b.U_pix_reference || this.pixExpirado(b)));
  }

  pixExpirado(boleto: BoletoVf): boolean {
    if (!boleto.U_pix_consultar_ate) return false;
    const validade = new Date(boleto.U_pix_consultar_ate).getTime();
    if (isNaN(validade)) return false;
    return validade <= Date.now();
  }

  pixKey(boleto: BoletoVf): string {
    return `${boleto.DocEntry}-${boleto.InstallmentId}`;
  }

  possuiPix(boleto: BoletoVf): boolean {
    // Quitado por credito de devolucao: nao ha o que pagar, esconde PIX antigo (QR, copia e cola, link).
    return boleto.StatusPagamento !== 'CREDITO_DEVOLUCAO' && Boolean(boleto.U_pix_reference);
  }

  /** `pixKey` da parcela cujo PDF esta vindo. */
  pdfEmDownload: string | null = null;
  private downloadBoleto: Subscription;

  /** So le o boleto ja emitido: nunca emite, cancela nem liquida. */
  downloadBoletoPdf(boleto: BoletoVf): void {
    this.pdfEmDownload = this.pixKey(boleto);
    this.downloadBoleto = this.vendaFuturaService.boletoPdf(this.selected.DocEntry, boleto.DocEntry, boleto.InstallmentId)
      .pipe(finalize(() => this.pdfEmDownload = null))
      .subscribe({
        next: pdf => {
          const url = URL.createObjectURL(pdf);
          const link = document.createElement('a');
          link.href = url;
          link.download = `boleto-${boleto.DocNum}-parcela-${boleto.InstallmentId}.pdf`;
          link.click();
          // revogar antes de o clique processar cancela o download
          setTimeout(() => URL.revokeObjectURL(url));
        },
        error: err => {
          if (!semSessao(err)) this.alertService.atencao(mensagemErroVendaFutura(err, 'Não foi possível fazer o download do boleto em PDF. Tente de novo.'));
        },
      });
  }

  /** O menu so abre a conferencia: quem gera e o "Gerar PIX" dela. */
  confirmarGerarPix(comJuros: boolean): void {
    const parcelas = this.parcelasSemPix;
    if (this.contratoEncerrado || this.gerarPixLoading || this.perguntaAberta || !parcelas.length) return;
    const id = this.selected.DocEntry;
    // PIX antigo, gravado sem a validade: so o servidor sabe se venceu, e nesse caso ele gera outro
    const semValidade = this.boletos.filter(b => b.DocStatus === 'O' && b.StatusPagamento !== 'PAGO' && b.U_pix_reference && !b.U_pix_consultar_ate)
      .map(b => `Nº ${b.DocNum}${b.InstallmentId == null ? '' : `, parcela ${b.InstallmentId}`}`).join('; ');
    this.perguntar(`Gerar PIX do contrato ${id}?\nModo: ${comJuros ? 'Com juros' : 'Sem juros'}\n\nParcelas sem PIX válido:\n` +
      parcelas.map(b => `• Adiantamento Nº ${b.DocNum}${b.InstallmentId == null ? '' : `, parcela ${b.InstallmentId}`} · venc. ${this.dataCurta(b.DocDueDate)} · ${this.valorNominal(b)}`).join('\n') +
      '\n\nO SAP confere o saldo e calcula a cobrança ao gerar. ' +
      (comJuros ? 'O valor com juros é calculado ao gerar.' : 'Os juros por atraso não serão cobrados.') +
      (semValidade && `\n\nTambém recebe um novo PIX, se o atual já venceu: ${semValidade}.`),
      'Gerar PIX', false, 'Voltar', true)
      .then(res => { if (this.confirmou(res, id)) this.gerarPixContrato(comJuros); });
  }

  /** So o nominal: o recebido que a tela tem e do adiantamento inteiro, e quem le o saldo de cada parcela e o servidor. */
  private valorNominal(b: BoletoVf): string {
    // sem parcela, o ValorTitulo que o servidor manda e o total do adiantamento
    if (b.InstallmentId == null) return 'Sem parcela identificada no SAP';
    const valor = Number(b.ValorTitulo);
    return valor > 0 ? `Valor da parcela: ${valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : 'Valor da parcela indisponível';
  }

  gerarPixContrato(comJuros: boolean = true): void {
    if (this.contratoEncerrado || this.gerarPixLoading) return;
    this.gerarPixLoading = true;
    this.downPaymentService.gerarPixContrato(this.selected.DocEntry, comJuros).subscribe({
      next: (boletos) => { this.leituraBoletos?.unsubscribe(); this.boletos = boletos; },
      error: err => {
        this.gerarPixLoading = false;
        if (semSessao(err)) return;
        if (!envioIncerto(err)) {
          this.alertService.error(mensagemErroVendaFutura(err, 'Não foi possível gerar o PIX. Tente novamente.'));
          return;
        }
        this.alertService.atencao('Não foi possível confirmar a geração do PIX. Os adiantamentos foram recarregados: confira antes de repetir.', 'Resultado não confirmado');
        this.carregarBoletos();
      },
      complete: () => { this.gerarPixLoading = false; }
    });
  }

  private consultaPix: Subscription;

  consultarPix(boleto: BoletoVf): void {
    const key = this.pixKey(boleto);
    // o dialogo e um so: a resposta de outra parcela nao pode aparecer nele, nem fecha-lo
    this.consultaPix?.unsubscribe();
    this.pixConsultandoMap = { [key]: true };
    this.pagamentoPixLoading = true;
    this.pagamentoPixData = null;
    this.modalPagamentoPix.openModal();

    const consulta$ = boleto.DocStatus === 'O'
      ? this.pixService.checarPixAdiantamento(boleto.DocEntry, boleto.InstallmentId)
      : this.pixService.consultarTransacao(boleto.U_pix_reference);

    this.consultaPix = consulta$.subscribe({
      next: (response) => {
        this.pagamentoPixData = response;
      },
      error: err => {
        this.pixConsultandoMap[key] = false;
        this.pagamentoPixLoading = false;
        this.modalPagamentoPix.closeModal();
        if (!semSessao(err)) this.alertService.atencao(mensagemErroVendaFutura(err, 'Não foi possível consultar o pagamento. Tente novamente.'));
      },
      complete: () => {
        this.pixConsultandoMap[key] = false;
        this.pagamentoPixLoading = false;
        this.recarregarBoletosBackground();
      }
    });
  }

  /** Relendo com a lista anterior na tela. */
  atualizandoBoletos = false;

  private recarregarBoletosBackground(): void {
    if (this.loadingBoletos) { this.carregarBoletos(); return; }
    this.resumo?.carregar();
    this.leituraBoletos?.unsubscribe();
    this.atualizandoBoletos = true;
    this.leituraBoletos = this.downPaymentService.getByContrato(this.selected.DocEntry).pipe(
      finalize(() => this.atualizandoBoletos = false),
    ).subscribe({
      next: (it) => { this.boletos = it; this.erroBoletos = false; },
      // a lista na tela e de antes da consulta do pagamento
      error: () => { this.erroBoletos = true; },
    });
  }

  isConsultando(boleto: BoletoVf): boolean {
    return this.pixConsultandoMap[this.pixKey(boleto)] ?? false;
  }

  copiarPix(boleto: BoletoVf): void {
    const texto = boleto.U_pix_textContent;
    if (!texto) return;
    navigator.clipboard.writeText(texto);
    const key = this.pixKey(boleto);
    this.copiadoSet[key] = true;
    setTimeout(() => { this.copiadoSet[key] = false; }, 3000);
  }

  foiCopiado(boleto: BoletoVf): boolean {
    return this.copiadoSet[this.pixKey(boleto)] ?? false;
  }

  abrirLinkPix(boleto: BoletoVf): void {
    const qrCode = boleto.U_pix_textContent || boleto.U_QrCodePix;
    if (!qrCode) return;
    const payload = {
      qrCode,
      valor: boleto.ValorCobradoPix ?? undefined,
      vencimento: boleto.U_pix_due_date || boleto.DocDueDate,
    };
    const encoded = btoa(JSON.stringify(payload));
    window.open(`${window.location.origin}/pix-link?d=${encoded}`, '_blank');
  }

  // ── Boletos ──────────────────────────────────────────────────────────────

  statusBoletoLabel(boleto: BoletoVf): string {
    switch (boleto.StatusPagamento) {
      case 'DEVOLVIDO': return 'Devolvido';
      case 'CREDITO_DEVOLUCAO': return 'Crédito de devolução';
      case 'PAGO': return 'Pago';
      case 'PARCIAL': return 'Parcialmente pago';
      case 'ABERTO': return 'Aberto';
    }
    // API antiga / sem dado: StatusPagamento null ou ausente
    if (boleto.Devolucao) return 'Cancelado (devolvido)';
    if (boleto.DocStatus === 'O') return 'Aberto';
    return boleto.Recebimento ? 'Pago' : 'Fechado';
  }

  statusBoletoClass(boleto: BoletoVf): string {
    switch (boleto.StatusPagamento) {
      case 'DEVOLVIDO': return 'badge-danger';
      case 'CREDITO_DEVOLUCAO': return 'badge-primary';
      case 'PAGO': return 'badge-success';
      case 'PARCIAL': return 'badge-info';
      case 'ABERTO': return 'badge-warning';
    }
    if (boleto.Devolucao) return 'badge-danger';
    if (boleto.DocStatus === 'O') return 'badge-warning';
    return boleto.Recebimento ? 'badge-success' : 'badge-secondary';
  }

  /** O valor e do adiantamento inteiro: com varias parcelas, aparece so no primeiro card dele. */
  mostraUso(boleto: BoletoVf, i: number): boolean {
    if (boleto.ValorUsado == null || boleto.ValorDisponivel == null) return false;
    if (Number(boleto.ValorUsado) === 0 && Number(boleto.ValorDisponivel) === 0) return false;
    return i === 0 || this.boletos[i - 1]?.DocEntry !== boleto.DocEntry;
  }

  // ── Emitir boletos ───────────────────────────────────────────────────────

  loadingCriaBoletos = false;
  /** Em que ponto esta a emissao enquanto loadingCriaBoletos: so em GERANDO algo foi enviado. */
  faseEmissao: 'PREVIA' | 'CONFIRMANDO' | 'GERANDO' = 'PREVIA';
  /** O servidor nao terminou a previa a tempo: a tela oferece consultar de novo. */
  emissaoDemorou = false;
  private consultaEmissao: Subscription;
  get temEmissaoPendente(): boolean {
    if (this.selected?.DocEntry == null) return false;
    const entrada = this.chaveEmissao(this.selected.DocEntry);
    try { return localStorage.getItem(entrada) !== null && !entradaVenceu(entrada); }
    catch { return true; }
  }
  private readonly dono = usuarioDoToken();
  private nomeEmissao(id: number): string { return `emissao-adiantamentos:${id}:`; }
  private chaveEmissao(id: number): string { return chaveGuardada(this.dono, this.nomeEmissao(id)); }

  confirmEmitirBoletos(): void {
    if (this.loadingCriaBoletos) return;
    const id = this.selected?.DocEntry;
    if (id == null) return;
    this.emissaoDemorou = false;
    let salvo: string | null;
    try { salvo = localStorage.getItem(this.chaveEmissao(id)); }
    catch {
      this.alertService.error('Não foi possível consultar a confirmação salva. Verifique o armazenamento do navegador.');
      return;
    }
    this.lerVencidos();
    const vencida = this.vencidos.find(it => it.nome === this.nomeEmissao(id));
    if (vencida) {
      // nada e enviado: a proxima vez comeca de uma previa nova
      Promise.resolve(this.alertService.atencao(vencida.texto, 'Resultado não confirmado')).then(() => {
        if (!this.saiu && this.selected?.DocEntry === id) this.cienteDoVencido(vencida.nome);
      });
      return;
    }
    if (salvo !== null) {
      const pendente = this.lerEmissao(salvo);
      if (pendente) this.enviarEmissao(id, pendente);
      else this.oferecerDescarte(id, 'A confirmação salva neste navegador não pôde ser lida.');
      return;
    }
    if (this.contratoEncerrado) return;
    this.loadingCriaBoletos = true;
    this.faseEmissao = 'PREVIA';
    this.consultaEmissao = aguardarPrevia(this.vendaFuturaService.previaAdiantamentos(id)).subscribe({
      next: previa => {
        if (this.selected?.DocEntry !== id) { this.loadingCriaBoletos = false; return; }
        const moeda = (valor: number) => Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const detalhes = previa.adiantamentos.length
          ? 'Adiantamentos do contrato:\n' + previa.adiantamentos.map(a =>
            `• Nº ${a.docNum} · ${rotuloClasseAdiantamento(a.classe)} · ${moeda(a.valor)}` +
            (Number(a.valorConsiderado) !== Number(a.valor) ? ` (considerado ${moeda(a.valorConsiderado)})` : '')).join('\n')
          : 'Nenhum adiantamento vinculado.';
        const avisos = previa.avisos?.length ? `\nAtenção:\n${previa.avisos.join('\n')}` : '';
        // Antes do bloqueio: com o saldo absorvido nao ha o que emitir, e o back tambem o devolve como bloqueio.
        if (Number(previa.saldo) <= 0.10) {
          this.loadingCriaBoletos = false;
          const motivo = Number(previa.saldo) > 0
            ? `O saldo restante de ${moeda(previa.saldo)} será absorvido (até R$ 0,10); nenhum novo adiantamento será gerado.`
            : 'Não há saldo a gerar.';
          this.alertService.info(`${motivo}\n${detalhes}${avisos}`);
          return;
        }
        if (previa.bloqueio) {
          this.loadingCriaBoletos = false;
          this.alertService.atencao(`${previa.bloqueio}${avisos}`, 'Não é possível gerar adiantamentos');
          return;
        }
        const parcelas = (previa.parcelas ?? []).map(p => `• Parcela ${p.parcela} · venc. ${this.dataCurta(p.vencimento)} · ${moeda(p.valor)}`).join('\n');
        const retomada = previa.retomada ? '\nUma emissão anterior foi interrompida. Confirmar gera só o que falta; os adiantamentos já gerados são mantidos.' : '';
        const plano = retomada + (parcelas && `\nParcelas a gerar:\n${parcelas}`);
        this.faseEmissao = 'CONFIRMANDO';
        this.perguntar(`Total: ${moeda(previa.total)}\n${detalhes}\nSaldo a gerar: ${moeda(previa.saldo)}${plano}${avisos}\nConfirmar geração?`,
          'Gerar adiantamentos')
      .then(it => {
        if (this.confirmou(it, id)) {
          const cryptoApi: any = globalThis.crypto;
          const chave = cryptoApi?.randomUUID ? cryptoApi.randomUUID() :
            'emissao-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
          const pedido: EmissaoPendente = { chave, valorConferido: Number(previa.saldo), tentativas: 0, em: Date.now(), incerto: true };
          try { localStorage.setItem(this.chaveEmissao(id), JSON.stringify(pedido)); }
          catch {
            this.loadingCriaBoletos = false;
            this.alertService.error('Não foi possível guardar a confirmação. Verifique o armazenamento do navegador.');
            return;
          }
          this.enviarEmissao(id, pedido);
        } else this.loadingCriaBoletos = false;
      });
      },
      error: err => {
        this.loadingCriaBoletos = false;
        if (this.selected?.DocEntry !== id) return;
        if (emAndamento(err)) { this.emissaoDemorou = true; return; }
        if (!semSessao(err)) this.alertService.error(mensagemErroVendaFutura(err, 'Não foi possível consultar os adiantamentos. Tente novamente.'));
      }
    });
  }

  /** O back serializa LocalDate como ISO ou [ano, mes, dia]. */
  dataCurta(valor: string | number[]): string {
    return Array.isArray(valor)
      ? `${String(valor[2]).padStart(2, '0')}/${String(valor[1]).padStart(2, '0')}/${valor[0]}`
      : typeof valor === 'string' ? valor.slice(0, 10).split('-').reverse().join('/') : 'Data indisponível';
  }

  private lerEmissao(salvo: string): EmissaoPendente | null {
    try {
      const pedido: EmissaoPendente | null = JSON.parse(salvo);
      return pedido && typeof pedido.chave === 'string' && pedido.chave &&
        Number.isFinite(pedido.valorConferido) && Number.isInteger(pedido.tentativas) ? pedido : null;
    } catch { return null; }
  }

  private limparEmissao(id: number): boolean {
    try { localStorage.removeItem(this.chaveEmissao(id)); return true; }
    catch {
      this.avisosDe(id).error('Não foi possível limpar a confirmação salva. Verifique o armazenamento do navegador.');
      return false;
    }
  }

  /** Saida manual quando repetir a mesma confirmacao nao resolve: so descarta depois que o usuario diz que conferiu. */
  private oferecerDescarte(id: number, motivo: string): void {
    this.loadingCriaBoletos = false;
    // fora do contrato a resposta nao valeria: so avisa, e a confirmacao continua salva
    if (this.saiuDe(id)) {
      this.avisosDe(id).atencao(`${motivo}\nAbra o contrato e use “Retomar emissão” no menu Financeiro.`, 'Resultado não confirmado');
      return;
    }
    this.perguntar(
      `${motivo}\nConfira na aba Adiantamentos e com o financeiro o que já foi gerado para este contrato. ` +
      'Depois de conferir, descarte a confirmação salva para abrir uma nova prévia.', 'Já conferi, descartar', true
    ).then(res => {
      if (!this.confirmou(res, id) || this.loadingCriaBoletos || !this.limparEmissao(id)) return;
      if (this.selected?.DocEntry === id) this.recarregar();
      this.reabrirPrevia(id);
    });
  }

  private reabrirPrevia(id: number): void {
    if (!this.saiu && this.selected?.DocEntry === id) this.confirmEmitirBoletos();
  }

  /** O servidor garantiu que nada foi gravado: a confirmacao antiga nao serve mais, so uma previa nova. */
  private emissaoRecusada(id: number, mensagem: string, abrirPrevia = true): void {
    this.loadingCriaBoletos = false;
    if (!this.limparEmissao(id)) return;
    if (!this.saiu && this.selected?.DocEntry === id) this.recarregar();
    Promise.resolve(this.avisosDe(id).atencao(mensagem, 'Adiantamentos não gerados')).then(() => { if (abrirPrevia) this.reabrirPrevia(id); });
  }

  /** Parte das parcelas foi gravada: o saldo mudou, entao o que falta sai de uma previa nova. */
  private emissaoParcial(id: number, op: OperacaoContrato): void {
    this.loadingCriaBoletos = false;
    if (!this.limparEmissao(id)) return;
    const gerados = (op.documentos ?? []).map(d => `• Nº ${d.docNum ?? '-'} (DocEntry ${d.docEntry})`).join('\n');
    this.avisosDe(id).atencao([
      this.mensagemOperacao(op, 'A emissão foi interrompida antes de terminar.'),
      gerados && `Já gerados:\n${gerados}`,
      'Abra “Gerar adiantamentos” de novo para conferir as parcelas que faltam.',
    ].filter(Boolean).join('\n'), 'Emissão incompleta');
    if (!this.saiu && this.selected?.DocEntry === id) this.recarregar();
  }

  private mensagemOperacao(op: OperacaoContrato, padrao: string): string {
    return mensagemErroVendaFutura({ error: { mensagem: op.mensagem } }, padrao);
  }

  /**
   * Recusa que o servidor garante que nao gravou nada e aviso; o resto e falha. Resultado que ninguem sabe tambem e aviso:
   * `confira` diz o que olhar antes de repetir.
   */
  private avisarFalha(op: OperacaoContrato, padrao: string, confira: string, alerta: Avisos): void {
    if (resultadoDesconhecido(op)) {
      alerta.atencao(`Não foi possível confirmar o resultado: parte da operação pode ter sido gravada. ${confira}`, 'Resultado não confirmado');
      return;
    }
    const mensagem = this.mensagemOperacao(op, padrao);
    if (op.codigo === 'NADA_GRAVADO' || op.codigo === 'RESULTADO_INCERTO') alerta.atencao(mensagem);
    else alerta.error(mensagem);
  }

  private enviarEmissao(id: number, pedido: EmissaoPendente): void {
    this.loadingCriaBoletos = true;
    this.faseEmissao = 'GERANDO';
    const primeiraTentativa = pedido.tentativas === 0;
    pedido.tentativas++;
    try { localStorage.setItem(this.chaveEmissao(id), JSON.stringify(pedido)); }
    catch {
      this.loadingCriaBoletos = false;
      this.alertService.error('Não foi possível guardar a confirmação. Verifique o armazenamento do navegador.');
      return;
    }
    this.vendaFuturaService.iniciarEmissao(id, { chave: pedido.chave, valorConferido: pedido.valorConferido }).subscribe({
      next: op => {
        if (!op || !op.id || !op.situacao) return this.emissaoIncerta(id);
        if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') return this.finalizarEmissao(id, op, primeiraTentativa);
        this.vendaFuturaService.aguardarEmissao(id, op).subscribe({
          next: final => final ? this.finalizarEmissao(id, final, primeiraTentativa) : this.emissaoIncerta(id),
          error: err => { if (semSessao(err)) this.loadingCriaBoletos = false; else this.emissaoIncerta(id); },
        });
      },
      error: err => this.tratarErroEnvio(id, err, primeiraTentativa),
    });
  }

  /**
   * Erro HTTP ao iniciar a emissao. Na primeira tentativa, 4xx e recusa antes de a operacao existir. Numa repeticao
   * ele nada diz sobre a tentativa anterior: guarda a chave, e so 409 (contrato ocupado) dispensa a saida manual.
   * 503 fica incerto: o registro da operacao pode falhar depois de ela entrar na fila.
   */
  private tratarErroEnvio(id: number, err: any, primeiraTentativa: boolean): void {
    if (semSessao(err)) {
      this.loadingCriaBoletos = false;
      // na primeira tentativa nada comecou; numa repeticao a chave continua valendo depois do login
      if (primeiraTentativa) this.limparEmissao(id);
      return;
    }
    const codigo = err?.error?.codigo;
    const status = err?.status;
    const mensagem = mensagemErroVendaFutura(err, status === 403
      ? 'Você não tem permissão para gerar adiantamentos neste contrato.'
      : 'A emissão foi recusada e nada foi gravado. Confira a nova prévia.');
    if (codigo === 'NADA_GRAVADO' || codigo === 'PREVIA_DIVERGENTE') return this.emissaoRecusada(id, mensagem, status !== 403);
    if (this.filaCheia(err?.error)) return this.avisarFilaCheia(id);
    if (codigo) return this.emissaoIncerta(id);
    if (primeiraTentativa && [400, 403, 404, 409, 422].includes(status)) return this.emissaoRecusada(id, mensagem, status !== 403);
    if (!primeiraTentativa && [400, 403, 404, 422].includes(status))
      return this.oferecerDescarte(id, mensagemErroVendaFutura(err, 'Não foi possível retomar a emissão anterior.'));
    this.emissaoIncerta(id);
  }

  /** API antiga nao manda o codigo: ai vale o texto. */
  private filaCheia(erro: { codigo?: string | null; mensagem?: string | null } | null | undefined): boolean {
    return erro?.codigo === 'FILA_CHEIA' || (!erro?.codigo && /fila de opera/i.test(erro?.mensagem ?? ''));
  }

  /** A operacao nem comecou: a chave fica guardada e basta tentar de novo, sem oferecer descarte. */
  private avisarFilaCheia(id: number): void {
    this.loadingCriaBoletos = false;
    this.avisosDe(id).atencao('Há muitas operações em andamento. Aguarde alguns instantes e use “Retomar emissão” no menu Financeiro.',
      'Emissão não iniciada');
  }

  private emissaoIncerta(id: number): void {
    this.loadingCriaBoletos = false;
    this.avisosDe(id).atencao('Não foi possível confirmar o resultado da emissão. Use “Retomar emissão” no menu Financeiro antes de gerar novos adiantamentos.',
      'Resultado não confirmado');
  }

  private finalizarEmissao(id: number, op: OperacaoContrato, primeiraTentativa: boolean): void {
    if (op.situacao === 'CONCLUIDO') return this.concluirEmissao(id, op.avisos ?? []);
    if (op.codigo === 'NADA_GRAVADO' || op.codigo === 'PREVIA_DIVERGENTE')
      return this.emissaoRecusada(id, this.mensagemOperacao(op, 'A emissão foi recusada e nada foi gravado. Confira a nova prévia.'));
    if (op.codigo === 'GRAVADO_PARCIAL') return this.emissaoParcial(id, op);
    if (this.filaCheia(op)) return this.avisarFilaCheia(id);
    // Sem codigo conhecido o resultado e incerto: guarda a chave. Se repetir tambem falhou, oferece a saida manual.
    const desconhecido = resultadoDesconhecido(op);
    const mensagem = desconhecido ? 'Não foi possível confirmar o resultado da emissão.'
      : this.mensagemOperacao(op, 'A emissão precisa ser retomada com a mesma confirmação.');
    if (!primeiraTentativa) return this.oferecerDescarte(id, mensagem);
    if (desconhecido || op.codigo === 'RESULTADO_INCERTO') return this.emissaoIncerta(id);
    this.loadingCriaBoletos = false;
    this.avisosDe(id).error(mensagem);
  }

  private concluirEmissao(id: number, avisos: string[]): void {
    try { localStorage.removeItem(this.chaveEmissao(id)); }
    catch {
      this.loadingCriaBoletos = false;
      this.avisosDe(id).error('A emissão foi concluída, mas não foi possível limpar a confirmação salva. Verifique o armazenamento do navegador.');
      return;
    }
    this.loadingCriaBoletos = false;
    if (avisos.length) this.avisosDe(id).atencao(`Adiantamentos gerados, mas com pendência:\n${avisos.join('\n')}`);
    else this.avisosDe(id).info('Adiantamentos gerados com sucesso.');
    if (!this.saiu && this.selected?.DocEntry === id) this.recarregar();
  }

  // ── Equalizar títulos financeiros (só admin) ─────────────────────────────

  private saiuDe(id: number): boolean { return this.saiu || this.selected?.DocEntry !== id; }

  /** O resultado chega mesmo depois de sair do contrato; ai o texto diz de qual contrato ele e. */
  private avisosDe(id: number): Avisos {
    const texto = (t: string) => this.saiuDe(id) ? `Contrato ${id}: ${t}` : t;
    return {
      info: (t, ...resto) => this.alertService.info(texto(t), ...resto),
      atencao: (t, ...resto) => this.alertService.atencao(texto(t), ...resto),
      error: (t, ...resto) => this.alertService.error(texto(t), ...resto),
    };
  }

  equalizando = false;
  consultandoEqualizacao = false;
  /** A previa nao veio: a tela diz o motivo e oferece consultar de novo. */
  erroEqualizacao: string | null = null;
  private consultaEqualizacao: Subscription;

  /** Cancela os adiantamentos sem pagamento e emite o que falta em cada parcela da condição. */
  equalizarTitulos(): void {
    if (this.contratoEncerrado || this.equalizando) return;
    const id = this.selected.DocEntry;
    const moeda = (valor: number) => Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const data = (valor: string | number[]) => this.dataCurta(valor);
    const linha = (t: { docNum: number; vencimento: string; valor: number }) => `Nº ${t.docNum} · venc. ${data(t.vencimento)} · ${moeda(t.valor)}`;
    this.equalizando = this.consultandoEqualizacao = true;
    this.erroEqualizacao = null;
    this.consultaEqualizacao = this.adiantamentoContratoService.previaEqualizacao(id).pipe(
      finalize(() => this.consultandoEqualizacao = false),
    ).subscribe({
      next: previa => {
        this.consultandoEqualizacao = false;
        if (this.selected?.DocEntry !== id) { this.equalizando = false; return; }
        if (previa.bloqueios.length) {
          this.equalizando = false;
          this.alertService.atencao(previa.bloqueios.map(b => `• ${b}`).join('\n'), 'Não é possível equalizar os títulos');
          return;
        }
        if (!previa.cancelar.length && !previa.novos.length && !previa.retomada) {
          this.equalizando = false;
          this.alertService.info('Os títulos do contrato já estão equalizados.');
          return;
        }
        try {
        const texto = [
          previa.retomada && 'Uma equalização anterior foi interrompida. Confirmar conclui o que faltou.',
          `Total do contrato ${id}: ${moeda(previa.total)}`,
          `Mantidos (com pagamento):\n${previa.mantidos.map(linha).map(t => '• ' + t).join('\n') || 'nenhum'}`,
          `Cancelados (sem pagamento):\n${previa.cancelar.map(linha).map(t => '• ' + t).join('\n') || 'nenhum'}`,
          `Novos:\n${previa.novos.map(n => `• venc. ${data(n.vencimento)} · ${moeda(n.valor)}`).join('\n') || 'nenhum'}`,
          previa.avisos?.length && `Atenção:\n${previa.avisos.map(a => '• ' + a).join('\n')}`,
          'Confirmar a equalização?',
        ].filter(Boolean).join('\n');
        this.perguntar(texto, 'Equalizar títulos').then(res => {
          if (!this.confirmou(res, id)) { this.equalizando = false; return; }
          this.adiantamentoContratoService.equalizar(id, previa.assinatura).subscribe({
            next: op => {
              if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') { this.terminarEqualizacao(id, op); return; }
              this.adiantamentoContratoService.aguardar(id, op).subscribe({
                next: fim => this.terminarEqualizacao(id, fim),
                error: err => {
                  this.equalizando = false;
                  if (!semSessao(err)) this.avisosDe(id).info('A equalização continua em andamento. Atualize a tela em instantes para conferir.');
                },
              });
            },
            error: err => {
              this.equalizando = false;
              if (avisarFalhaNoEnvio(this.avisosDe(id), err, 'A equalização foi recusada.')) this.atualizarAdiantamentos(id, false);
            },
          });
        });
        } catch {
          this.equalizando = false;
          this.alertService.error('Não foi possível apresentar a prévia da equalização. Tente novamente.');
        }
      },
      error: err => {
        this.equalizando = false;
        if (this.selected?.DocEntry !== id || semSessao(err)) return;
        this.erroEqualizacao = mensagemErroVendaFutura(err, 'Não foi possível consultar a prévia da equalização.');
      },
    });
  }

  /**
   * Numa retomada, `documentos` traz os adiantamentos do plano inteiro, inclusive os da tentativa anterior, mas so as
   * devolucoes desta: o texto nao pode dizer que tudo e desta tentativa.
   */
  private terminarEqualizacao(id: number, op: OperacaoContrato): void {
    this.equalizando = false;
    const alerta = this.avisosDe(id);
    if (op.codigo === 'PREVIA_DIVERGENTE') {
      Promise.resolve(alerta.atencao(this.mensagemOperacao(op, 'Os títulos mudaram desde a prévia. Confira a nova prévia.')))
        .then(() => { if (!this.saiu && this.selected?.DocEntry === id) this.equalizarTitulos(); });
    } else if (op.codigo === 'GRAVADO_PARCIAL') {
      const feitos = (op.documentos ?? []).map(d => `• ${d.tipo === 'DEVOLUCAO' ? 'Devolução' : 'Adiantamento'} Nº ${d.docNum ?? '-'} (DocEntry ${d.docEntry})`).join('\n');
      alerta.atencao([
        this.mensagemOperacao(op, 'A equalização foi interrompida antes de terminar.'),
        feitos && `Documentos já gravados (devoluções, só as desta tentativa):\n${feitos}`,
        'Execute “Equalizar títulos financeiros” de novo para concluir.',
      ].filter(Boolean).join('\n'), 'Equalização incompleta');
    } else if (op.situacao !== 'CONCLUIDO') {
      this.avisarFalha(op, 'Não foi possível equalizar os títulos.',
        'Confira os adiantamentos antes de repetir; “Equalizar títulos financeiros” mostra numa prévia nova o que falta.', alerta);
    } else {
      const doc = (d: { docNum: number | null; docEntry: number }) => `Nº ${d.docNum ?? '-'} (DocEntry ${d.docEntry})`;
      const de = (tipo: string) => op.documentos.filter(d => d.tipo === tipo).map(doc).join(', ');
      const semBoleto = de('ADIANTAMENTO_SEM_BOLETO');
      const msg = [`Títulos equalizados.`, de('DEVOLUCAO') && `Devoluções: ${de('DEVOLUCAO')}.`,
        de('ADIANTAMENTO') && `Adiantamentos novos: ${de('ADIANTAMENTO')}.`,
        semBoleto && `Sem boleto. Peça a emissão à cobrança: ${semBoleto}.`,
        op.documentos.length && 'Adiantamentos do plano e devoluções feitas nesta tentativa. Todos os documentos estão na aba Histórico.'].filter(Boolean).join('\n');
      if (semBoleto) alerta.atencao(msg); else alerta.info(msg);
    }
    this.atualizarAdiantamentos(id, op.situacao === 'CONCLUIDO');
  }

  private atualizarAdiantamentos(id: number, concluida: boolean): void {
    if (this.saiu || this.selected?.DocEntry !== id) return;
    if (concluida) this.carregarBoletos(); else this.recarregarBoletosBackground();
    this.carregarBoletosBanco();
  }

  // ── Vincular / substituir adiantamento ───────────────────────────────────

  openModalVincularAdiantamento(): void {
    if (this.contratoEncerrado) return;
    this.vincularAdiantamentoModal.classeModal = 'modal-lg';
    this.vincularAdiantamentoModal.openModal();
    this.vincularAdiantamentoComponent?.reiniciar();
  }

  // ── Devolver adiantamento aberto ─────────────────────────────────────────

  devolvendoAdiantamento: number | null = null;

  /** Aberto e sem nada recebido; com várias parcelas, o botão fica só no primeiro card do adiantamento. */
  podeDevolverAdiantamento(boleto: BoletoVf, i: number): boolean {
    if (this.contratoEncerrado) return false;
    if (boleto.DocStatus !== 'O' || boleto.StatusPagamento !== 'ABERTO' || Number(boleto.PaidToDate ?? 0) > 0) return false;
    return i === 0 || this.boletos[i - 1]?.DocEntry !== boleto.DocEntry;
  }

  /** Alguma parcela do adiantamento tem PIX que o cliente ainda pode pagar; sem data que se leia, vale como o backend: ainda pode. */
  private pixAindaPagavel(docEntry: BoletoVf['DocEntry']): boolean {
    return this.boletos.some(it => it.DocEntry === docEntry && Boolean(it.U_pix_reference?.trim()) && !this.pixExpirado(it));
  }

  devolverAdiantamento(boleto: BoletoVf): void {
    if (this.contratoEncerrado) return;
    const id = this.selected.DocEntry;
    this.perguntar(
      `Devolver o adiantamento Nº ${boleto.DocNum} (DocEntry ${boleto.DocEntry})? Ele será desvinculado do contrato ` +
      'e receberá uma nota de crédito na sequência Cancelado. Isso não gera um novo adiantamento: ' +
      'para cobrar o saldo use "Gerar adiantamentos".' +
      (this.pixAindaPagavel(boleto.DocEntry)
        ? `\nAtenção: o PIX do adiantamento Nº ${boleto.DocNum} ainda está válido; se o cliente pagar, o pagamento vai para a conferência manual.` : '')
    ).then(res => {
      if (!this.confirmou(res, id)) return;
      this.devolvendoAdiantamento = boleto.DocEntry;
      const terminar = (op: OperacaoContrato) => {
        this.devolvendoAdiantamento = null;
        const alerta = this.avisosDe(id);
        if (op.situacao === 'CONCLUIDO') {
          const notas = op.documentos.map(d => `Nº ${d.docNum ?? '-'} (DocEntry ${d.docEntry})`).join(', ');
          alerta.info(`Adiantamento devolvido.${notas ? ' Nota de crédito: ' + notas + '.' : ''}`);
        } else {
          this.avisarFalha(op, 'Não foi possível devolver o adiantamento.',
            'Confira na aba Adiantamentos se ele ainda está no contrato antes de repetir.', alerta);
        }
        this.atualizarAdiantamentos(id, op.situacao === 'CONCLUIDO');
      };
      this.adiantamentoContratoService.devolver(id, boleto.DocEntry).subscribe({
        next: op => {
          if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') { terminar(op); return; }
          this.adiantamentoContratoService.aguardar(id, op).subscribe({
            next: terminar,
            error: err => {
              this.devolvendoAdiantamento = null;
              if (!semSessao(err)) this.avisosDe(id).info('A devolução continua em andamento. Atualize a tela em instantes para conferir.');
            },
          });
        },
        error: err => {
          this.devolvendoAdiantamento = null;
          if (avisarFalhaNoEnvio(this.avisosDe(id), err, 'A devolução do adiantamento foi recusada.')) this.atualizarAdiantamentos(id, false);
        },
      });
    });
  }

  adiantamentoVinculado(): void {
    this.vincularAdiantamentoModal.closeModal();
    this.recarregar();
  }

  // ── Navegação e modais ───────────────────────────────────────────────────

  voltar(): void { this.close.emit(); }

  abrirModalPreview(): void { this.previewModal.openModal(); }

  gerarPDF(): void {
    if (!this.gerarPdfComponent) {
      this.alertService.error('A minuta ainda não foi montada na tela. Abra o preview e tente novamente.');
      return;
    }
    this.gerarPdfComponent.baixarPdf();
  }

  action(event: ActionReturn): void {
    if (this.contratoEncerrado) return;
    if (event.type === 'emitirDevolucao') {
      this.devolucaoEntrega.abrir(this.selected.DocEntry, event.data.DocEntry, event.data.SequenceSerial ?? event.data.DocNum, event.data.acaoDevolucao);
    }
    if (event.type === 'baixarSpread') {
      this.baixarComSpread(event.data.DocEntry, event.data.DocNum, Number(event.data.Diferenca));
    }
  }

  /** O limite que vale (R$ 0,10 ou R$ 1,00) e decidido no servidor, na hora da baixa; a recusa dele aparece na tela. */
  baixarComSpread(docEntry: number, docNum: number, diferenca: number): void {
    if (this.contratoEncerrado) return;
    const id = this.selected.DocEntry;
    const valor = diferenca.toFixed(2).replace('.', ',');
    if (diferenca > 1) {
      this.alertService.atencao(`Faltam R$ ${valor} para cobrir a nota Nº ${docNum}. A baixa com spread vale só até R$ 1,00: confira os adiantamentos do contrato.`);
      return;
    }
    this.perguntaAberta = true;
    this.alertService.confirmWithInput(
      `Baixar a nota Nº ${docNum} com tolerância de centavos? Faltam R$ ${valor} para cobrir a nota.\n` +
      'Informe o spread em R$. O máximo é 0,10, ou 1,00 quando o cliente pagou menos que o contrato.',
      // texto, nao 'number': o campo numerico do navegador so aceita a virgula conforme o idioma dele
      'text',
      { inputValue: valor, inputAttributes: { inputmode: 'decimal', 'aria-label': 'Spread em R$' } }
    ).then(res => {
      if (!this.confirmou(res, id)) return;
      const spread = Number(String(res.value).replace(',', '.'));
      if (!Number.isFinite(spread) || spread <= 0) {
        this.alertService.info('Spread inválido.');
        return;
      }
      if (spread > 1) {
        this.alertService.info('O spread não pode passar de R$ 1,00.');
        return;
      }
      this.alertService.loading(this.vendaFuturaService.baixarComSpread(docEntry, spread))
        .then(() => {
          this.alertService.info('Nota baixada com sucesso.');
          this.recarregar();
        })
        .catch(err => this.falhaNaGravacao(err, 'Não foi possível baixar a nota.', 'Não foi possível confirmar se a nota foi baixada.'));
    });
  }

  openModalRetirada(): void {
    if (this.contratoEncerrado) return;
    this.retiradaModal.classeModal = 'modal-xl';
    this.lerVencidos();
    this.retiradaConteudo?.restaurar();
    this.retiradaModal.openModal();
    // o saldo pode ter mudado fora desta tela desde que o contrato foi aberto
    this.carregarSaldo();
  }

  openModalTroca(): void {
    if (this.contratoEncerrado) return;
    this.trocaModal.classeModal = 'modal-xl';
    this.trocaModal.openModal();
    // a pendencia que faria a troca ser recusada pode ter sido resolvida (ou criada) fora desta tela
    this.carregarSaldo();
  }

  get notasSaida(): FutureDeliverySales[] {
    return this.entregasDocs.filter(d => d.DocObjectCode === 'oInvoices' && Number(d.U_vf_estornada) !== 1);
  }

  openModalVincularDevolucao(): void {
    if (this.contratoEncerrado) return;
    this.vincularDevolucaoDocNum = null;
    this.vincularNotaSaidaDocEntry = null;
    this.vincularDevolucaoModal.classeModal = 'modal-lg';
    this.vincularDevolucaoModal.openModal();
  }

  confirmarVincularDevolucao(): void {
    if (!this.vincularDevolucaoDocNum || !this.vincularNotaSaidaDocEntry) {
      this.alertService.info('Informe o número da devolução e selecione a nota de saída.');
      return;
    }
    const id = this.selected.DocEntry;
    this.perguntar(
      'Vincular a devolução Nº ' + this.vincularDevolucaoDocNum + ' a este contrato? ' +
      'Serão feitos o cancelamento da conciliação da reclassificação, a conciliação do cliente ' +
      'e a reversão da reclassificação. Essa ação faz lançamentos no SAP.'
    ).then(res => {
      if (!this.confirmou(res, id)) return;
      this.vinculandoDevolucao = true;
      this.alertService.loading(
        this.vendaFuturaService.vincularDevolucao(
          id,
          this.vincularDevolucaoDocNum,
          this.vincularNotaSaidaDocEntry,
        )
      ).then(() => {
        this.vinculandoDevolucao = false;
        this.vincularDevolucaoModal.closeModal();
        this.alertService.info('Devolução vinculada e conciliada com sucesso.');
        this.recarregar();
      }).catch(err => {
        this.vinculandoDevolucao = false;
        if (envioIncerto(err)) this.vincularDevolucaoModal.closeModal();
        this.falhaNaGravacao(err, 'Não foi possível vincular a devolução.', 'Não foi possível confirmar se a devolução foi vinculada.');
      });
    });
  }

  /** Gravacao sincrona no SAP: sem resposta (limite do proxy) ela pode ter terminado, entao a tela rele o contrato. */
  private falhaNaGravacao(err: any, recusa: string, incerto: string): void {
    if (semSessao(err)) return;
    if (!envioIncerto(err)) {
      const motivo = mensagemErroVendaFutura(err, recusa);
      if (!(err?.status >= 500)) { this.alertService.error(motivo); return; }
      // sao varios passos no SAP: a falha de um nao desfaz os anteriores
      this.alertService.error(`${motivo}\nParte da operação pode ter sido gravada. O contrato foi recarregado: confira antes de repetir.`);
      this.recarregar();
      return;
    }
    this.alertService.atencao(`${incerto} O contrato foi recarregado: confira antes de repetir.`, 'Resultado não confirmado');
    this.recarregar();
  }

  closeModal($event): void {
    this.retiradaModal.closeModal();
    this.trocaModal.closeModal();
  }

  encerrando = false;
  consultandoEncerramento = false;
  /** O servidor nao terminou a leitura a tempo: a tela oferece consultar de novo. */
  encerramentoDemorou = false;
  private consultaEncerramento: Subscription;
  private saiu = false;
  private perguntaAberta = false;

  /** Pergunta que so vale neste contrato: sair dele fecha o dialogo. A resposta passa por `confirmou`. */
  private perguntar(...args: Parameters<AlertService['confirm']>): ReturnType<AlertService['confirm']> {
    this.perguntaAberta = true;
    return this.alertService.confirm(...args);
  }

  private confirmou(res: { isConfirmed: boolean }, id: number): boolean {
    this.perguntaAberta = false;
    return res.isConfirmed && !this.saiu && this.selected?.DocEntry === id;
  }

  /** Dialogos abertos que recusam fechar: rascunho de retirada ou troca, ou envio em curso. */
  private get dialogosBloqueados(): ModalComponent[] {
    return [this.retiradaModal, this.trocaModal, this.devolucaoEntrega?.modal].filter(m => m?.modalRef && m.fechamentoBloqueado);
  }

  /** O "voltar" do navegador para a lista nao pode jogar fora o que o dialogo esta segurando. */
  get impedeVoltar(): boolean { return this.dialogosBloqueados.length > 0; }

  /**
   * Sair da tela com retirada ou troca aberta faz a pergunta do proprio dialogo; durante o envio, a tela fica. A retirada de
   * resultado incerto conta mesmo com o dialogo fechado. `semSessao`: indo ao login, nada segura a saida.
   */
  podeSair(semSessao = false): boolean | Promise<boolean> {
    if (this.retiradaModal.modalRef || this.retiradaConteudo?.resultadoIncerto) return this.retiradaConteudo?.podeSair(semSessao) ?? true;
    if (this.trocaModal.modalRef) return semSessao || this.trocaConteudo.descartar();
    return true;
  }

  /** Recarregar, fechar a aba ou sair do sistema nao passa pela rota: quem avisa e o navegador, com o texto dele. */
  @HostListener('window:beforeunload', ['$event']) avisarAntesDeFechar(evento: Event): void {
    if (this.situacaoDoRascunho && !this.rascunhos?.descartados) evento.preventDefault();
  }

  private get situacaoDoRascunho(): SituacaoRascunho {
    const conteudos = [this.retiradaConteudo, this.trocaConteudo];
    return conteudos.some(it => it?.loadingSalvar) ? 'enviando' : conteudos.some(it => it?.temRascunho) ? 'rascunho' : null;
  }
  private rascunhos = inject(RascunhosAbertosService);
  private deixarDeVigiar = this.rascunhos.vigiar(() => this.situacaoDoRascunho);

  ngOnDestroy(): void {
    this.deixarDeVigiar?.();
    // sem o contrato por tras, o dialogo ficaria preso na tela
    this.dialogosBloqueados.forEach(m => m.closeModal());
    // nenhuma pergunta pode abrir, nem ficar aberta, depois de sair do contrato
    this.saiu = true;
    if (this.perguntaAberta) this.alertService.fechar();
    this.cancelarLeiturasContrato();
    this.downloadBoleto?.unsubscribe();
    this.consultaEqualizacao?.unsubscribe();
    this.consultaEncerramento?.unsubscribe();
    this.consultaEmissao?.unsubscribe();
    this.consultaPix?.unsubscribe();
  }

  /** Mostra o que sera devolvido antes de confirmar; o backend confere tudo de novo e a operacao pode ser repetida. */
  encerrarContrato(): void {
    if (this.contratoEncerrado || this.encerrando) return;
    const id = this.selected.DocEntry;
    this.encerrando = this.consultandoEncerramento = true;
    this.encerramentoDemorou = false;
    this.consultaEncerramento = aguardarPrevia(this.vendaFuturaService.previaEncerramento(id)).pipe(
      finalize(() => this.consultandoEncerramento = false),
    ).subscribe({
      next: previa => {
        this.consultandoEncerramento = false;
        if (this.selected?.DocEntry !== id) { this.encerrando = false; return; }
        if (previa.bloqueios?.length) {
          this.encerrando = false;
          this.alertService.atencao(previa.bloqueios.map(b => `• ${b}`).join('\n'), 'Não é possível cancelar o contrato');
          return;
        }
        const moeda = (valor: number) => Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const devolver = (previa.devolver ?? []).map(a => `• Nº ${a.docNum} · venc. ${this.dataCurta(a.vencimento)} · ${moeda(a.valor)}`).join('\n');
        const avisos = previa.avisos?.length ? `\nAtenção:\n${previa.avisos.map(a => '• ' + a).join('\n')}` : '';
        this.perguntar('Deseja cancelar este contrato? Essa ação é irreversível.' +
          (devolver && `\nOs adiantamentos sem pagamento abaixo serão devolvidos (nota de crédito):\n${devolver}`) + avisos, 'Cancelar contrato', true, 'Voltar')
          .then(res => { if (this.confirmou(res, id)) this.enviarEncerramento(id); else this.encerrando = false; });
      },
      error: err => {
        this.encerrando = false;
        if (this.selected?.DocEntry !== id) return;
        if (emAndamento(err)) { this.encerramentoDemorou = true; return; }
        if (!semSessao(err)) this.alertService.error(mensagemErroVendaFutura(err, 'Não foi possível consultar o cancelamento do contrato. Tente novamente.'));
      },
    });
  }

  private enviarEncerramento(id: number): void {
    this.vendaFuturaService.encerrarContrato(id).subscribe({
      next: op => {
        if (op.situacao === 'CONCLUIDO' || op.situacao === 'ERRO') return this.terminarEncerramento(id, op);
        this.vendaFuturaService.aguardarEncerramento(id, op).subscribe({
          next: fim => this.terminarEncerramento(id, fim),
          error: err => { if (semSessao(err)) this.encerrando = false; else this.encerramentoIncerto(id); },
        });
      },
      error: err => {
        if (semSessao(err)) { this.encerrando = false; return; }
        if (![400, 403, 404, 409, 422].includes(err?.status)) return this.encerramentoIncerto(id);
        this.encerrando = false;
        this.avisosDe(id).atencao(mensagemErroVendaFutura(err, err.status === 403
          ? 'Você não tem permissão para cancelar este contrato.' : 'O cancelamento foi recusado.'), 'Contrato não cancelado');
      },
    });
  }

  private encerramentoIncerto(id: number): void {
    this.encerrando = false;
    this.avisosDe(id).atencao('Não foi possível confirmar o cancelamento. ' +
      (this.saiuDe(id) ? 'Abra o contrato e confira' : 'O contrato foi recarregado: confira') + ' o status e os adiantamentos. ' +
      'Se ele continuar aberto, use “Cancelar Contrato” de novo.');
    if (!this.saiuDe(id)) this.recarregar();
  }

  private terminarEncerramento(id: number, op: OperacaoContrato): void {
    this.encerrando = false;
    // `documentos` traz so o que esta tentativa gerou: numa retomada faltam as notas da tentativa anterior.
    const docs = (op.documentos ?? []).map(d => `• Nº ${d.docNum ?? '-'} (DocEntry ${d.docEntry})`).join('\n');
    if (op.situacao === 'CONCLUIDO') {
      const extras = [docs &&
        `Notas de crédito geradas nesta tentativa:\n${docs}\nTodos os adiantamentos devolvidos estão na aba Histórico.`, ...(op.avisos ?? [])].filter(Boolean).join('\n');
      if (extras) this.avisosDe(id).atencao(extras, 'Contrato cancelado com sucesso');
      else this.avisosDe(id).info('Contrato cancelado com sucesso.');
    } else if (op.codigo === 'GRAVADO_PARCIAL') {
      this.avisosDe(id).atencao([
        this.mensagemOperacao(op, 'O cancelamento foi interrompido antes de terminar.'),
        docs && `Notas de crédito geradas nesta tentativa:\n${docs}`,
        'O contrato ainda não foi cancelado. Use “Cancelar Contrato” de novo para concluir.',
      ].filter(Boolean).join('\n'), 'Cancelamento incompleto');
    } else if (resultadoDesconhecido(op)) {
      return this.encerramentoIncerto(id);
    } else {
      this.avisarFalha(op, 'Não foi possível cancelar o contrato.', '', this.avisosDe(id));
    }
    if (!this.saiuDe(id)) this.recarregar();
  }

  // ── Definições de tabela ─────────────────────────────────────────────────

  definition = [
    new Column('Código do Item', 'U_itemCode'),
    new Column('Descrição', 'U_description'),
    new Column('Preço Negociado', 'precoNegociadoCurrency').withNoWrap(),
    new Column('Quantidade', 'U_quantity'),
    new Column('Qtd. retirada', 'quantidadeEntregue'),
    new Column('Qtd. Disponível', 'quantidadeDisponivel'),
    new Column('Total', 'totalCurrency').withNoWrap(),
  ];

  documentDefinition = [
    new Column('ID', 'documentRouterLink'),
    new Column('Tipo de Nota', 'tipoDocumentoHtml'),
    new Column('Status', 'documentStatus').withNoWrap(),
    new Column('Número da Nota', 'SequenceSerial'),
    new Column('Data de Emissão', 'formattedDocDate'),
    new Column('Código do Item', 'ItemCode'),
    new Column('Descrição do Item', 'ItemDescription'),
    new Column('Preço', 'precoCurrency').withNoWrap(),
    new Column('Entregue', 'quantidadeHtml'),
    new Column('Total', 'totalLinhaCurrency').withNoWrap(),
  ];

  pedidoDefinition = this.documentDefinition.map(coluna => {
    const copia = Object.assign(Object.create(Object.getPrototypeOf(coluna)), coluna);
    if (copia.label === 'Tipo de Nota') copia.label = 'Documento';
    if (copia.label === 'Número da Nota') copia.label = 'Número';
    if (copia.label === 'Entregue') copia.label = 'Quantidade';
    return copia;
  });

  pendentesDefinition = [
    new Column('Nota', 'DocNum'),
    new Column('Valor da Nota', 'valorNotaCurrency').withNoWrap(),
    new Column('Adiantamento Aplicável', 'valorAplicavelCurrency').withNoWrap(),
    new Column('Diferença', 'diferencaCurrency').withNoWrap(),
    new Column('Orientação', 'orientacao'),
  ];
}
