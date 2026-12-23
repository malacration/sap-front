
import { AfterViewInit, Component, EventEmitter, Input, OnChanges, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';
import { Column } from '../../../../shared/components/table/column.model';
import { DownPaymentService } from '../../../service/DownPaymentService';

import * as $ from 'jquery';
import { AlertService } from '../../../../shared/service/alert.service';
import { Option } from '../../../model/form/option';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { ItemRetirada } from '../../../model/venda/item-retirada';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { BPAddress } from '../../../model/business-partner/business-partner';
import { textoDoServidor } from '../mensagem-erro';
import { DevolucaoEntregaComponent } from '../devolucao-entrega/devolucao-entrega.component';
import { BusinessPartnerService } from '../../../../modulos/sap-shared/_services/business-partners.service';

@Component({
    selector: 'app-venda-futura-retirada',
    templateUrl: './retirada.component.html',
    styleUrls: ['./retirada.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class RetiradaComponent implements OnInit {
  

  @Input() 
  vendaFutura: VendaFutura = new VendaFutura();

  // O saldo e lido de novo ao abrir a retirada; sem ele a lista de itens fica vazia, e a tela diz por que.
  @Input()
  carregandoSaldo = false

  @Input()
  erroSaldo = false

  @Output()
  recarregarSaldo = new EventEmitter<void>();

  @ViewChild('selectComponent', {static: true}) selectComponent: SelectComponent;

  @Output()
  retirados = new EventEmitter<Array<any>>();
  
  @Output()
  eventoRetirou = new EventEmitter<void>();

  @Output() fecharSemSalvar = new EventEmitter<void>();
  get temRascunho(): boolean { return !!this.selectedItem || this.quantity != null || this.itensRetirados.length > 0; }
  private descartando = false;
  async descartar(): Promise<void> {
    if (this.loadingSalvar || this.descartando) return;
    this.descartando = true;
    let confirmado = true;
    try { if (this.temRascunho) confirmado = (await this.alertService.confirm('Descartar os dados desta retirada?')).isConfirmed; }
    finally { this.descartando = false; }
    if (!confirmado || this.loadingSalvar) return;
    this.esquecerRetirada(); this.fecharSemSalvar.emit();
  }

  /**
   * Identifica o envio destes dados: repetir os mesmos reusa a chave, e o servidor devolve a cotacao ja criada em vez de
   * criar outra. Mudou algo, a chave e nova.
   */
  private envio: { chave: string; assinatura: string } | null = null;
  /** A ultima tentativa pode ter criado a cotacao. Os itens ficam, com a chave, ate criar ou descartar. */
  resultadoIncerto = false;

  loadingSalvar = false
  confirmando = false
  selectedItem: LinhaItem | null = null;
  quantity: number | null = null;
  erroQuantidade: string | null = null;
  itensRetirados: Array<ItemRetirada> = new Array();
  dtEntrega

  //Endereco de entrega da retirada. Pode ser outro endereco do cliente, desde que caia na mesma
  //regiao de frete do contrato - o back recusa se cair em outra, porque o frete foi negociado
  //para aquele destino.
  enderecosEntrega: Array<Option> = new Array();
  enderecoEntrega: BPAddress = null;
  carregandoEnderecos = false;

  constructor(
    private alertService: AlertService,
    private businessPartnerService : BusinessPartnerService,
    private service : VendaFuturaService){

  }

  ngOnInit(): void {
    this.carregaEnderecos()
  }

  /**
   * Enderecos de ENTREGA do cliente do contrato. O default e o primeiro, que era o
   * comportamento antigo - antes a tela nao escolhia nada e o SAP aplicava o endereco padrao.
   */
  private carregaEnderecos(){
    const cardCode = this.vendaFutura?.U_cardCode
    if(!cardCode)
      return
    this.carregandoEnderecos = true
    this.businessPartnerService.get(cardCode).subscribe({
      next : bp => {
        this.enderecosEntrega = bp.getAddressOptions('bo_ShipTo')
        this.enderecoEntrega = (this.enderecosEntrega[0]?.value as unknown as BPAddress) ?? null
        this.carregandoEnderecos = false
      },
      error : () => { this.carregandoEnderecos = false }
    })
  }

  selecionaEndereco($event){
    this.enderecoEntrega = $event
  }

  readonly avisoAutorizacoes = 'Não foi possível conferir as retiradas que aguardam autorização: o saldo pode ser menor.';

  disponivel(linha: LinhaItem | null): number {
    return linha?.maximo(linha.saldoRetiradaItem, this.itensRetirados) ?? 0;
  }

  get filteredItems(): Array<Option> {
    return this.vendaFutura?.AR_CF_LINHACollection?.filter(
      item => (this.disponivel(item) > 0 || item.motivoSemRetirada) && !item.foiEscolhida(this.itensRetirados)
    )?.map(it => it.motivoSemRetirada
      // a aba Produtos mostra este item como disponivel: sumir daqui sem explicar parece erro
      ? new Option(it, `${it.descricaoNaLista} - ${it.motivoSemRetirada}`, true)
      : new Option(it, it.rotuloComMaximo(this.disponivel(it))));
  }

  selecionado($event){
    this.selectedItem = $event
  }

  validateEhAdiciona() {
    const quantidade = Number(this.quantity);
    if (!this.selectedItem || this.quantity == null || !Number.isFinite(quantidade))
      this.erroQuantidade = 'Selecione o produto e informe a quantidade.';
    else if (quantidade <= 0)
      this.erroQuantidade = 'A quantidade deve ser maior que zero.';
    else if (quantidade > this.disponivel(this.selectedItem))
      this.erroQuantidade = this.selectedItem.erroLimiteDaLinha(this.selectedItem.saldoRetiradaItem, this.itensRetirados)
        ?? 'A quantidade supera o saldo disponível do item.';
    else { this.erroQuantidade = null; this.adiciona(); }
  }

  removerItem(index: number) {
    const itemRemovido = this.itensRetirados[index];
    this.itensRetirados.splice(index, 1);
  }


  adiciona() {
    if (this.selectedItem && this.quantity && this.quantity > 0 && this.quantity <= this.disponivel(this.selectedItem)) {
      this.itensRetirados.push(
        new ItemRetirada(
          this.selectedItem.U_itemCode,
          this.quantity,this.selectedItem.U_description,
          this.selectedItem.LineId)
      );
      this.clearForm()
    }
  }

  async salvarPedido(){
    if (this.loadingSalvar || this.confirmando || !this.itensRetirados.length) return;
    const assinatura = JSON.stringify([this.itensRetirados, this.dtEntrega, this.enderecoEntrega?.AddressName]);
    this.confirmando = true;
    const linhas = this.itensRetirados.map(item => {
      const original = this.vendaFutura.AR_CF_LINHACollection.find(l => l.LineId === item.LineId);
      return `${this.vendaFutura.descricaoDoItem(item)}: ${item.quantidade} (saldo restante: ${original?.sobra(original.saldoRetiradaItem, this.itensRetirados) ?? 0})`;
    });
    let resposta;
    try { resposta = await this.alertService.confirm(`Criar pedido de retirada?\n${linhas.join('\n')}\n${this.vendaFutura.autorizacoesDesconhecidas ? this.avisoAutorizacoes + '\n' : ''}Endereço: ${this.enderecoEntrega?.AddressName ?? 'padrão do cliente'}`); }
    finally { this.confirmando = false; }
    if (!resposta.isConfirmed || this.loadingSalvar) return;
    if (assinatura !== JSON.stringify([this.itensRetirados, this.dtEntrega, this.enderecoEntrega?.AddressName])) {
      this.alertService.info('Os dados mudaram durante a confirmação. Revise e confirme novamente.'); return;
    }
    this.loadingSalvar = true
    const itens = this.itensRetirados
    const pedidoRetirada = this.vendaFutura.getPedidoRetirada(itens, this.dtEntrega, this.enderecoEntrega?.AddressName)
    if (this.envio?.assinatura !== assinatura) this.envio = { chave: DevolucaoEntregaComponent.novaChave(), assinatura };
    pedidoRetirada.chave = this.envio.chave
    this.service.retirar(pedidoRetirada).subscribe({
      next : () => {
        this.loadingSalvar = false
        // ja aqui: a tela continua viva com o modal fechado, e o que ficasse seria reenviado ao reabrir
        this.esquecerRetirada()
        this.alertService.info("Retirada registrada com sucesso.").then(() => this.fecharERecarregar(itens))
      },
      error : e => {
        this.loadingSalvar = false
        this.tratarErro(e, itens)
      },
    })
  }

  private tratarErro(e: any, itens: Array<ItemRetirada>): void {
    if (RetiradaComponent.resultadoDesconhecido(e)) {
      this.resultadoIncerto = true;
      this.alertService.atencao('Resultado desconhecido: confira as cotações do contrato antes de repetir.', 'Resultado não confirmado')
        .then(() => this.fecharERecarregar(itens));
      return;
    }
    const texto = textoDoServidor(e);
    if (e.status >= 500) {
      this.alertService.error(texto, e.error?.traceId ? `Erro - ${e.error.traceId}` : undefined);
      return;
    }
    this.alertService.atencao(texto ?? (e.status === 401 ? 'Sua sessão expirou. Entre de novo para criar a retirada.'
      : e.status === 403 ? 'Você não tem permissão para criar retirada neste contrato.' : 'A retirada foi recusada.'),
      // depois de um resultado incerto, a recusa desta tentativa nada diz sobre a anterior
      this.resultadoIncerto ? undefined : 'Retirada não criada');
  }

  /**
   * Sem resposta do servidor (queda, limite do proxy) a cotacao pode ter sido criada. Um 500 com texto e mostrado como erro:
   * e assim que chega a recusa do proprio SAP.
   */
  static resultadoDesconhecido(e: any): boolean {
    const codigo = e?.error?.codigo;
    if (codigo === 'NADA_GRAVADO') return false;
    const status = e?.status;
    return codigo === 'RESULTADO_INCERTO' || codigo === 'RESULTADO_DESCONHECIDO' || !status || status === 502 || status === 504 ||
      (status >= 500 && !e?.error?.mensagem);
  }

  private fecharERecarregar(itens: Array<ItemRetirada>): void {
    this.retirados.emit(itens)
    this.eventoRetirou.emit()
  }

  private esquecerRetirada(): void {
    this.itensRetirados = [];
    this.envio = null;
    this.resultadoIncerto = false;
    this.clearForm();
  }

  clearForm(){
    this.selectedItem = null;
    this.quantity = null
    this.selectComponent?.unselect()
  }


}
