import { Component, ElementRef, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';

import { Column } from '../../../../shared/components/table/column.model';
import { BatchStock } from '../../../../modulos/sap-shared/_models/BatchStock.model';
import { BusinessPartner } from '../../../../sap/model/business-partner/business-partner';
import { DocumentList } from '../../../../sap/model/markting/document-list';
import { RouteLink } from '../../../../sap/model/route-link';
import { OrdemCarregamento, escaparHtml } from '../../models/ordem-carregamento';
import { AlertService } from '../../../../shared/service/alert.service';
import { OrdemCarregamentoService, ResultadoBoleto, ResultadoSincronizacaoNotas } from '../../service/ordem-carregamento.service';
import { BusinessPartnerService } from '../../../sap-shared/_services/business-partners.service';
import { PedidosVendaService } from '../../../../sap/service/document/pedidos-venda.service';
import { ParameterService } from '../../../../shared/service/parameter.service';
import { OrdemCarregamentoPdfService } from '../../ordem-carregamento-pdf/ordem-carregamento-pdf.component';
import { RomaneioPdfService } from '../romaneio-pdf/romaneio-pdf.component';
import { ControleExpedicaoPdfService } from '../controle-expedicao-pdf/controle-expedicao-pdf.service';
import { PedidoX } from '../../modals/selecao-lotes-modal-pedido/selecao-lotes-modal-pedido.component';
import { FATURA_RESERVA, chaveEntrada, isFaturaReserva } from '../../models/fatura-reserva';
import { PdfCarregamentoService } from '../../service/pdf-carregamento.service';
import { LinhaOrdem } from '../../models/linha-ordem';
import { botoesNotas } from '../../models/botoes-notas';

@Component({
    selector: 'app-ordem-selected',
    templateUrl: './selected.html',
    styleUrls: ['./selected.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class OrdemCarregamentoSelectedComponent implements OnInit, OnChanges {
  @Input() selected: OrdemCarregamento | null = null;
  @Output() back = new EventEmitter<void>();
  @Output() atualizaPedidos = new EventEmitter<OrdemCarregamento>();
  @ViewChild('ordemExportImagem') ordemExportImagem?: ElementRef<HTMLElement>;

  placa: string = '';
  custoFrete: number | null = null;
  nomeMotorista: string = '';
  pesoCaminhao: number | null = null;
  formTouched: boolean = false;

  loading: boolean = false;
  loadingPedidos: boolean = false;

  showItinerarioModal: boolean = false;
  showLoteModal: boolean = false;
  showLoteModalPedido: boolean = false;
  showExportMenu: boolean = false;
  baixandoDanfes = false;
  // Ordens com geracao em andamento: trocar de ordem no meio nao trava nem libera de novo a outra.
  private gerandoBoletosOrdens = new Set<number>();
  get gerandoBoletos(): boolean {
    return this.selected?.DocEntry != null && this.gerandoBoletosOrdens.has(this.selected.DocEntry);
  }
  baixandoBoletos = false;
  sincronizandoNotas = false;
  faturasReservaPendentes = 0;
  // Ordem Aberta que ja tem notas: linhas que ainda faltam faturar (vem do backend).
  linhasAGerar: any[] = [];
  // Botoes da aba Notas Emitidas, pelo status das NF-e e dos boletos (botoesNotas).
  botoes = botoesNotas([]);
  // Capacidade do caminhao (opcional), gravada em U_capacidadeCaminhao.
  capacidade: number | null = null;

  notas: DocumentList[] = [];
  flattened: any[] = [];
  historico: any[] = [];
  historicoColunas = [
    new Column('Data', 'Data'),
    new Column('Usuário', 'Usuario'),
    new Column('Ação', 'Acao'),
    new Column('Status', 'Status'),
    new Column('Placa', 'Placa'),
    new Column('Motorista', 'Motorista'),
    new Column('Retiradas de NF', 'RetiradasTexto'),
  ];
  // Mensagem da TaxPlus de cada nota nao autorizada, por "tipo-DocEntry".
  private motivosNfe = new Map<string, string>();
  businessPartner: BusinessPartner | null = null;
  localidadesMap: Map<string, string> = new Map();

  private lastSelectedDocEntry: number | null = null;
  private lastPedidosRef: any[] | null = null;

  pedidosVendaCarregados: boolean = false;

  itemsParaSelecaoLote: any[] = [];
  pedidosXAuxiliares: PedidoX[] = [];

  definition: Column[] = [
    new Column('Documento', 'orderRouterLink'),
    new Column('Tipo', 'tipo', '{{{value}}}'),
    new Column('Cód. Cliente', 'routerLink'),
    new Column('Nome Cliente', 'CardName'),
    new Column('Localidade', 'Name'),
    new Column('Vendedor', 'SlpName'),
    new Column('Cód. Item', 'ItemCode'),
    new Column('Dsc. Item', 'Dscription'),
    new Column('Quantidade', 'Quantity'),
    new Column('Un. Medida', 'UomCode'),
    new Column('Peso (kg)', 'pesoFormatado'),
    new Column('Frete', 'freteFormatado')
  ];

  notasEmitida = [
    new Column('Tipo', 'Tipo'),
    new Column('Status NF-e', 'StatusNfe', '{{{value}}}'),
    new Column('Núm. da Nota', 'SequenceSerial'),
    new Column('Núm. do Documento', 'DocLink'),
    new Column('Cód. Cliente', 'CardLink'),
    new Column('Nome Cliente', 'CardName'),
    new Column('Cód. Item', 'ItemCode'),
    new Column('Dsc. Item', 'ItemDescription'),
    new Column('Quantidade', 'Quantity'),
    new Column('Valor', 'LineTotalCurrency'),
  ];

  constructor(
    private alertService: AlertService,
    private ordemCarregamentoService: OrdemCarregamentoService,
    private businessPartnerService: BusinessPartnerService,
    private pedidosVendaService: PedidosVendaService,
    private parameterService: ParameterService,
    private route: ActivatedRoute,
    private pdfService: OrdemCarregamentoPdfService,
    private romaneioPdfService: RomaneioPdfService,
    private controleExpedicaoPdfService: ControleExpedicaoPdfService,
    private pdfCarregamentoService: PdfCarregamentoService
  ) {}

  // A carga inicial vem do primeiro ngOnChanges do @Input selected.
  ngOnInit(): void {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['selected']) {
      this.notas = [];
      this.flattened = [];
      this.historico = [];
      this.faturasReservaPendentes = 0;
      this.linhasAGerar = [];
      this.sincronizandoNotas = false; // importacao da ordem anterior nao prende o botao da nova
      this.hydrateFromSelected();
      this.loadNotas();
    }
  }

  imprimirOrdemPdf(): void {
    this.showExportMenu = false;

    if (this.selected) {
      const transportadora = this.businessPartner?.CardName || '';
      this.pdfService.gerarPdf(this.selected, transportadora);
    }
  }

  async exportarOrdemImagem(): Promise<void> {
    this.showExportMenu = false;

    if (!this.selected || !this.ordemExportImagem?.nativeElement) {
      return;
    }

    try {
      this.loading = true;
      await this.pdfCarregamentoService.gerarImagem(
        this.ordemExportImagem.nativeElement,
        `Ordem_Carregamento_${this.selected.DocEntry}`
      );
    } catch (error: any) {
      this.alertService.error('Erro ao exportar imagem: ' + (error?.message || error));
    } finally {
      this.loading = false;
    }
  }

  toggleExportMenu(): void {
    this.showExportMenu = !this.showExportMenu;
  }

  private historicoSeq = 0;

  private loadHistorico(): void {
    const docEntry = this.selected?.DocEntry;
    if (!docEntry) return;
    // Carga inicial e recarga ao salvar logistica podem se cruzar: so vale a ultima pedida.
    const seq = ++this.historicoSeq;
    this.ordemCarregamentoService.historico(docEntry).pipe(catchError(() => of([]))).subscribe(versoes => {
      if (this.selected?.DocEntry !== docEntry || seq !== this.historicoSeq) return;
      // Mais recente primeiro. Versao gravada antes do historico existir fica sem usuario/acao.
      // A tabela poe o valor em innerHTML sem sanitizar: placa e motorista sao digitados por usuarios e a acao
      // traz a mensagem do SAP, entao tudo que e texto livre passa por escaparHtml.
      this.historico = versoes.slice().reverse().map(v => ({
        Data: this.dataHoraSap(v.UpdateDate, v.UpdateTime),
        Usuario: escaparHtml(v.Usuario || '—'),
        Acao: escaparHtml(v.Acao || '—'),
        Status: escaparHtml(v.Status || ''),
        Placa: escaparHtml(v.Placa || ''),
        Motorista: escaparHtml(v.Motorista || ''),
        RetiradasTexto: Number(v.Retiradas) ? `${v.Retiradas} linha(s), ${Number(v.QtdRetirada).toLocaleString('pt-BR')}` : '',
      }));
    });
  }

  // UpdateTime do SAP e HHMM num inteiro (ex.: 1355).
  private dataHoraSap(data?: string, hora?: number): string {
    if (!data) return '';
    const [ano, mes, dia] = data.slice(0, 10).split('-');
    const hhmm = String(hora ?? 0).padStart(4, '0');
    return `${dia}/${mes}/${ano} ${hhmm.slice(0, 2)}:${hhmm.slice(2)}`;
  }

  private notasSeq = 0;

  // Botao "Atualizar" da aba Notas Emitidas: o status da NF-e muda na TaxPlus depois que a nota e gerada.
  atualizarNotas(): void {
    if (!this.loading) this.loadNotas();
  }

  // depois: roda quando a carga termina (sucesso, erro ou superada por outra carga).
  private loadNotas(depois?: () => void) {
    if (!this.selected?.DocEntry) { depois?.(); return; }
    this.loadHistorico();

    this.loading = true;
    // A -> B -> A: a resposta da primeira carga de A nao pode repor notas antigas sobre a segunda.
    const seq = ++this.notasSeq;
    this.linhasAGerar = [];
    this.botoes = botoesNotas([]); // outra ordem nao herda os botoes da anterior enquanto carrega
    // Status da NF-e vem da TaxPlus pelo sap-odbc; se falhar, a lista sai sem status.
    const status$ = this.ordemCarregamentoService.statusNotas(this.selected.DocEntry).pipe(catchError(() => of([])));
    const docEntry = this.selected.DocEntry;
    forkJoin([this.ordemCarregamentoService.getNotasByCarregamentos(docEntry), status$]).subscribe({
      next: ([docs, status]) => {
        if (this.selected?.DocEntry !== docEntry || seq !== this.notasSeq) { depois?.(); return; }
        const statusPorDoc = new Map(status.map(s => [`${s.DocType}-${s.DocEntry}`, s]));
        this.botoes = botoesNotas(status);
        this.notas = docs;
        this.motivosNfe.clear();
        this.flattened = this.notas.flatMap((nota) =>
          nota.DocumentLines.map((line) => {
            // entrega = retirada de NF de venda futura; nao tem tela no front, fica sem link
            const entrega = (nota as any).DocObjectCode === 'oDeliveryNotes';
            const nfe = statusPorDoc.get(`${entrega ? 15 : 13}-${nota.DocEntry}`);
            // Motivo so para o que nao foi autorizado: a mensagem da TaxPlus (rejeicao da SEFAZ ou erro interno).
            const chave = `${entrega ? 15 : 13}-${nota.DocEntry}`;
            if (nfe?.Mensagem && nfe.Status !== 'Autorizado')
              this.motivosNfe.set(chave, `NF ${nota.SequenceSerial ?? nota.DocNum} (${nfe.Status}): ${nfe.Mensagem}`);
            return {
            Tipo: entrega ? 'Entrega' : 'Nota',
            StatusNfe: this.badgeStatusNfe(nfe?.Status, this.motivosNfe.has(chave) ? chave : undefined),
            SequenceSerial: nota.SequenceSerial,
            DocLink: entrega ? String(nota.DocNum) : new RouteLink(String(nota.DocNum), '/financeiro/notas-fiscais', { id: nota.DocEntry }),
            CardCode: nota.CardCode,
            CardLink: new RouteLink(nota.CardCode, '/clientes/parceiro-negocio/' + nota.CardCode),
            CardName: escaparHtml(nota.CardName ?? ''),
            ItemCode: line.ItemCode,
            ItemDescription: escaparHtml(line.ItemDescription ?? ''),
            Quantity: Number(line.Quantity).toLocaleString('pt-BR'),
            LineTotalCurrency: Number(line.LineTotal),
            };
          })
        );
        this.loading = false;
        depois?.();
        if (docs.length && this.selected.U_Status === 'Aberto') this.carregarLinhasAGerar(docEntry, seq);
      },
      error: (err) => {
        if (this.selected?.DocEntry !== docEntry || seq !== this.notasSeq) { depois?.(); return; }
        console.error('Erro ao carregar notas', err);
        this.loading = false;
        depois?.();
      }
    });
  }

  // Nota emitida para um pedido e outro ainda sem nota: o backend diz o que falta. Recusa (400): o interceptor mostra a mensagem.
  private carregarLinhasAGerar(docEntry: number, seq: number): void {
    this.ordemCarregamentoService.getLinhasAGerar(docEntry).subscribe({
      next: linhas => { if (this.selected?.DocEntry === docEntry && seq === this.notasSeq) this.linhasAGerar = linhas || []; },
      error: () => {}
    });
  }

  get podeGerarNota(): boolean {
    return this.ordemAberta || (this.selected?.U_Status === 'Aberto' && !!this.notas?.length && this.linhasAGerar.length > 0);
  }

  // O selo e HTML da tabela (sem binding Angular): o clique no icone e pego aqui pelo data-motivo.
  verMotivo(evento: MouseEvent): void {
    const icone = (evento.target as HTMLElement).closest('[data-motivo]') as HTMLElement | null;
    if (!icone) return;
    evento.preventDefault();
    const motivo = this.motivosNfe.get(icone.dataset['motivo'] || '');
    if (motivo) this.alertService.error(motivo);
  }

  private badgeStatusNfe(status?: string, chaveMotivo?: string): string {
    const cor = status === 'Autorizado' ? 'success' : status === 'Rejeitado' ? 'danger' : 'secondary';
    const icone = chaveMotivo
      ? ` <a href="#" data-motivo="${chaveMotivo}" title="Ver motivo"><i class="fas fa-info-circle"></i></a>`
      : '';
    return `<span class="text-nowrap"><span class="badge badge-${cor}">${escaparHtml(status || 'Não enviada')}</span>${icone}</span>`;
  }

  baixarDanfes(): void {
    if (!this.selected?.DocEntry) return;
    const docEntry = this.selected.DocEntry;
    this.baixandoDanfes = true;
    this.ordemCarregamentoService.danfes(docEntry).subscribe({
      next: (zip) => {
        const url = URL.createObjectURL(zip);
        const link = document.createElement('a');
        link.href = url;
        link.download = `danfes-ordem-${docEntry}.zip`;
        link.click();
        URL.revokeObjectURL(url);
        this.baixandoDanfes = false;
      },
      error: () => {
        this.alertService.error('Erro ao baixar os DANFEs.');
        this.baixandoDanfes = false;
      }
    });
  }

  // Notas emitidas direto no SAP: vincula, recarrega a ordem e so fecha se tudo foi faturado.
  importarNotasSap(): void {
    if (!this.selected?.DocEntry || this.sincronizandoNotas) return;
    const ordem = this.selected;
    this.alertService.confirm('Importar para esta ordem as notas e entregas já emitidas no SAP?').then(r => {
      if (!r.isConfirmed) return;
      this.sincronizandoNotas = true;
      // sincronizandoNotas segura o overlay ate o fim do fluxo (aposImportarNotas -> loadNotas): outro fluxo que
      // termine no meio (ex.: boletos) zera `loading` mas nao esconde o overlay.
      this.ordemCarregamentoService.sincronizarNotas(ordem.DocEntry).subscribe({
        next: res => this.recarregarOrdem(ordem, recarregou => this.aposImportarNotas(ordem, res, recarregou)),
        // o interceptor de erro ja mostra a mensagem do backend
        error: () => this.sincronizandoNotas = false
      });
    });
  }

  // O status vem sempre do backend: o fechamento e validado la e pode ser recusado.
  private recarregarOrdem(ordem: OrdemCarregamento, depois?: (recarregou: boolean) => void): void {
    this.ordemCarregamentoService.get(String(ordem.DocEntry)).subscribe({
      next: atual => {
        Object.assign(ordem, { U_Status: atual.U_Status, U_custoFrete: atual.U_custoFrete });
        depois?.(true);
      },
      error: () => {
        this.alertService.error('Não foi possível recarregar a ordem. Atualize a tela para conferir o status.');
        depois?.(false);
      }
    });
  }

  private aposImportarNotas(ordem: OrdemCarregamento, res: ResultadoSincronizacaoNotas, recarregou: boolean): void {
    this.faturasReservaPendentes = res.faturasReservaPendentes || 0;
    const linhas = [
      `${res.vinculadas.length} nota(s) vinculada(s)` + (res.jaVinculadas.length ? `, ${res.jaVinculadas.length} já vinculada(s)` : '') + '.',
      res.conflitos.length ? `${res.conflitos.length} nota(s) já pertence(m) a outra ordem de carregamento: ${res.conflitos.join(', ')}.` : '',
      res.pedidosSemNota.length ? `${res.pedidosSemNota.length} pedido(s) ainda sem nota: ${res.pedidosSemNota.join(', ')}.` : '',
      res.entregasVinculadas?.length ? `Entregas de venda futura vinculadas: ${res.entregasVinculadas.length}.` : '',
      res.entregasConflito?.length ? `Entregas não vinculadas (quantidade maior que a retirada): ${res.entregasConflito.join(', ')}.` : '',
      this.faturasReservaPendentes > 0 ? `Retiradas de fatura de reserva pendentes: ${this.faturasReservaPendentes}.` : '',
      res.todosFaturados ? 'Todos os pedidos foram faturados.' : '',
    ].filter(Boolean);
    this.alertService.info(linhas.join('\n'));
    if (this.selected !== ordem) { this.sincronizandoNotas = false; return; }
    const fim = () => { this.sincronizandoNotas = false; };
    // Unico caminho de fechamento do front; sem a ordem recarregada nao decide pelo status em memoria.
    if (res.todosFaturados && recarregou && ordem.U_Status === 'Aberto') this.atualizarStatusParaFechado(() => this.loadNotas(fim));
    else this.loadNotas(fim);
  }

  // Ordem ja com notas, mas com retiradas de fatura de reserva pendentes (so vem do resultado da importacao).
  get podeGerarEntregasPendentes(): boolean {
    return this.selected?.U_Status === 'Aberto' && !!this.notas?.length && this.faturasReservaPendentes > 0 && !this.linhasAGerar.length;
  }

  // So as linhas de fatura de reserva que faltam entregar, com o saldo em Quantity, entram no modal de lotes.
  gerarEntregasPendentes(): void {
    if (!this.selected?.DocEntry) return;
    const ordem = this.selected;
    this.alertService.confirm('Gerar as entregas das retiradas de fatura de reserva pendentes?').then(r => {
      if (!r.isConfirmed) return;
      this.loading = true;
      this.ordemCarregamentoService.getEntregasPendentes(ordem.DocEntry).subscribe({
        next: linhas => {
          this.loading = false;
          if (this.selected !== ordem) return;
          if (!linhas?.length) {
            this.faturasReservaPendentes = 0;
            this.alertService.info('Não há entregas pendentes para gerar.');
            return;
          }
          this.pedidosXAuxiliares = this.criarEstruturaPedidoX(linhas);
          this.showLoteModalPedido = true;
        },
        // o interceptor de erro ja mostra a mensagem do backend
        error: () => this.loading = false
      });
    });
  }

  gerarBoletos(): void {
    if (!this.selected?.DocEntry || this.gerandoBoletos) return;
    const docEntry = this.selected.DocEntry;
    this.gerandoBoletosOrdens.add(docEntry);
    const fim = () => this.gerandoBoletosOrdens.delete(docEntry);
    this.ordemCarregamentoService.gerarBoletos(docEntry).subscribe({
      next: (resultado) => {
        fim();
        const conta = (s: ResultadoBoleto['situacao']) => resultado.filter(r => r.situacao === s).length;
        const outraOrdem = this.selected?.DocEntry !== docEntry;
        const resumo = (outraOrdem ? `Ordem ${docEntry}: ` : '') +
          `${conta('GERADO')} nota(s) com boleto gerado, ${conta('JA_TINHA')} já tinha(m) boleto, ` +
          `${conta('JA_PAGA')} já paga(s), ${conta('NAO_E_BOLETO')} não é(são) boleto, ${conta('ERRO')} com erro.`;
        const erros = resultado.filter(r => r.situacao === 'ERRO').map(r => `${r.nota}: ${r.mensagem}`);
        if (erros.length) this.alertService.error(`${resumo}\n${erros.join('\n')}`);
        else this.alertService.info(resumo);
        // loadNotas e nao atualizarNotas: uma atualizacao manual em andamento pode ter lido o status de antes.
        if (!outraOrdem) this.loadNotas();
      },
      // o interceptor de erro ja mostra a mensagem do backend
      error: () => fim()
    });
  }

  baixarBoletos(): void {
    if (!this.selected?.DocEntry) return;
    const docEntry = this.selected.DocEntry;
    this.baixandoBoletos = true;
    this.ordemCarregamentoService.boletos(docEntry).subscribe({
      next: (zip) => {
        const url = URL.createObjectURL(zip);
        const link = document.createElement('a');
        link.href = url;
        link.download = `boletos-ordem-${docEntry}.zip`;
        link.click();
        URL.revokeObjectURL(url);
        this.baixandoBoletos = false;
      },
      error: () => this.baixandoBoletos = false
    });
  }

  get ocupacaoCaminhao(): number {
    const capacidade = Number(this.selected?.U_capacidadeCaminhao) || 0;
    return capacidade > 0 ? Math.round(this.totalPesoPedidos / capacidade * 100) : 0;
  }

  cancelarOrdem(): void {
    if (!this.selected) return;
    const ordem = this.selected;

    this.alertService.confirm('Tem certeza que deseja cancelar esta Ordem de Carregamento? Isso irá desvincular todos os pedidos.').then(r => {
      if (!r.isConfirmed) return;
      this.loading = true;
      // Sucesso ou recusa (ex.: ordem alterada por outro usuario, mostrada pelo interceptor): o status final e o do backend.
      const fim = () => this.recarregarOrdem(ordem, () => { if (this.selected === ordem) this.loading = false; });
      this.ordemCarregamentoService.cancelar(ordem.DocEntry).subscribe({
        next: () => {
          this.alertService.info('Ordem de Carregamento cancelada com sucesso!');
          fim();
        },
        error: fim
      });
    });
  }

  // Modelo da logistica (BPF): confere o veiculo e deixa as lacunas de lote para preencher a mao.
  imprimirControleExpedicao(): void {
    this.showExportMenu = false;
    if (!this.selected) return;
    this.selected.U_placa = this.placa;
    this.selected.U_motorista = this.nomeMotorista;
    this.controleExpedicaoPdfService.gerarPdf(this.selected);
  }

  imprimirRomaneioAgrupado(): void {
    this.showExportMenu = false;

    if (!this.validateForm()) {
      return;
    }

    if (this.selected) {
      this.selected.U_placa = this.placa;
      this.selected.U_motorista = this.nomeMotorista;
      this.romaneioPdfService.gerarPdf(this.selected);
    }
  }

  private hydrateFromSelected(): void {
    if (!this.selected) {
      this.resetState();
      return;
    }

    this.placa = this.selected.U_placa || '';
    this.custoFrete = this.selected.U_custoFrete ?? null;
    this.capacidade = this.selected.U_capacidadeCaminhao ?? null;
    this.nomeMotorista = this.selected.U_motorista || '';
    this.pesoCaminhao = this.totalPesoPedidos || null;
    this.carregarTransportadora(this.selected.U_transportadora);

    if (this.selected.pedidosVendaCarregados && this.selected.pedidosVenda.length > 0) {
      this.syncPedidosState(this.selected.pedidosVenda);
    } else if (this.selected.DocEntry) {
      this.selected.pedidosVendaCarregados = false;
      const docEntry = this.selected.DocEntry;
      this.pedidosVendaService.search(docEntry).subscribe({
        next: (pedidos) => {
          // Trocou de ordem antes da resposta: descarta.
          if (this.selected?.DocEntry === docEntry) {
            this.syncPedidosState(this.normalizePedidosResponse(pedidos));
          }
        }
      });
    }

    if (this.lastSelectedDocEntry !== this.selected.DocEntry) {
      this.lastSelectedDocEntry = this.selected.DocEntry ?? null;
      this.lastPedidosRef = null;
    }
  }

  private agruparItensParaLote(pedidos: any[]): void {
    const grouped = pedidos.reduce((acc, current) => {
      const key = current.ItemCode;
      if (!acc[key]) {
        acc[key] = { ...current, Quantity: 0 };
      }
      acc[key].Quantity += current.Quantity;
      return acc;
    }, {} as { [key: string]: any });

    this.itemsParaSelecaoLote = Object.values(grouped);
  }

  private resetState() {
    this.placa = '';
    this.custoFrete = null;
    this.nomeMotorista = '';
    this.pesoCaminhao = null;
    this.lastSelectedDocEntry = null;
    this.lastPedidosRef = null;
    this.pedidosXAuxiliares = [];
    this.definirTransportadora(null);
  }

  /**
   * Transportadora ja gravada na ordem. Sem isso o campo vinha vazio (ou com a da ordem aberta antes)
   * e salvar a Logistica gravava U_transportadora errado ou nulo. O codigo entra na hora, e o nome
   * completo quando o SAP responde: se a consulta falhar ou demorar, salvar ainda preserva o codigo.
   */
  private carregarTransportadora(cardCode: string | null | undefined): void {
    this.definirTransportadora(cardCode ? Object.assign(new BusinessPartner(), { CardCode: cardCode, CardName: cardCode }) : null);
  }

  selectBp(event: BusinessPartner | undefined): void {
    if (!this.ordemAberta) return;
    // Botao de limpar do campo emite undefined.
    this.definirTransportadora(event || null);
  }

  /** Cada troca (carga da ordem, escolha, limpeza) invalida a consulta anterior ainda em voo. */
  private transportadoraSeq = 0;

  /**
   * A transportadora vale na hora (salvar ja grava o CardCode dela); o GET so completa o cadastro.
   * Resposta de uma troca anterior e descartada: sem isso, a da ordem salva chegando depois de o
   * usuario limpar ou escolher outra desfazia a escolha. Falha no GET: o ErrorInterceptor ja avisa,
   * e a transportadora fica com o que ja tinha (o CardCode continua valendo para salvar).
   */
  private definirTransportadora(bp: BusinessPartner | null): void {
    const seq = ++this.transportadoraSeq;
    this.businessPartner = bp;
    if (!bp) return;
    this.businessPartnerService.get(bp.CardCode).subscribe({
      next: (completo) => {
        if (seq === this.transportadoraSeq) this.businessPartner = completo;
      },
      error: () => {}
    });
  }

  iniciarGeracaoNota(): void {
    if (!this.selected || this.selected.pedidosVenda.length === 0) {
      this.alertService.error('Nenhum pedido disponível para gerar nota fiscal.');
      return;
    }

    if (!this.validateNotaFiscalLogistics()) {
      return;
    }

    if (!this.notas?.length) {
      this.pedidosXAuxiliares = this.criarEstruturaPedidoX(this.selected.pedidosVenda);
      this.showLoteModalPedido = true;
      return;
    }
    // Com notas ja emitidas, so entram as linhas que faltam faturar e as retiradas de reserva pendentes:
    // o backend gera as duas coisas num POST so e recusa se faltar lote em qualquer uma.
    const ordem = this.selected;
    const aGerar = this.linhasAGerar.map(l => ({ ...l, BaseLine: l.LineNum }));
    this.loading = true;
    this.ordemCarregamentoService.getEntregasPendentes(ordem.DocEntry).subscribe({
      next: reservas => {
        this.loading = false;
        if (this.selected !== ordem) return;
        this.pedidosXAuxiliares = this.criarEstruturaPedidoX([...aGerar, ...(reservas || [])]);
        this.showLoteModalPedido = true;
      },
      // o interceptor de erro ja mostra a mensagem do backend
      error: () => this.loading = false
    });
  }

  onLotesConfirmados(mapaLotes: Map<string, BatchStock[]>): void {
    if (mapaLotes.size === 0 || !this.selected) return;

    this.loading = true;

    const lotesToSave = Array.from(mapaLotes.entries()).map(([itemCode, lotes]) => ({
      ItemCode: itemCode,
      Batches: lotes.map(lote => ({
        BatchNumber: lote.DistNumber,
        ExpDate: lote.ExpDate,
        InDate: lote.InDate,
        ItemName: lote.ItemName,
        MnfDate: lote.MnfDate,
        Quantity: lote.quantitySelecionadaEditable || lote.Quantity,
        WhsCode: lote.WhsCode
      }))
    }));

    const ordem = this.selected;
    this.ordemCarregamentoService.saveSelectedLotes(ordem.DocEntry, lotesToSave).subscribe({
      next: () => {
        this.alertService.confirm('Nota fiscal confirmada com sucesso!');
        // O backend fecha a ordem so se ficar completa: o status vem dele, nao e presumido.
        this.faturasReservaPendentes = 0; // contagem da importacao ficou velha
        this.recarregarOrdem(ordem, () => { if (this.selected === ordem) this.loadNotas(); });
        this.showLoteModal = false;
      },
      error: (error) => {
        this.alertService.error('Erro ao confirmar nota: ' + (error.error?.message || error.message));
        this.loading = false;
        // a validacao de lotes pode ter falhado depois de gravar algo: confere o estado no backend
        this.recarregarOrdem(ordem, () => { if (this.selected === ordem) this.loadNotas(); });
      }
    });
  }

  onLotesPedidoConfirmados(pedidosX: PedidoX[]): void {
    if (!this.selected || !pedidosX || pedidosX.length === 0) {
      return;
    }

    this.loading = true;
    this.pedidosXAuxiliares = pedidosX;

    const lotesToSave = this.construirPayloadLotesPorItem(pedidosX);
    if (lotesToSave.length === 0) {
      this.alertService.error('Nenhum lote foi selecionado.');
      this.loading = false;
      return;
    }

    const ordem = this.selected;
    this.ordemCarregamentoService.saveSelectedLotes(ordem.DocEntry, lotesToSave).subscribe({
      next: () => {
        this.alertService.confirm('Nota fiscal confirmada com sucesso!');
        // O backend fecha a ordem so se ficar completa: o status vem dele, nao e presumido.
        this.faturasReservaPendentes = 0; // contagem da importacao ficou velha
        this.recarregarOrdem(ordem, () => { if (this.selected === ordem) this.loadNotas(); });
        this.showLoteModalPedido = false;
      },
      error: (error) => {
        this.alertService.error('Erro ao confirmar nota: ' + (error.error?.message || error.message));
        this.loading = false;
        // a validacao de lotes pode ter falhado depois de gravar algo: confere o estado no backend
        this.recarregarOrdem(ordem, () => { if (this.selected === ordem) this.loadNotas(); });
      }
    });
  }

  abrirModalItinerario(): void {
    if (!this.selected || this.selected.pedidosVenda.length === 0) {
      this.alertService.error('Nenhum pedido disponível para gerar itinerário.');
      return;
    }

    this.localidadesMap.clear();

    this.selected.pedidosVenda.forEach(pedido => {
      if (pedido.CardCode && pedido.Name) {
        this.localidadesMap.set(pedido.CardCode, pedido.Name);
      }
    });

    this.showItinerarioModal = true;
  }

  salvarLogistica(): void {
    if (!this.ordemAberta) return;
    // O custo do frete pode ser salvo sozinho; placa e motorista so sao exigidos ao preencher dados do veiculo.
    const veiculo = !!(this.placa?.trim() || this.nomeMotorista?.trim() || this.businessPartner?.CardCode || Number(this.capacidade) > 0);
    if (veiculo ? !this.validateForm() : Number(this.capacidade) < 0) {
      if (!veiculo) this.alertService.error('A capacidade do caminhão não pode ser negativa.');
      return;
    }
    if (Number(this.custoFrete) < 0) {
      this.alertService.error('O custo do frete não pode ser negativo.');
      return;
    }

    this.loading = true;

    const dados = {
      U_placa: this.placa,
      U_motorista: this.nomeMotorista,
      U_capacidadeCaminhao: this.capacidade != null ? String(this.capacidade) : null,
      U_transportadora: this.businessPartner?.CardCode || null,
      U_custoFrete: this.custoFrete ?? null
    };

    const docEntry = this.selected!.DocEntry;
    this.ordemCarregamentoService.atualizarLogistica(docEntry, dados).subscribe({
      next: () => {
        this.alertService.confirm('Dados de logística salvos com sucesso!');
        this.loadHistorico();
        // Trocou de ordem antes da resposta: this.selected e os campos da tela ja sao de outra ordem.
        if (this.selected?.DocEntry === docEntry) {
          this.selected.U_placa = this.placa;
          this.selected.U_motorista = this.nomeMotorista;
          this.selected.U_capacidadeCaminhao = this.capacidade;
          this.selected.U_transportadora = this.businessPartner?.CardCode;
          this.selected.U_custoFrete = dados.U_custoFrete ?? undefined;
        }
      },
      // O ErrorInterceptor ja mostra a mensagem do backend (400 {mensagem} ou {error}); um alerta aqui seria o segundo.
      error: () => this.loading = false,
      complete: () => {
        this.loading = false;
      }
    });
  }

  editarOrdem(): void {
    if (this.selected?.U_Status === 'Fechado' || this.selected?.U_Status === 'Cancelado') {
      this.alertService.error('Não é possível editar uma ordem fechada ou cancelada.');
    } else {
      this.parameterService.removeParam(this.route, 'id');
      this.parameterService.setParam(this.route, 'edit', this.selected!.DocEntry.toString());
    }
  }

  voltar(): void {
    this.back.emit();
  }

  canGenerateNotaFiscal(): boolean {
    return this.hasRequiredPlate() && this.hasRequiredDriver() && this.hasRequiredTruckWeight();
  }

  private validateForm(): boolean {
    this.formTouched = true;
    if (!this.hasRequiredPlate() || !this.hasRequiredDriver()) {
      this.alertService.error('A placa do veículo e o nome do motorista são obrigatórios.');
      return false;
    }
    if (Number(this.capacidade) < 0) {
      this.alertService.error('A capacidade do caminhão não pode ser negativa.');
      return false;
    }
    return true;
  }

  private validateNotaFiscalLogistics(): boolean {
    this.formTouched = true;

    if (!this.hasRequiredPlate() || !this.hasRequiredDriver() || !this.hasRequiredTruckWeight()) {
      this.alertService.error('Para gerar a nota fiscal, preencha placa, nome do motorista e peso do caminhão.');
      return false;
    }

    return true;
  }

  private hasRequiredPlate(): boolean {
    return this.placa.trim().length > 0;
  }

  private hasRequiredDriver(): boolean {
    return this.nomeMotorista.trim().length > 0;
  }

  private hasRequiredTruckWeight(): boolean {
    return this.totalPesoPedidos > 0;
  }

  private syncPedidosState(pedidos: any[]): void {
    if (!this.selected) {
      return;
    }

    this.selected.pedidosVenda = pedidos.map(pedido => Object.assign(new LinhaOrdem(), pedido));
    this.selected.pedidosVendaCarregados = true;
    this.pesoCaminhao = this.totalPesoPedidos || null;
    this.agruparItensParaLote(pedidos);
    this.pedidosXAuxiliares = this.criarEstruturaPedidoX(pedidos);
  }

  // Ordem com nota emitida esta faturada, mesmo que o status no SAP nao tenha virado Fechado.
  get ordemAberta(): boolean {
    return this.selected?.U_Status === 'Aberto' && !this.notas?.length;
  }

  get totalDocumentos(): number {
    return new Set((this.selected?.pedidosVenda || []).map(chaveEntrada)).size;
  }

  get totalFrete(): number {
    return (this.selected?.pedidosVenda || []).reduce((acc, pedido) => acc + Number(pedido.DistribSum || 0), 0);
  }

  get totalPesoPedidos(): number {
    return (this.selected?.pedidosVenda || []).reduce((acc, pedido) =>
      acc + Number(pedido.Weight1 || 0), 0
    );
  }

  get totalItensPedidos(): number {
    return (this.selected?.pedidosVenda || []).reduce((acc, pedido) =>
      acc + Number(pedido.Quantity || 0), 0
    );
  }

  formatPesoPedidos(): string {
    return this.totalPesoPedidos.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  formatDecimal(value: number | string | null | undefined): string {
    return (Number(value) || 0).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  get transportadoraNome(): string {
    return this.businessPartner?.CardName || 'N/A';
  }

  private normalizePedidosResponse(response: any): any[] {
    if (!response) {
      return [];
    }

    if (Array.isArray(response?.content)) {
      return response.content.map((pedido) => Object.assign(new DocumentList(), pedido));
    }

    if (Array.isArray(response)) {
      return response.map((pedido) => Object.assign(new DocumentList(), pedido));
    }

    return [Object.assign(new DocumentList(), response)];
  }

  private atualizarStatusParaFechado(depois?: () => void): void {
    // A resposta pode chegar depois de o usuario trocar de ordem: atualiza a ordem da requisicao.
    const ordem = this.selected!;
    this.loading = true;
    // Sucesso ou recusa (400 com as pendencias, mostrado pelo interceptor): o status final e o do backend.
    const fim = () => this.recarregarOrdem(ordem, () => {
      if (this.selected === ordem) { this.loading = false; depois?.(); }
    });
    this.ordemCarregamentoService.atualizarStatus(ordem.DocEntry, { U_Status: 'Fechado' }).subscribe({ next: fim, error: fim });
  }

  private criarEstruturaPedidoX(pedidos: any[]): PedidoX[] {
    const pedidosPorDocEntry = new Map<string, PedidoX>();

    pedidos.forEach((pedido, index) => {
      const docEntry = Number(pedido.DocEntry) || 0;
      // pedido e fatura de reserva podem ter o mesmo DocEntry
      const chavePedido = docEntry ? chaveEntrada(pedido) : `${index + 1}`;
      const pedidoId = chavePedido;

      if (!pedidosPorDocEntry.has(chavePedido)) {
        pedidosPorDocEntry.set(chavePedido, {
          pedidoId,
          docEntry: docEntry,
          baseType: isFaturaReserva(pedido) ? FATURA_RESERVA : undefined,
          docNum: Number(pedido.DocNum) || docEntry,
          cardCode: pedido.CardCode || '',
          cardName: pedido.CardName || '',
          itens: []
        });
      }

      const itemId = `${pedidoId}-${pedido.ItemCode || ''}-${pedido.BaseLine ?? index}`;

      pedidosPorDocEntry.get(chavePedido)!.itens.push({
        itemId,
        itemCode: pedido.ItemCode || '',
        baseLine: pedido.BaseLine,
        descricao: pedido.Dscription || pedido.ItemDescription || '',
        quantidade: Number(pedido.Quantity) || 0,
        deposito: pedido.DflWhs || pedido.WarehouseCode || '',
        lotesSelecionados: []
      });
    });

    return Array.from(pedidosPorDocEntry.values());
  }

  private construirPayloadLotesPorItem(pedidosX: PedidoX[]): any[] {
    const resultado: any[] = [];

    pedidosX.forEach(pedido => {
      pedido.itens.forEach(item => {
        if (item.lotesSelecionados.length === 0) return;

        resultado.push({
          DocEntry: pedido.docEntry,
          BaseType: pedido.baseType,
          BaseLine: item.baseLine,
          ItemCode: item.itemCode,
          Batches: item.lotesSelecionados.map(lote => ({
            BatchNumber: lote.DistNumber,
            ExpDate: lote.ExpDate,
            InDate: lote.InDate,
            ItemName: lote.ItemName,
            MnfDate: lote.MnfDate,
            Quantity: Number(lote.quantitySelecionadaEditable ?? lote.Quantity) || 0,
            WhsCode: lote.WhsCode
          }))
        });
      });
    });

    return resultado;
  }
}
