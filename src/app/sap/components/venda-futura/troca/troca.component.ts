
import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { LinhaItem, VendaFutura } from '../../../model/venda/venda-futura';

import { AlertService } from '../../../../shared/service/alert.service';
import { Option } from '../../../model/form/option';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { Item } from '../../../model/item';
import { PedidoTroca } from '../../../model/venda/pedido-troca';
import { ItemRetirada } from '../../../model/venda/item-retirada';
import { SelectComponent } from '../../../../shared/components/select/select.component';
import { CondicaoPagamento, CondicaoPagamentoService } from '../../../service/condicao-pagamento.service';
import { Observable, Subject, Subscription, forkJoin, of, timer } from 'rxjs';
import { catchError, finalize, map, shareReplay, switchMap, tap } from 'rxjs/operators';
import { TrocaContratoService } from '../../../service/troca-contrato.service';
import { emAndamento } from '../../../service/aguardar-operacao';
import { mensagemErroVendaFutura, semSessao, textoDoServidor } from '../mensagem-erro';
import { DESCRICAO_BASE_FRETE, DESCRICAO_LIBERACAO, LiberacaoEmitida, ParteFrete, PreviaTroca, RegraLiberacao } from '../../../model/venda/previa-troca';

export type ModoTroca = 'TROCA' | 'REMOCAO' | 'INCLUSAO'

interface TextosTroca {
  resultado : string
  confirmar : string
  sucesso : string
}

//"remover", nao "retirar": retirada, na venda futura, e a entrega da mercadoria
const TEXTOS_TROCA : Record<ModoTroca, TextosTroca> = {
  TROCA: { resultado: 'Resultado da troca', confirmar: 'Confirmar troca dos produtos', sucesso: 'Troca realizada com sucesso.' },
  REMOCAO: { resultado: 'Resultado da remoção', confirmar: 'Confirmar remoção dos produtos', sucesso: 'Produtos removidos do contrato.' },
  INCLUSAO: { resultado: 'Resultado da inclusão', confirmar: 'Confirmar inclusão dos produtos', sucesso: 'Produtos incluídos no contrato.' },
}

@Component({
    selector: 'app-venda-futura-troca',
    templateUrl: './troca.component.html',
    styleUrls: ['./troca.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class TrocaComponent implements OnInit, OnDestroy {
  

  @Input() 
  vendaFutura: VendaFutura = new VendaFutura();

  // O saldo e lido de novo ao abrir a troca; sem ele a lista de produtos a remover fica vazia, e a tela diz por que.
  @Input()
  carregandoSaldo = false

  @Input()
  erroSaldo = false

  @Output()
  recarregarSaldo = new EventEmitter<void>();

  branchId : number

  @ViewChild('selectComponent', {static: true}) selectComponent: SelectComponent;

  @Output()
  closeModal = new EventEmitter<any>();

  @Output()
  eventoTrocou = new EventEmitter<any>();

  loadingSalvar = false
  selectedItem: LinhaItem | null = null;
  quantity: number | null = null;
  itensRetirados: Array<ItemRetirada> = new Array();
  dtEntrega
  itensNovos : Array<Item> = new Array()

  //Condicao de pagamento do contrato aplicada aos produtos novos (ver aplicaCondicaoDoContrato).
  //pendenciasCondicao bloqueia a confirmacao: produto sem a condicao na tabela dele sairia sem
  //desconto, e o back recusaria a troca do mesmo jeito.
  carregandoCondicao = false
  pendenciasCondicao : Array<string> = []
  nomeCondicao : string = null
  private condicaoSeq = 0
  //Contrato antigo nao guarda a condicao: vem da previa (a do pedido original) e o back grava junto com a troca.
  private condicaoDoPedido : number | null = null
  private buscaCondicao : Observable<number> | null = null
  private condicaoSub : Subscription | null = null
  condicaoDemorou = false
  private prazosPorTabela = new Map<string, Observable<Array<CondicaoPagamento>>>()

  //Previa (POST troca/previa): mesma regra do POST troca, sem gravar. O botao de confirmar so
  //libera com a previa em dia, sem erro e sem liberacao faltando.
  previa : PreviaTroca | null = null
  carregandoPrevia = false
  previaDesatualizada = false
  /** O SAP nao respondeu a tempo: a mesma previa pode ser pedida de novo. */
  previaDemorou = false
  erroPrevia : string | null = null
  private previaPedida = new Subject<void>()
  private previaSub : Subscription | null = null
  //Sobe a cada mudanca: resposta pedida antes da ultima mudanca e descartada, senao ela marcaria a
  //previa como em dia (e liberaria o confirmar) com os itens antigos durante o debounce.
  private versaoPedido = 0
  //A gravacao recalculou e o resultado nao bateu com a previa confirmada: a tela mostra a previa nova
  //e pede outra confirmacao. Some na proxima mudanca.
  previaMudouNaConfirmacao = false

  //Liberacoes por codigo: o liberador gera o codigo para o contrato, o vendedor digita aqui e o
  //back devolve um nonce de uso unico, que vai na previa e na troca.
  liberacoes = new Map<RegraLiberacao, LiberacaoEmitida>()
  codigos : Partial<Record<RegraLiberacao, string>> = {}
  solicitando = new Set<RegraLiberacao>()
  validando = new Set<RegraLiberacao>()

  freteManualAtivo = false
  freteManualPorUnidade : number | null = null

  readonly descricaoLiberacao = DESCRICAO_LIBERACAO
  readonly descricaoBase = DESCRICAO_BASE_FRETE

  constructor(
    private alertService: AlertService,
    private service : VendaFuturaService,
    private condicaoPagamentoService : CondicaoPagamentoService,
    private trocaService : TrocaContratoService){
  }

  ngOnInit(): void {
    this.branchId = this.vendaFutura.U_filial
    this.previaSub = this.previaPedida.pipe(
      // uma mudanca cancela na hora a previa anterior, que pode estar repetindo; a nova espera a digitacao parar
      switchMap(() => timer(400).pipe(switchMap(() => this.carregarPrevia())))
    ).subscribe()
  }

  ngOnDestroy(): void {
    this.previaSub?.unsubscribe()
    this.condicaoSub?.unsubscribe()
    // a pergunta aberta nao pode ficar na tela depois de sair do contrato
    if (this.decisao || this.confirmando) this.alertService.fechar()
  }

  get temAlteracao() : boolean {
    return this.modo != null
  }

  /** A troca pode so remover, so incluir ou os dois. Nulo = nada informado ainda. */
  get modo() : ModoTroca | null {
    const remove = this.itensRetirados.length > 0
    const inclui = (this.itensNovos?.length ?? 0) > 0
    if(remove && inclui) return 'TROCA'
    if(remove) return 'REMOCAO'
    return inclui ? 'INCLUSAO' : null
  }

  get textos() : TextosTroca {
    return TEXTOS_TROCA[this.modo ?? 'TROCA']
  }

  /**
   * Contrato abaixo do minimo de entrega depois da troca (decisao P1 do supervisor, pendente de avaliacao
   * do usuario): a troca segue permitida e a quantidade incluida usa o frete por unidade do contrato.
   * Nulo quando nao se aplica. O mesmo texto aparece junto do frete e no dialogo de confirmacao.
   */
  get avisoAbaixoMinimo() : string | null {
    const p = this.previa
    const parte = p?.freteAdicionado
    if(!p || this.retirada || parte?.base != 'CONTRATO_ABAIXO_MINIMO')
      return null
    const minimo = parte.tabela?.minimoEntrega
    const porUnidade = Number(parte.porUnidade).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 })
    return `Abaixo do mínimo de entrega: depois desta operação o contrato fica com ${p.quantidadeNova} un`
      + (minimo != null ? `, abaixo do mínimo de ${minimo} un da região` : ', abaixo do mínimo de entrega da região')
      + `. O frete da quantidade incluída usa o frete por unidade do contrato (${porUnidade}/un), não a tabela.`
  }

  /** Avisos do back, sem o de abaixo do minimo (que a tela mostra em destaque junto do frete). */
  get avisosGerais() : string[] {
    const avisos = this.previa?.avisos ?? []
    return this.avisoAbaixoMinimo ? avisos.filter(a => !/abaixo do m[ií]nimo de entrega/i.test(a)) : avisos
  }

  /** Regiao e localidade do frete, com o papel delas no calculo. Nulo em retirada ou sem dado. */
  get descricaoLocalFrete() : string | null {
    const l = this.previa?.localFrete
    if(!l || (l.regiao == null && l.localidade == null))
      return null
    const nome = (codigo : string | number | null, nome : string | null) =>
      codigo == null ? 'não identificada' : nome ? `${codigo} - ${nome}` : `${codigo}`
    const regiao = nome(l.regiao, l.regiaoNome)
    const localidade = nome(l.localidade, l.localidadeNome)
    return l.usadoNaTabela
      ? `Região ${regiao}, localidade ${localidade} (usadas na tabela de frete da quantidade adicionada).`
      : `Localidade do contrato ${localidade}, região vigente ${regiao} (referência: este frete não consulta a tabela).`
  }

  /** Complemento (cliente paga a mais) ou credito (abate do contrato), com o valor sem sinal. */
  get resultadoFinanceiro() : { rotulo : string, valor : number, classe : string } | null {
    if(!this.previa)
      return null
    const diferenca = Number(this.previa.diferencaTotal)
    if(diferenca > 0) return { rotulo: 'Complemento a cobrar do cliente', valor: diferenca, classe: 'text-success' }
    if(diferenca < 0) return { rotulo: 'Crédito do cliente (reduz o contrato)', valor: -diferenca, classe: 'text-danger' }
    return { rotulo: 'Sem diferença de valor', valor: 0, classe: '' }
  }

  /** Marca a previa como velha e pede outra (com debounce: a quantidade muda por tecla). */
  agendarPrevia(){
    this.versaoPedido++
    this.previaMudouNaConfirmacao = false
    this.previaDesatualizada = true
    this.previaDemorou = false
    if(!this.temAlteracao){
      this.previa = null
      this.erroPrevia = null
      this.previaDesatualizada = false
      this.carregandoPrevia = false
    }
    // sem alteracao nada e calculado, mas a previa anterior precisa parar
    this.previaPedida.next()
  }

  montarPedido() : PedidoTroca {
    return new PedidoTroca(
      this.vendaFutura.DocEntry, this.itensRetirados,
      (this.itensNovos ?? []).map(it => it.getDocumentsLines(-1)),
      [...this.liberacoes.values()].map(it => it.nonce),
      this.freteManualAtivo ? this.freteManualPorUnidade : null)
  }

  carregarPrevia() : Observable<PreviaTroca | null> {
    if(!this.temAlteracao || this.carregandoCondicao || this.pendenciasNovos()){
      this.carregandoPrevia = false
      return of(null)
    }
    this.carregandoPrevia = true
    const versao = this.versaoPedido
    return this.trocaService.previa(this.montarPedido()).pipe(
      tap(previa => {
        if(versao != this.versaoPedido)
          return
        this.previa = previa
        this.erroPrevia = null
        this.previaDemorou = false
        this.previaDesatualizada = false
        this.carregandoPrevia = false
      }),
      catchError(e => {
        if(versao != this.versaoPedido)
          return of(null)
        this.previa = null
        this.erroPrevia = mensagemErroVendaFutura(e, 'Não foi possível calcular a troca. Revise os itens e tente novamente.');
        this.previaDemorou = emAndamento(e)
        this.previaDesatualizada = false
        this.carregandoPrevia = false
        return of(null)
      })
    )
  }

  private pendenciasNovos() : boolean {
    return (this.itensNovos?.length ?? 0) > 0 && this.pendenciasCondicao.length > 0
  }

  get retirada() : boolean {
    return this.previa?.tipoFrete == 'RETIRADA'
  }

  /** Ja ligado continua na tela mesmo sem quantidade a mais: o back recusa o frete digitado, e so ali da para desligar. */
  get podeDigitarFrete() : boolean {
    return this.previa?.tipoFrete == 'ENTREGA' && (this.freteManualAtivo || this.previa.quantidadeAdicionada > this.previa.quantidadeRemovida)
  }

  changeFreteManual(){
    if(!this.freteManualAtivo)
      this.freteManualPorUnidade = null
    this.agendarPrevia()
  }

  baseFrete(parte : ParteFrete | null) : string {
    return parte ? this.descricaoBase[parte.base] : ''
  }

  get regrasPendentes() : Array<RegraLiberacao> {
    return this.previa?.liberacoesNecessarias ?? []
  }

  /** Com erro na previa um codigo nao resolve; a liberacao ja usada continua visivel para poder ser trocada. */
  get regrasVisiveis() : Array<RegraLiberacao> {
    return this.previa?.erros?.length ? this.regrasPendentes.filter(it => this.liberacoes.has(it)) : this.regrasPendentes
  }

  /** O erro da previa ja aparece no resultado: nao repete ao lado do botao. */
  get motivoAoLadoDoBotao() : string | null {
    const jaMostrado = this.condicaoOk && !this.carregandoPrevia && !this.previaDesatualizada
      && (!!this.erroPrevia || !!this.previa?.erros?.length)
    return this.podeConfirmar || jaMostrado ? null : this.motivoBloqueio
  }

  liberado(regra : RegraLiberacao) : boolean {
    return this.liberacoes.has(regra) && !(this.previa?.liberacoesFaltantes ?? []).includes(regra)
  }

  solicitarCodigo(regra : RegraLiberacao){
    if(this.solicitando.has(regra))
      return
    this.solicitando.add(regra)
    this.trocaService.solicitarLiberacao(this.vendaFutura.DocEntry, regra, this.detalheSolicitacao(regra)).subscribe({
      next: () => {
        this.solicitando.delete(regra)
        this.alertService.info('Pedido de liberação enviado. Quando o liberador passar o código, digite-o aqui.')
      },
      error: () => this.solicitando.delete(regra)
    })
  }

  /** Resumo para o liberador: so quantidades e valores da troca, nenhum dado do cliente. */
  detalheSolicitacao(regra : RegraLiberacao) : string {
    const p = this.previa
    if(!p)
      return null
    const partes = [
      this.modo == 'REMOCAO' ? `remoção de ${p.quantidadeRemovida}`
      : this.modo == 'INCLUSAO' ? `inclusão de ${p.quantidadeAdicionada}`
      : `troca de ${p.quantidadeRemovida} por ${p.quantidadeAdicionada}`]
    if(regra == 'FRETE_TROCA' && this.freteManualPorUnidade != null)
      partes.push(`frete digitado R$ ${this.freteManualPorUnidade}/un`)
    partes.push(`diferença R$ ${p.diferencaTotal}`)
    return partes.join(', ')
  }

  validarCodigo(regra : RegraLiberacao){
    const codigo = (this.codigos[regra] ?? '').trim().toUpperCase()
    if(!codigo){
      this.alertService.info('Digite o código recebido do liberador.')
      return
    }
    this.validando.add(regra)
    const destaTroca = this.liberacoes
    this.trocaService.trocarCodigo(this.vendaFutura.DocEntry, regra, codigo).subscribe({
      next: liberacao => {
        this.validando.delete(regra)
        //a troca foi descartada com o codigo a caminho: ele nao pode entrar na proxima
        if(destaTroca !== this.liberacoes)
          return
        this.liberacoes.set(regra, liberacao)
        this.codigos[regra] = ''
        //o back so aceita o frete aprovado no codigo: ja preenche com ele
        if(regra == 'FRETE_TROCA' && liberacao.frete != null){
          this.freteManualAtivo = true
          this.freteManualPorUnidade = Number(liberacao.frete)
        }
        this.agendarPrevia()
      },
      error: () => this.validando.delete(regra)
    })
  }

  removerLiberacao(regra : RegraLiberacao){
    this.liberacoes.delete(regra)
    this.trocaService.cancelarLiberacao(this.vendaFutura.DocEntry, regra).subscribe({ error: () => {} })
    this.agendarPrevia()
  }

  disponivel(linha: LinhaItem | null): number {
    return linha?.maximo(linha.saldoAEntregarItem, this.itensRetirados) ?? 0;
  }

  get filteredItems(): Array<Option> {
    return this.vendaFutura?.AR_CF_LINHACollection
      .filter(it => this.disponivel(it) > 0 && !it.foiEscolhida(this.itensRetirados))
      .map(it => new Option(it, it.rotuloComMaximo(this.disponivel(it))));
  }

  selecionado($event){
    this.selectedItem = $event
  }

  validateEhAdiciona() {
    if (!this.selectedItem || this.quantity == null || !Number.isFinite(Number(this.quantity))) {
      this.alertService.info("Selecione o produto e informe a quantidade.");
    } else if (this.selectedItem && this.quantity != null && this.quantity <= 0) {
      this.alertService.info("A quantidade a remover precisa ser maior que zero.");
    } else if (this.selectedItem && this.quantity && this.quantity > this.disponivel(this.selectedItem)) {
      this.alertService.info(this.selectedItem.erroLimiteDaLinha(this.selectedItem.saldoAEntregarItem, this.itensRetirados)
        ?? "A quantidade informada supera o saldo disponível do item. Corrija e tente novamente.");
    } else {
      this.adiciona();
    }
  }

  removerItem(index: number) {
    this.itensRetirados.splice(index, 1);
    this.agendarPrevia()
  }


  adiciona() {
    if (this.selectedItem && this.quantity > 0 && this.quantity <= this.disponivel(this.selectedItem)) {
      this.itensRetirados.push(
        new ItemRetirada(
          this.selectedItem.U_itemCode,
          this.quantity,
          this.selectedItem.U_description,
          this.selectedItem.LineId,
          this.selectedItem.U_precoNegociado));
      this.clearForm()
      this.agendarPrevia()
    }
  }

  /** Condicao de pagamento aplicada aos produtos novos (nao depende da previa). */
  get condicaoOk() : boolean {
    return !this.carregandoCondicao && ((this.itensNovos?.length ?? 0) == 0 || this.pendenciasCondicao.length == 0)
  }

  get podeConfirmar() : boolean {
    return this.condicaoOk && this.temAlteracao && !this.carregandoPrevia && !this.previaDesatualizada
      && !this.erroPrevia && this.previa?.podeConfirmar === true
  }

  /** Por que o botao esta desligado, na ordem em que o vendedor resolve. */
  get motivoBloqueio() : string | null {
    if(!this.temAlteracao) return 'Informe os produtos a remover e/ou os produtos a incluir.'
    if(!this.condicaoOk) return this.pendenciasCondicao.join(' ') || 'Aguarde o cálculo do desconto da condição de pagamento.'
    if(this.carregandoPrevia || this.previaDesatualizada) return 'Calculando a troca...'
    if(this.erroPrevia) return this.erroPrevia
    if(this.previa?.erros?.length) return this.previa.erros.join(' ')
    if(this.previa?.liberacoesFaltantes?.length)
      return 'Falta liberação: ' + this.previa.liberacoesFaltantes.map(it => this.descricaoLiberacao[it] ?? it).join(', ') + '.'
    return null
  }

  salvarPedido(){
    if(!this.podeConfirmar){
      this.alertService.info(this.motivoBloqueio || 'Aguarde o cálculo da troca.')
      return
    }
    const aviso = this.avisoAbaixoMinimo
    if(!aviso){
      this.gravar(this.previa!)
      return
    }
    //o dialogo descreve ESTA previa: se o pedido ou a previa mudarem com ele aberto (mesmo que uma
    //previa nova ja tenha chegado), o aceite nao vale para a nova
    const versao = this.versaoPedido
    const mostrada = this.previa!
    this.confirmando = true
    this.alertService.confirm(`${aviso} Deseja confirmar mesmo assim?`).then(r => {
      this.confirmando = false
      if(!r?.isConfirmed)
        return
      if(versao != this.versaoPedido || mostrada !== this.previa || !this.podeConfirmar){
        this.previaMudouNaConfirmacao = true
        this.alertService.info('A prévia mudou enquanto a confirmação estava aberta. Nada foi gravado: revise os valores e confirme de novo.')
        return
      }
      this.gravar(mostrada)
    })
  }

  /** Grava pela previa que o vendedor confirmou (a impressao digital vai junto). */
  private gravar(p : PreviaTroca){
    this.loadingSalvar = true
    const sucesso = this.textos.sucesso
    const versao = this.versaoPedido
    const pedido = this.montarPedido()
    pedido.previaEsperada = { diferencaTotal: p.diferencaTotal, freteNovo: p.freteNovo, assinatura: p.assinatura ?? '' }
    this.previaMudouNaConfirmacao = false
    this.trocaService.trocar(pedido).subscribe({
      next: resposta => {
        this.loadingSalvar = false
        this.esquecerTroca()
        const mensagem = `${sucesso} Os adiantamentos foram ajustados conforme a prévia.`
        const avisos = (resposta?.avisos ?? []).map(a => `\n• ${a}`).join('')
        const alerta = avisos ? this.alertService.atencao(mensagem + avisos) : this.alertService.info(mensagem)
        alerta.then(() =>{
          this.closeModal.emit()
          this.eventoTrocou.emit()
        })
      },
      error: (e) => {
        this.loadingSalvar = false
        //sem resposta do back (queda, timeout do proxy): a troca pode ter sido gravada. Refazer a previa com os
        //mesmos itens deixaria confirmar a troca de novo sobre o contrato ja trocado; fecha e recarrega o contrato.
        if(TrocaComponent.resultadoDesconhecido(e)){
          this.esquecerTroca()
          this.alertService.atencao('Não foi possível confirmar se a troca foi gravada. O contrato foi recarregado: ' +
            'confira os itens e os adiantamentos antes de fazer outra troca.', 'Resultado não confirmado').then(() => {
            this.closeModal.emit()
            this.eventoTrocou.emit()
          })
          return
        }
        //401 e do interceptor, que leva ao login
        if(!semSessao(e)) this.alertService.atencao(this.motivoRecusa(e), 'Troca não gravada')
        //valores mudaram entre a previa e a gravacao: o back devolve a previa recalculada dentro da trava,
        //que vira a previa da tela; o vendedor confere e confirma de novo (o botao volta com ela)
        const nova = e?.error?.codigo == 'PREVIA_DIVERGENTE' ? e.error.previa as PreviaTroca | undefined : undefined
        if(nova && versao == this.versaoPedido){
          this.previa = nova
          this.erroPrevia = null
          this.previaDesatualizada = false
          this.carregandoPrevia = false
          this.previaMudouNaConfirmacao = true
          return
        }
        //409 de liberacao faltando ou contrato mudou: a previa mostra o que falta agora
        this.agendarPrevia()
        this.previaMudouNaConfirmacao = e?.error?.codigo == 'PREVIA_DIVERGENTE'
      }
    })
  }

  /** O texto do servidor inteiro, sem o filtro de texto tecnico: na recusa do SAP ele e o motivo que o vendedor precisa. */
  private motivoRecusa(e: any): string {
    const texto = textoDoServidor(e)
    if (texto) return texto
    if (e?.status === 403) return 'Você não tem permissão para trocar produtos deste contrato.'
    return 'A troca foi recusada e nada foi gravado. Confira a nova prévia.'
  }

  /**
   * Treat server errors as uncertain unless the code, or a 503 with a message, reports that nothing was written.
   * Only `mensagem` counts here: `message` is also in the framework's default error body, which proves nothing.
   */
  static resultadoDesconhecido(e: any): boolean {
    const status = e?.status
    const codigo = e?.error?.codigo
    if (codigo === 'NADA_GRAVADO' || codigo === 'PREVIA_DIVERGENTE') return false
    return codigo === 'RESULTADO_INCERTO' || codigo === 'RESULTADO_DESCONHECIDO' || !status || status === 500 || status === 502 || status === 504 ||
      (status === 503 && !(typeof e?.error?.mensagem === 'string' && e.error.mensagem.trim()))
  }

  /** Frete, liberacao e codigo contam mesmo sem itens: fechar sem perguntar os deixaria aplicados na proxima troca. */
  get temRascunho(): boolean {
    return !!this.selectedItem || this.quantity != null || this.itensRetirados.length > 0 || this.itensNovos.length > 0
      || this.freteManualAtivo || this.liberacoes.size > 0 || Object.values(this.codigos).some(it => !!it?.trim());
  }

  private confirmando = false;
  private decisao: Promise<boolean> | undefined;
  /** Pergunta e fecha; false mantem os dados. O dialogo e a rota podem perguntar juntos: uma pergunta so, mesma resposta. */
  descartar(): Promise<boolean> {
    if (this.loadingSalvar) return Promise.resolve(false);
    return this.decisao ??= this.perguntarDescarte().finally(() => (this.decisao = undefined));
  }

  private async perguntarDescarte(): Promise<boolean> {
    if (this.temRascunho && !(await this.alertService.confirm('Descartar os dados desta troca?')).isConfirmed) return false;
    if (this.loadingSalvar) return false;
    this.esquecerTroca(); this.closeModal.emit();
    return true;
  }

  /** A tela continua viva com o modal fechado: o que ficasse aqui reapareceria, pronto para reenviar, ao reabrir. */
  private esquecerTroca(): void {
    this.liberacoes = new Map()
    this.codigos = {}
    this.freteManualAtivo = false
    this.freteManualPorUnidade = null
    this.limparItens()
  }

  private limparItens(): void {
    this.itensRetirados = []
    this.clearForm()
    this.changeItensNovos([])
  }

  clearForm(){
    this.selectedItem = null;
    this.quantity = null
    this.selectComponent?.unselect()
  }

  changeItensNovos($event){
    this.itensNovos = $event
    this.aplicaCondicaoDoContrato()
  }

  /**
   * Aplica aos produtos novos o desconto/juros da condicao de pagamento do pedido original,
   * exatamente como a tela de venda faz (DocumentStatementComponent.changeCondicaoPagamento).
   * O percentual depende da tabela de preco de cada produto, por isso a busca e por tabela.
   */
  aplicaCondicaoDoContrato(){
    const seq = ++this.condicaoSeq
    this.condicaoDemorou = false
    const tabelas = [...new Set(this.itensNovos.map(it => String(it.PriceList)))]
    if(tabelas.length == 0){
      this.condicaoSub?.unsubscribe()
      this.carregandoCondicao = false
      this.pendenciasCondicao = []
      this.agendarPrevia()
      return
    }
    const condicao = this.vendaFutura?.U_condicaoPagamento ?? this.condicaoDoPedido
    this.carregandoCondicao = true
    if(condicao == null){
      const anterior = this.condicaoSub
      this.condicaoSub = this.condicaoPelaPrevia().subscribe({
        next : () => {
          if(seq == this.condicaoSeq)
            this.aplicaCondicaoDoContrato()
        },
        error : e => {
          if(seq != this.condicaoSeq)
            return
          this.carregandoCondicao = false
          this.condicaoDemorou = emAndamento(e)
          this.pendenciasCondicao = [mensagemErroVendaFutura(e, 'Não foi possível identificar a condição de pagamento do pedido original. Remova e adicione o produto novamente.')]
          this.agendarPrevia()
        }
      })
      // so depois de entrar na busca em curso: sair antes a cancelaria
      anterior?.unsubscribe()
      return
    }
    forkJoin(tabelas.map(tabela => this.prazosDaTabela(tabela).pipe(
      map(prazos => ({ tabela, prazo : prazos.find(it => String(it.GroupNum) == String(condicao)) }))
    ))).subscribe({
      next : resultado => {
        if(seq != this.condicaoSeq)
          return
        const pendencias = []
        this.itensNovos.forEach(item => {
          const prazo = resultado.find(it => it.tabela == String(item.PriceList))?.prazo
          item.GroupNum = prazo?.GroupNum ?? null
          item.descontoCondicaoPagamento = prazo?.U_desconto ?? 0
          item.jurosCondicaoPagamento = prazo?.U_juros ?? 0
          if(prazo)
            this.nomeCondicao = prazo.PymntGroup
          else
            pendencias.push(`${item.ItemDescription}: a condição de pagamento do contrato não está disponível na tabela ${item.ListName || item.PriceList}.`)
        })
        this.pendenciasCondicao = pendencias
        this.carregandoCondicao = false
        this.agendarPrevia()
      },
      error : () => {
        if(seq != this.condicaoSeq)
          return
        this.carregandoCondicao = false
        this.pendenciasCondicao = ['Não foi possível carregar o desconto da condição de pagamento. Remova e adicione o produto novamente.']
      }
    })
  }

  /** Uma busca por vez: a quantidade dispara recalculo por tecla. Falha nao fica em cache. */
  private condicaoPelaPrevia() : Observable<number> {
    this.buscaCondicao ??= this.trocaService.previa(this.montarPedido()).pipe(
      map(previa => {
        if(previa.condicaoPagamento == null)
          throw { error: { mensagem: 'O pedido original do contrato não tem condição de pagamento. Não é possível incluir produtos.' } }
        return this.condicaoDoPedido = previa.condicaoPagamento
      }),
      finalize(() => this.buscaCondicao = null),
      shareReplay({ bufferSize: 1, refCount: true }))
    return this.buscaCondicao
  }

  /** Uma busca por tabela: a quantidade dispara recalculo por tecla. Falha nao fica em cache. */
  private prazosDaTabela(tabela : string) : Observable<Array<CondicaoPagamento>> {
    if(!this.prazosPorTabela.has(tabela)){
      const busca = this.condicaoPagamentoService.getByTabelaParaContrato(Number(tabela)).pipe(shareReplay(1))
      this.prazosPorTabela.set(tabela, busca)
      busca.subscribe({ error : () => this.prazosPorTabela.delete(tabela) })
    }
    return this.prazosPorTabela.get(tabela)
  }

  totalBalanco() : number{
    return this.totalNovosItens()-this.totalItensRetirada()
  }

  totalNovosItens() : number{
    if(this.itensNovos)
      return this.itensNovos.reduce((acc,it) => acc+it.unitPriceLiquid()*it.quantidade,0)
    else
      return 0
  }

  totalItensRetirada() : number{
    return this.itensRetirados.reduce((acc, it) => acc+it.precoNegociado*it.quantidade,0)
  }
}
