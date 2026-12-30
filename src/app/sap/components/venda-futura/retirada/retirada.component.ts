
import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';
import { Column } from '../../../../shared/components/table/column.model';
import { DownPaymentService } from '../../../service/DownPaymentService';

import * as $ from 'jquery';
import { Subscription } from 'rxjs';
import { AlertService } from '../../../../shared/service/alert.service';
import { Option } from '../../../model/form/option';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { ItemRetirada } from '../../../model/venda/item-retirada';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { BPAddress } from '../../../model/business-partner/business-partner';
import { chaveGuardada, guardadasCom, usuarioDoToken, venceu } from '../../../../core/guardados-por-usuario';
import { envioIncerto, mensagemErroVendaFutura, semSessao, textoDoServidor } from '../mensagem-erro';
import { DevolucaoEntregaComponent } from '../devolucao-entrega/devolucao-entrega.component';

interface RascunhoRetirada { itens: Array<ItemRetirada>; dtEntrega?: any; endereco: string | null; em: number; }

/** Copia do que foi enviado, com a chave: nunca muda depois do envio. */
interface EnvioRetirada extends RascunhoRetirada { chave: string; assinatura: string; incerto: true; }

@Component({
    selector: 'app-venda-futura-retirada',
    templateUrl: './retirada.component.html',
    styleUrls: ['./retirada.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class RetiradaComponent implements OnInit, OnDestroy {
  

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
  private decisao: Promise<boolean> | undefined;
  /** Pergunta e fecha; false mantem os dados. O dialogo e a rota podem perguntar juntos: uma pergunta so, mesma resposta. */
  descartar(): Promise<boolean> {
    if (this.loadingSalvar) return Promise.resolve(false);
    return this.decisao ??= this.perguntarDescarte().finally(() => (this.decisao = undefined));
  }

  private async perguntarDescarte(): Promise<boolean> {
    const mostrada = this.mostrada;
    const incerta = [mostrada ? 'Ainda não se sabe se esta retirada foi criada: confira as cotações do contrato antes de descartar.'
      : 'Só os dados que estão na tela serão descartados.', this.avisoOutras].filter(Boolean).join(' ');
    if (this.resultadoIncerto && this.guardarTudo()) {
      // manter e o caminho seguro: fica com o foco, e fechar a pergunta nao escolhe nada
      const escolha = await this.alertService.escolher(`${incerta} Se fechar e manter, os dados voltam ao abrir a retirada, por até 24 horas.`,
        'Descartar', 'Fechar e manter', 'Resultado não confirmado');
      if (escolha.isDenied && !this.loadingSalvar) { this.fecharSemSalvar.emit(); return true; }
      if (!escolha.isConfirmed) return false;
    } else if (this.temRascunho || this.resultadoIncerto) {
      const pergunta = 'Descartar os dados desta retirada?';
      if (!(await this.alertService.confirm(this.resultadoIncerto ? `${incerta} ${pergunta}` : pergunta)).isConfirmed) return false;
    }
    if (this.loadingSalvar) return false;
    if (mostrada) {
      this.apagar(this.nomeDoEnvio(mostrada));
      this.enviadas = this.enviadas.filter(it => it !== mostrada);
    }
    this.limparFormulario(); this.fecharSemSalvar.emit();
    return true;
  }

  /** A ultima tentativa: repetir os mesmos dados reusa a chave, e o servidor devolve a cotacao ja criada em vez de criar outra. */
  private envio: EnvioRetirada | null = null;
  /** Os envios que podem ter criado a cotacao. Cada um fica como foi enviado, com a chave, ate criar, descartar ou vencer. */
  private enviadas: EnvioRetirada[] = [];
  get resultadoIncerto(): boolean { return this.enviadas.length > 0; }
  /** O formulario ja nao e o que foi enviado: criar agora faz outra retirada. */
  get diferenteDoEnviado(): boolean { return this.resultadoIncerto && !this.jaEnviado(this.assinatura()); }

  /** O envio que esta na tela. Com um so, a edicao e dele; com varios, uma edicao nao diz de qual, e descarta-la nao apaga nenhum. */
  get mostrada(): EnvioRetirada | undefined {
    return this.jaEnviado(this.assinatura()) ?? (this.enviadas.length === 1 ? this.enviadas[0] : undefined);
  }
  /** Os outros envios sem confirmacao do contrato: descartar o da tela nao mexe neles. */
  get avisoOutras(): string {
    const outras = this.enviadas.length - (this.mostrada ? 1 : 0);
    return outras ? `Há ${this.mostrada ? 'mais ' : ''}${outras} ${outras === 1 ? 'retirada' : 'retiradas'} sem confirmação neste contrato.` : '';
  }

  private readonly dono = usuarioDoToken();
  private get nomeDosEnvios(): string { return `retirada:${this.vendaFutura.DocEntry}:`; }
  private nomeDoEnvio(envio: EnvioRetirada): string { return this.nomeDosEnvios + envio.chave; }
  private get nomeDoRascunho(): string { return `retirada-rascunho:${this.vendaFutura.DocEntry}:`; }

  private gravar(nome: string, valor: RascunhoRetirada): boolean {
    try { localStorage.setItem(chaveGuardada(this.dono, nome), JSON.stringify(valor)); return true; } catch { return false; }
  }

  private apagar(nome: string): void {
    try { localStorage.removeItem(chaveGuardada(this.dono, nome)); } catch { /* sem armazenamento: nada a limpar */ }
  }

  private assinatura(): string { return JSON.stringify([this.itensRetirados, this.dtEntrega, this.enderecoEntrega?.AddressName]); }

  private jaEnviado(assinatura: string): EnvioRetirada | undefined { return this.enviadas.find(it => it.assinatura === assinatura); }

  /** Copia, para que editar o formulario nao mude o que esta guardado. */
  private conteudo(): RascunhoRetirada {
    return { itens: JSON.parse(JSON.stringify(this.itensRetirados)), dtEntrega: this.dtEntrega, endereco: this.enderecoEntrega?.AddressName ?? null, em: Date.now() };
  }

  /** O que o formulario tem de diferente dos envios vai para uma entrada propria; false = nao ficou guardado. */
  private guardarRascunho(): boolean {
    if (this.itensRetirados.length && !this.jaEnviado(this.assinatura())) return this.gravar(this.nomeDoRascunho, this.conteudo());
    this.apagar(this.nomeDoRascunho);
    return true;
  }

  /** Os envios sem confirmacao, como foram enviados, e o que mudou depois; false = algo nao ficou guardado. */
  private guardarTudo(): boolean {
    return this.enviadas.every(it => venceu(it.em) || this.gravar(this.nomeDoEnvio(it), it)) && this.guardarRascunho();
  }

  /** Ao abrir a retirada: traz de volta o que o usuario estava montando ou, sem isso, o envio que ficou sem confirmacao. */
  restaurar(): void {
    if (this.loadingSalvar) return;
    const lidas = guardadasCom<EnvioRetirada>(this.dono, this.nomeDosEnvios).map(it => it.valor)
      .filter(it => it.itens?.length && !this.enviadas.some(e => e.chave === it.chave));
    this.enviadas = [...this.enviadas, ...lidas].filter(it => !venceu(it.em)).sort((a, b) => a.em - b.em);
    if (this.temRascunho) return;
    const rascunho = guardadasCom<RascunhoRetirada>(this.dono, this.nomeDoRascunho).map(it => it.valor).find(it => it.itens?.length && !venceu(it.em));
    if (rascunho) this.preencher(rascunho);
    else this.voltarAoEnviado();
  }

  /** Repoe os itens e o endereco como foram enviados: so assim a repeticao leva a mesma chave. */
  voltarAoEnviado(): void { if (this.enviadas.length) this.preencher(this.enviadas[0]); }

  private preencher(dados: RascunhoRetirada): void {
    this.clearForm();
    this.itensRetirados = dados.itens.map(it => Object.assign(Object.create(ItemRetirada.prototype), it));
    this.dtEntrega = dados.dtEntrega ?? undefined;
    this.enderecoEntrega = dados.endereco == null ? null : this.enderecoPorNome(dados.endereco) ?? new BPAddress(dados.endereco);
    this.manterEndereco = true;
  }

  /**
   * Sair da tela. O envio incerto ja esta guardado como foi enviado e nao precisa de pergunta; so o que mudou depois e gravado, a
   * parte. `semSessao`: a ida ao login nao pode esperar resposta, entao guarda o que der e sai.
   */
  podeSair(semSessao: boolean): boolean | Promise<boolean> {
    if (semSessao) { if (!this.loadingSalvar) this.guardarRascunho(); return true; }
    if (this.resultadoIncerto && !this.loadingSalvar && this.guardarTudo()) return true;
    return this.descartar();
  }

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
  /** Por que a leitura falhou: nao quer dizer que o cliente nao tenha endereco. */
  erroEnderecos: string | null = null;
  /** Quem nao pode retirar neste contrato nao ganha nada tentando de novo. */
  semAcessoEnderecos = false;
  private enderecoPadrao: BPAddress | null = null;
  private leituraEnderecos: Subscription | undefined;
  /** O endereco faz parte do envio guardado: a lista que chega depois nao pode troca-lo pelo padrao. */
  private manterEndereco = false;

  constructor(
    private alertService: AlertService,
    private service : VendaFuturaService){

  }

  ngOnInit(): void {
    this.carregaEnderecos()
  }

  /** A pergunta aberta nao pode ficar na tela depois de sair do contrato. */
  ngOnDestroy(): void {
    this.leituraEnderecos?.unsubscribe();
    if (this.decisao || this.confirmando) this.alertService.fechar();
  }

  /** Enderecos de ENTREGA do cliente do contrato; o servidor marca o padrao com a mesma regra da minuta. */
  carregaEnderecos(){
    const docEntry = this.vendaFutura?.DocEntry
    if(docEntry == null)
      return
    this.leituraEnderecos?.unsubscribe()
    this.carregandoEnderecos = true
    this.erroEnderecos = null
    this.semAcessoEnderecos = false
    this.leituraEnderecos = this.service.enderecosEntrega(docEntry).subscribe({
      next : lista => {
        const enderecos = lista.map(({ padrao, ...dados }) => ({ padrao, endereco: Object.assign(new BPAddress(null), dados) }))
        this.enderecoPadrao = enderecos.find(it => it.padrao)?.endereco ?? null
        this.enderecosEntrega = enderecos.map(({ endereco }) => new Option(endereco as any, endereco.toString()))
        this.enderecoEntrega = this.manterEndereco
          ? this.enderecoPorNome(this.enderecoEntrega?.AddressName) ?? this.enderecoEntrega
          : this.enderecoPadrao
        this.carregandoEnderecos = false
      },
      error : e => {
        this.carregandoEnderecos = false
        this.semAcessoEnderecos = e?.status === 403
        this.erroEnderecos = this.semAcessoEnderecos
          ? mensagemErroVendaFutura(e, 'Você não tem permissão para criar retirada neste contrato.')
          : 'Não foi possível carregar os endereços do cliente. Sem escolher um, a retirada usa o endereço padrão.'
      }
    })
  }

  private get enderecos(): Array<BPAddress> { return this.enderecosEntrega.map(it => it.value as unknown as BPAddress) }

  private enderecoPorNome(nome: string | undefined): BPAddress | undefined { return this.enderecos.find(it => it.AddressName === nome) }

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
    // sem esperar a lista, a retirada iria sem o endereco que a tela escolheria
    if (this.loadingSalvar || this.confirmando || this.carregandoEnderecos || !this.itensRetirados.length) return;
    const assinatura = this.assinatura();
    if (this.enviadas.some(it => venceu(it.em))) {
      // aba aberta alem do prazo: o servidor ja esqueceu a chave, e repetir criaria outra
      this.enviadas.filter(it => venceu(it.em)).forEach(it => this.apagar(this.nomeDoEnvio(it)));
      this.enviadas = this.enviadas.filter(it => !venceu(it.em)); this.envio = null;
      this.alertService.atencao('A retirada enviada antes não foi confirmada e já não pode ser repetida. Verifique as cotações deste contrato antes de criar de novo.', 'Resultado não confirmado');
      return;
    }
    const outra = this.diferenteDoEnviado ? 'A retirada enviada antes ainda não foi confirmada. Os dados mudaram: esta será OUTRA retirada.\n' : '';
    this.confirmando = true;
    const linhas = this.itensRetirados.map(item => {
      const original = this.vendaFutura.AR_CF_LINHACollection.find(l => l.LineId === item.LineId);
      return `${this.vendaFutura.descricaoDoItem(item)}: ${item.quantidade} (saldo restante: ${original?.sobra(original.saldoRetiradaItem, this.itensRetirados) ?? 0})`;
    });
    let resposta;
    try { resposta = await this.alertService.confirm(`${outra}Criar pedido de retirada?\n${linhas.join('\n')}\n${this.vendaFutura.autorizacoesDesconhecidas ? this.avisoAutorizacoes + '\n' : ''}Endereço: ${this.enderecoEntrega?.AddressName ?? 'padrão do cliente'}`); }
    finally { this.confirmando = false; }
    if (!resposta.isConfirmed || this.loadingSalvar) return;
    if (assinatura !== this.assinatura()) {
      this.alertService.info('Os dados mudaram durante a confirmação. Revise e confirme novamente.'); return;
    }
    this.loadingSalvar = true
    const itens = this.itensRetirados
    const pedidoRetirada = this.vendaFutura.getPedidoRetirada(itens, this.dtEntrega, this.enderecoEntrega?.AddressName)
    const envio = this.jaEnviado(assinatura) ?? (this.envio?.assinatura === assinatura && !venceu(this.envio.em) ? this.envio
      : { ...this.conteudo(), chave: DevolucaoEntregaComponent.novaChave(), assinatura, incerto: true as const })
    this.envio = envio
    pedidoRetirada.chave = envio.chave
    // antes de enviar: se a pagina fechar no meio, ninguem sabe se a cotacao foi criada
    this.gravar(this.nomeDoEnvio(envio), envio)
    this.service.retirar(pedidoRetirada).subscribe({
      next : resposta => {
        this.loadingSalvar = false
        // ja aqui: a tela continua viva com o modal fechado, e o que ficasse seria reenviado ao reabrir
        this.enviadas = this.enviadas.filter(it => it !== envio)
        this.apagar(this.nomeDoEnvio(envio))
        this.limparFormulario()
        // 202 {pendente, motivo}: uma regra de autorizacao segurou a retirada, e nada foi criado ainda
        const aviso = resposta?.pendente
          ? this.alertService.atencao(['A retirada só será criada depois de autorizada.', resposta.motivo].filter(Boolean).join('\n'), 'Aguardando autorização')
          : this.alertService.info("Retirada registrada com sucesso.")
        aviso.then(() => this.fecharERecarregar(itens))
      },
      error : e => {
        this.loadingSalvar = false
        this.tratarErro(e, itens, envio)
      },
    })
  }

  private tratarErro(e: any, itens: Array<ItemRetirada>, envio: EnvioRetirada): void {
    const jaIncerto = this.enviadas.includes(envio);
    if (envioIncerto(e)) {
      if (!jaIncerto) this.enviadas = [...this.enviadas, envio];
      this.apagar(this.nomeDoRascunho); // os itens agora estao no envio
      this.manterEndereco = true;
      this.alertService.atencao('Resultado desconhecido: confira as cotações do contrato antes de repetir.', 'Resultado não confirmado')
        .then(() => this.fecharERecarregar(itens));
      return;
    }
    if (!jaIncerto) this.apagar(this.nomeDoEnvio(envio)); // recusada: nada a repetir
    if (semSessao(e)) { this.guardarRascunho(); return; } // o interceptor leva ao login
    const texto = textoDoServidor(e);
    if (e.status >= 500) {
      this.alertService.error(texto, e.error?.traceId ? `Erro - ${e.error.traceId}` : undefined);
      return;
    }
    this.alertService.error(texto ?? (e.status === 403 ? 'Você não tem permissão para criar retirada neste contrato.' : 'A retirada foi recusada.'),
      // depois de um resultado incerto, a recusa desta tentativa nada diz sobre a anterior
      this.resultadoIncerto ? undefined : 'Retirada não criada');
  }

  private fecharERecarregar(itens: Array<ItemRetirada>): void {
    this.retirados.emit(itens)
    this.eventoRetirou.emit()
  }

  private limparFormulario(): void {
    this.itensRetirados = [];
    this.envio = null;
    this.apagar(this.nomeDoRascunho);
    if (this.manterEndereco) { this.manterEndereco = false; this.enderecoEntrega = this.enderecoPadrao; }
    this.clearForm();
  }

  clearForm(){
    this.selectedItem = null;
    this.quantity = null
    this.selectComponent?.unselect()
  }


}
