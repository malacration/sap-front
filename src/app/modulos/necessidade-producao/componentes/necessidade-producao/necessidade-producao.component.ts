import { Component, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { Router } from '@angular/router';
import { BsModalRef, BsModalService } from 'ngx-bootstrap/modal';
import { Observable, Subscription, finalize, tap, throwError } from 'rxjs';
import { AlertService } from '../../../../shared/service/alert.service';
import { Option, OptionGroup } from '../../../../sap/model/form/option';
import { ModalComponent } from '../../../../shared/components/modal/modal.component';
import { PodeSair } from '../../../../shared/components/relatorio-colunas/pode-sair.guard';
import { aplicarLayout, calculadasDe } from '../../../../shared/components/relatorio-colunas/aplicar-layout';
import { corTexto, corValida, fundoSuave } from '../../../../shared/components/relatorio-colunas/cores';
import {
  calcularLinha, Compilada, compilar, ehErro, formatadorCasas, formatarResultado, MENSAGEM_ERRO, ordemTopologica, ResultadoCalculo,
} from '../../../../shared/components/relatorio-colunas/formula';
import { mensagemErroVisao } from '../../../../shared/components/relatorio-colunas/erros-visao';
import { CalculadaLayout, CampoCatalogo, CatalogoRelatorio, ColunaLayout, ExibicaoVisao, LayoutRelatorio, VisaoRelatorio, VisaoResumo } from '../../../../shared/components/relatorio-colunas/relatorio-colunas.model';
import {
  abrirConfigColunas,
  RelatorioColunasConfigComponent,
} from '../../../../shared/components/relatorio-colunas/relatorio-colunas-config.component';
import { RelatorioVisoesService } from '../../../../shared/components/relatorio-colunas/relatorio-visoes.service';
import {
  CATALOGO_NECESSIDADE_PADRAO,
  DepositoNecessidade,
  DETALHES_NECESSIDADE,
  DetalheNecessidade,
  GrupoLinhaProduto,
  NecessidadeProducao,
  NecessidadeProducaoDetalhe,
  NecessidadeProducaoDetalheFiltro,
  NecessidadeProducaoFiltro,
  NecessidadeProducaoLinha,
  RELATORIO_NECESSIDADE_ID,
} from '../../modelos/necessidade-producao.model';
import { NecessidadeProducaoService } from '../../service/necessidade-producao.service';
import { queryParamsDetalhe, ROTA_DETALHE, tituloDetalhe } from '../necessidade-producao-detalhe/necessidade-producao-detalhe.component';

type ValorCelula = number | string | null;

/** Coluna a desenhar: o campo do catalogo e como ler o valor dele na linha. */
export interface ColunaTela {
  campo: CampoCatalogo;
  /** Valor numerico/texto da celula; numa coluna calculada com erro, null (o erro esta em `resultado`). */
  ler: (linha: NecessidadeProducaoLinha) => ValorCelula;
  /** So nas colunas calculadas. */
  calculada?: CalculadaLayout;
  resultado?: (linha: NecessidadeProducaoLinha) => ResultadoCalculo;
}

/**
 * Leitores por id de campo do catalogo (= nome da propriedade no JSON). A tela le a linha so por aqui,
 * nunca por um indice vindo do layout; id que o backend inventar e nao esta aqui nao vira coluna.
 */
const LEITORES = new Map<string, (linha: NecessidadeProducaoLinha) => ValorCelula>([
  ['grupo', (l) => l.grupo],
  ['estoque', (l) => l.estoque],
  ['pedido', (l) => l.pedido],
  ['contratoVendaFutura', (l) => l.contratoVendaFutura],
  ['semPrevisao', (l) => l.semPrevisao],
  ['emProducao', (l) => l.emProducao],
  ['emCarregamento', (l) => l.emCarregamento],
]);

const FORMATO_NUMERO = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Tudo que a tabela desenha e que so muda com os dados, o filtro ou as colunas: calculado uma vez, nao a cada ciclo. */
interface ModeloTabela {
  linhas: NecessidadeProducaoLinha[];
  grupos: GrupoLinhaProduto[];
  total: Map<string, number>;
  erros: Map<string, number>;
}

const QUANTIDADES = ['estoque', 'pedido', 'contratoVendaFutura', 'semPrevisao', 'emProducao', 'emCarregamento'];

const TITULOS_COLUNA = new Map<string, string>([
  ['estoque', 'Saldo nos depósitos do estoque'],
  ['pedido', 'Pedidos de venda em aberto das filiais da venda, sem os de simples faturamento'],
  ['contratoVendaFutura', 'Das filiais da venda: saldo de contrato de venda futura sem pedido'],
  ['semPrevisao', 'Das filiais da venda: o que falta entregar do simples faturamento'],
  ['emProducao', 'Ordens de produção em andamento, nos depósitos do estoque'],
  ['emCarregamento', 'Pedidos e notas em ordem de carregamento'],
]);

/**
 * Necessidade de producao: o que tem em estoque, o que ja foi pedido, o que esta vendido sem
 * previsao e o que ja esta em producao ou carregamento, por produto. As colunas (quais e em que ordem)
 * sao do usuario: "Colunas" abre a configuracao, salva no backend. Substitui a aba DADOS da planilha PEDIDOS COMERCIAL.
 *
 * A faixa de produtos define os depositos possiveis, e deles saem as filiais. Depois os dois filtros
 * sao independentes: depositos somam o Estoque, filiais somam a venda (Pedido e Sem previsao). Assim
 * da para ver a venda de uma filial contra o estoque da fabrica mais o da filial. Nada marcado = todos.
 */
@Component({
    selector: 'app-necessidade-producao',
    templateUrl: './necessidade-producao.component.html',
    styleUrls: ['./necessidade-producao.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class NecessidadeProducaoComponent implements OnInit, OnDestroy, PodeSair {
  itemDe = 'PAC0000000';
  itemAte = 'PAC9999999';
  ocultarSemMovimento = true;

  catalogo: CatalogoRelatorio = CATALOGO_NECESSIDADE_PADRAO;
  layout: ColunaLayout[] = aplicarLayout(CATALOGO_NECESSIDADE_PADRAO, null);
  /** Colunas calculadas da visao (visiveis ou nao: uma visivel pode depender de uma oculta). */
  calculadas: CalculadaLayout[] = [];
  private compiladas: Compilada[] = [];
  private ordemCalculo: string[] = [];
  private quantidadesCatalogo = new Set<string>();
  private cacheModelo?: { resultado: NecessidadeProducao | null; ocultar: boolean; colunas: ColunaTela[]; valor: ModeloTabela };
  private calculos = new WeakMap<NecessidadeProducaoLinha, Map<string, ResultadoCalculo>>();
  /** Colunas visiveis, na ordem do layout (alem de Produto, que e fixa). */
  colunas: ColunaTela[] = [];
  /**
   * Visao do usuario carregada com sucesso: so entao da para editar. Se o GET falhou a tela segue com o padrao, mas
   * editar partiria do padrao e gravaria por cima do que o usuario salvou.
   */
  visaoCarregada = false;
  visaoErro = false;
  carregandoVisao = false;
  private configRef?: BsModalRef<RelatorioColunasConfigComponent>;
  private configSubs: Subscription[] = [];

  /** Minha padrao (visualizacao nomeada ou null = colunas pessoais/padrao do sistema) e o layout dela. */
  visaoPadrao: VisaoResumo | null = null;
  private layoutPadrao: LayoutRelatorio | null = null;
  /** Previa de uma visualizacao de outro: so a tela muda, nada e gravado. */
  previa: VisaoResumo | null = null;
  /** Aviso do backend (ex.: a minha padrao foi excluida), dispensavel. */
  aviso: string | null = null;
  erroPadrao: string | null = null;
  /** Motivo da recarga pedida pelo modal (ex.: a padrao mudou em outra aba): aparece como aviso depois de buscar /minha. */
  private mensagemRecarga: string | null = null;
  definindoPadrao = false;

  depositos: DepositoNecessidade[] = [];
  // Texto, como o Option.value do app-select: numero aqui faria a caixa marcada aparecer desmarcada.
  filiaisSelecionadas: string[] = [];
  depositosSelecionados: string[] = [];

  // Campos, nao getters: o app-select recolhe os grupos a cada atribuicao de [grupos], e um getter
  // devolveria um array novo a cada ciclo de deteccao.
  opcoesFiliais: Option[] = [];
  gruposDepositos: OptionGroup[] = [];

  resultado: NecessidadeProducao | null = null;
  /** O que foi pedido ao gerar (nao o que esta nos filtros agora): o detalhe da celula repete isto. */
  private filtroGerado: NecessidadeProducaoFiltro | null = null;
  carregandoDepositos = false;
  carregando = false;
  erro: string | null = null;

  @ViewChild('modalDetalhe') modalDetalhe?: ModalComponent;
  /** Celula aberta no modal. */
  celula: { linha: NecessidadeProducaoLinha; filtro: NecessidadeProducaoDetalheFiltro } | null = null;
  detalhe: NecessidadeProducaoDetalhe | null = null;
  carregandoDetalhe = false;
  erroDetalhe: string | null = null;

  constructor(
    private service: NecessidadeProducaoService,
    private alert: AlertService,
    private router: Router,
    private visoes: RelatorioVisoesService,
    private modal: BsModalService
  ) {
    this.montarColunas();
  }

  ngOnInit(): void {
    this.carregarDepositos();
    this.carregarVisao();
  }

  /**
   * ESTADO DA PADRAO (do servidor): o corpo de GET /minha ou de PUT /padrao. Muda so por esses resultados. A previa e outro
   * estado, local: com previa ativa a tela continua nela e sair da previa mostra a padrao mais recente. `limparPrevia`: o
   * usuario definiu a padrao (a previa ja virou a padrao).
   */
  private aplicarPadrao(visao: VisaoRelatorio, limparPrevia = false): void {
    this.carregandoVisao = false;
    this.visaoErro = false;
    this.catalogo = visao.catalogo;
    this.visaoPadrao = visao.visao ?? null;
    this.layoutPadrao = visao.layout;
    if (limparPrevia) this.previa = null;
    this.aviso = (visao.aviso && !this.avisoDispensado(visao.aviso) ? visao.aviso : null) ?? this.mensagemRecarga;
    this.mensagemRecarga = null;
    if (!this.previa) this.aplicarLayoutTela(visao.layout);
    this.visaoCarregada = true;
  }

  /** O aviso repete a cada GET /minha ate o usuario escolher um padrao: mostra uma vez por sessao (memoria + sessionStorage). */
  private static readonly avisosDispensados = new Set<string>();

  private chaveAviso(aviso: string): string {
    return `${RELATORIO_NECESSIDADE_ID}:${aviso}`;
  }

  private avisoDispensado(aviso: string): boolean {
    if (NecessidadeProducaoComponent.avisosDispensados.has(this.chaveAviso(aviso))) return true;
    try {
      return sessionStorage.getItem('visao-aviso:' + this.chaveAviso(aviso)) == '1';
    } catch {
      return false;
    }
  }

  /**
   * GET /minha. Falhou: fica o catalogo padrao (a tela segue usavel), sem editar, e "tentar novamente" chama isto de novo.
   * Uma previa ativa continua na tela; so a padrao (estado do servidor) e atualizada.
   */
  carregarVisao(mensagem?: string | null): void {
    this.carregandoVisao = true;
    this.visaoErro = false;
    if (mensagem) this.mensagemRecarga = mensagem;
    const g = this.novaGeracao();
    this.visoes.get(RELATORIO_NECESSIDADE_ID).subscribe({
      next: (visao) => {
        if (g == this.geracao) this.aplicarPadrao(visao);
      },
      error: (e) => {
        if (g != this.geracao) return;
        this.visaoErro = !this.visaoCarregada;
        this.carregandoVisao = false;
        if (this.visaoCarregada) this.erroPadrao = mensagemErroVisao(e, 'Não foi possível atualizar a visualização padrão.');
      },
    });
  }

  /**
   * Geracao so do estado da PADRAO: cada GET /minha (e cada PUT /padrao) leva um numero no INICIO e so o mais recente aplica; um
   * PUT, ao terminar, invalida os GET que estavam a caminho (podem ter lido antes dele). Previa nao mexe nisto.
   */
  private geracao = 0;

  private novaGeracao(): number {
    return ++this.geracao;
  }

  /**
   * UNICO ponto que grava a padrao (PUT /padrao): banner, aviso, lista e botao do modal passam por aqui. Um por vez: enquanto um
   * esta em andamento o outro e recusado (e os botoes ficam desabilitados por `definindoPadrao`). O resultado, sendo o ultimo a
   * escrever, sempre aplica.
   */
  readonly escreverPadrao = (code: string | null): Observable<VisaoRelatorio> => {
    if (this.definindoPadrao) {
      return throwError(() => ({ status: 0, error: { mensagem: 'Outra alteração da visualização padrão está em andamento. Aguarde.' } }));
    }
    this.definindoPadrao = true;
    this.erroPadrao = null;
    this.novaGeracao();
    return this.visoes.definirPadrao(RELATORIO_NECESSIDADE_ID, code).pipe(
      tap({
        next: (minha) => {
          this.novaGeracao();
          this.aplicarPadrao({ ...minha, aviso: null }, true);
        },
        // Falhou: o PUT ja tinha invalidado um GET /minha que estava a caminho. Busca de novo (geracao nova), senao a tela
        // ficaria com carregandoVisao ligado e o botao Colunas desabilitado.
        error: () => this.carregarVisao(),
      }),
      finalize(() => (this.definindoPadrao = false))
    );
  };

  readonly padraoEmUso = (): boolean => this.definindoPadrao;

  /** canDeactivate: modal de colunas aberto com alteracoes pergunta antes de sair; salvando ou "continuar editando" mantem a rota. */
  podeSair(): boolean | Promise<boolean> {
    const modal = this.configRef?.content;
    return modal ? modal.confirmarFechamento().then(() => true, () => false) : true;
  }

  ngOnDestroy(): void {
    this.fecharConfig();
  }

  configurarColunas(): void {
    // Com uma escrita da padrao em andamento o modal abriria com previa/padrao velhas: espera terminar.
    if (!this.visaoCarregada || this.definindoPadrao) return;
    this.fecharConfig();
    const ref = abrirConfigColunas(this.modal, {
      visao: this.previa ?? this.visaoPadrao,
      previaDe: this.previa,
      padraoCode: this.visaoPadrao?.code ?? null,
      relatorioId: RELATORIO_NECESSIDADE_ID,
      catalogo: this.catalogo,
      colunas: this.layout,
      calculadas: this.calculadas,
      amostra: this.amostra(),
      definirPadrao: this.escreverPadrao,
      padraoEmUso: this.padraoEmUso,
    });
    this.configRef = ref;
    // As assinaturas morrem com o modal: nao seguram a tela antiga.
    const conteudo = ref.content;
    this.configSubs = conteudo
      ? [
          conteudo.salvou.subscribe((gravado) => this.aplicarLayoutTela(gravado)),
          conteudo.exibir?.subscribe((e) => this.aplicarExibicao(e)),
          // padraoDefinido: quem grava a padrao e escreverPadrao (ja aplicou); nada a fazer aqui.
          conteudo.padraoMudou?.subscribe(() => this.carregarVisao()),
          conteudo.previaExcluida?.subscribe(() => this.sairDaPrevia()),
          conteudo.sairPrevia?.subscribe(() => this.sairDaPrevia()),
          conteudo.recarregar?.subscribe((mensagem) => this.carregarVisao(mensagem || null)),
        ].filter((it): it is Subscription => !!it)
      : [];
    ref.onHidden?.subscribe(() => {
      if (this.configRef != ref) return;
      this.soltarConfig();
      this.configRef = undefined;
    });
  }

  private soltarConfig(): void {
    this.configSubs.forEach((it) => it.unsubscribe());
    this.configSubs = [];
  }

  private aplicarLayoutTela(layout: LayoutRelatorio): void {
    this.layout = aplicarLayout(this.catalogo, layout);
    this.calculadas = calculadasDe(layout);
    this.montarColunas();
  }

  /** O modal mandou mostrar outra visualizacao (previa = so a tela) ou a padrao com layout/versao novos (salvou a padrao). */
  private aplicarExibicao(e: ExibicaoVisao): void {
    if (e.modo == 'previa') {
      this.previa = e.visao;
      this.aplicarLayoutTela(e.layout);
      return;
    }
    // Invalida um GET /minha a caminho: ele nao vai mais aplicar, entao o "carregando" acaba aqui.
    this.novaGeracao();
    this.carregandoVisao = false;
    this.visaoErro = false;
    this.visaoPadrao = e.visao;
    this.layoutPadrao = e.layout;
    if (!this.previa) this.aplicarLayoutTela(e.layout);
  }

  /** Volta para a minha padrao, sem gravar nada. */
  sairDaPrevia(): void {
    if (!this.previa) return;
    this.previa = null;
    if (this.layoutPadrao) this.aplicarLayoutTela(this.layoutPadrao);
  }

  /** "Definir prévia como padrão": o unico jeito de a previa virar algo gravado. */
  definirPreviaComoPadrao(): void {
    const previa = this.previa;
    if (!previa || this.definindoPadrao) return;
    this.escreverPadrao(previa.code).subscribe({
      error: (e) => (this.erroPadrao = mensagemErroVisao(e, 'Não foi possível definir a prévia como padrão.')),
    });
  }

  get nomeVisao(): string {
    return (this.previa ?? this.visaoPadrao)?.nome ?? 'Colunas pessoais';
  }

  dispensarAviso(): void {
    if (this.aviso) {
      NecessidadeProducaoComponent.avisosDispensados.add(this.chaveAviso(this.aviso));
      try {
        sessionStorage.setItem('visao-aviso:' + this.chaveAviso(this.aviso), '1');
      } catch {
        // sem storage vale a memoria
      }
    }
    this.aviso = null;
  }

  /** Acao do aviso: PUT /padrao null (padrao do sistema); some o aviso de vez. */
  usarPadraoDoSistema(): void {
    if (this.definindoPadrao) return;
    this.escreverPadrao(null).subscribe({
      error: (e) => (this.erroPadrao = mensagemErroVisao(e, 'Não foi possível voltar ao padrão do sistema.')),
    });
  }

  /** Solta a assinatura e, se o modal ainda esta aberto (a tela esta saindo), fecha sem confirmar. */
  private fecharConfig(): void {
    this.soltarConfig();
    this.configRef?.content?.descartarEFechar();
    this.configRef = undefined;
  }

  private montarColunas(): void {
    this.compiladas = compilar(this.calculadas);
    this.ordemCalculo = ordemTopologica(this.compiladas);
    this.quantidadesCatalogo = new Set(this.catalogo.campos.filter((c) => c.tipo == 'QUANTIDADE').map((c) => c.id));
    this.calculos = new WeakMap();
    this.colunas = this.layout
      .filter((it) => it.visivel)
      .flatMap((it): ColunaTela[] => {
        const calculada = this.calculadas.find((c) => c.id == it.id);
        if (calculada) {
          const resultado = (linha: NecessidadeProducaoLinha) => this.resultadoCalculada(linha, calculada.id);
          const ler = (linha: NecessidadeProducaoLinha) => {
            const r = resultado(linha);
            return ehErro(r) ? null : r;
          };
          return [{ campo: { id: calculada.id, rotulo: calculada.nome, tipo: 'QUANTIDADE' }, ler, calculada, resultado }];
        }
        const campo = this.catalogo.campos.find((c) => c.id == it.id);
        const ler = LEITORES.get(it.id);
        return campo && ler ? [{ campo, ler }] : [];
      });
  }

  /** Calculo da linha em ordem topologica, uma vez por linha. Le so os campos QUANTIDADE do catalogo, por LEITORES. */
  private resultadoCalculada(linha: NecessidadeProducaoLinha, id: string): ResultadoCalculo {
    let r = this.calculos.get(linha);
    if (!r) {
      r = calcularLinha(this.compiladas, (campo) => (this.quantidadesCatalogo.has(campo) ? LEITORES.get(campo)?.(linha) : undefined), this.ordemCalculo);
      this.calculos.set(linha, r);
    }
    return r.get(id) ?? { erro: 'DEPENDENCIA' };
  }

  /** Primeira linha dos dados gerados: valores de exemplo da previa das formulas. */
  private amostra(): Record<string, number | string | null> | null {
    const linha = this.linhas[0];
    if (!linha) return null;
    return Object.fromEntries(
      this.catalogo.campos.filter((c) => c.tipo == 'QUANTIDADE').map((c) => [c.id, LEITORES.get(c.id)?.(linha) ?? null])
    );
  }

  textoErro(coluna: ColunaTela, linha: NecessidadeProducaoLinha): string | null {
    const r = coluna.resultado?.(linha);
    return ehErro(r) ? MENSAGEM_ERRO[r.erro] : null;
  }

  /** Numero da celula: calculada usa as casas dela; fixa, o formato de sempre. */
  celulaNumero(coluna: ColunaTela, valor: ValorCelula | undefined): string {
    return coluna.calculada ? formatarResultado(Number(valor || 0), coluna.calculada.casas) : this.numero(valor ?? null);
  }

  /** Soma que estourou (Infinity/NaN): a celula mostra erro em vez de "∞". */
  totalInvalido(valor: number | undefined): boolean {
    return valor !== undefined && !Number.isFinite(valor);
  }

  estiloCabecalho(coluna: ColunaTela): Record<string, string> | null {
    const cor = coluna.calculada?.cor;
    return corValida(cor) ? { 'background-color': cor, color: corTexto(cor) } : null;
  }

  estiloCelula(coluna: ColunaTela): Record<string, string> | null {
    const cor = coluna.calculada?.cor;
    return corValida(cor) ? { 'background-color': fundoSuave(cor) } : null;
  }

  /** Linhas com erro de cada coluna calculada, para o "*" do subtotal e do total. */
  errosCalculadas(linhas?: NecessidadeProducaoLinha[]): Map<string, number> {
    return linhas ? this.contarErros(linhas) : this.modelo.erros;
  }

  private contarErros(linhas: NecessidadeProducaoLinha[]): Map<string, number> {
    return new Map(
      this.colunas
        .filter((it) => it.resultado)
        .map((it) => [it.campo.id, linhas.filter((linha) => ehErro(it.resultado!(linha))).length])
    );
  }

  textoErrosTotal(n: number): string {
    return `${n} ${n == 1 ? 'linha com erro fora' : 'linhas com erro fora'} da soma`;
  }

  tituloColuna(coluna: ColunaTela): string {
    return TITULOS_COLUNA.get(coluna.campo.id) ?? coluna.campo.rotulo;
  }

  /** Nova faixa de produtos: refaz os depositos possiveis e limpa o que nao existe mais. */
  carregarDepositos(): void {
    if (!this.faixaValida()) return;
    this.carregandoDepositos = true;
    this.erro = null;
    this.service.getDepositos(this.itemDe, this.itemAte).subscribe({
      next: (depositos) => {
        this.depositos = depositos ?? [];
        this.montarOpcoes();
        this.carregandoDepositos = false;
      },
      error: (e) => {
        this.carregandoDepositos = false;
        this.erro = this.mensagem(e, 'Não foi possível carregar os depósitos.');
      },
    });
  }

  aoSelecionarFiliais(valores: string[]): void {
    this.filiaisSelecionadas = valores ?? [];
  }

  aoSelecionarDepositos(valores: string[]): void {
    this.depositosSelecionados = valores ?? [];
  }

  gerar(): void {
    if (!this.faixaValida()) return;
    this.carregando = true;
    this.erro = null;
    const filtro: NecessidadeProducaoFiltro = {
      itemDe: this.itemDe,
      itemAte: this.itemAte,
      filiais: this.filiaisSelecionadas.map((it) => Number(it)),
      depositos: this.depositosSelecionados,
    };
    this.service
      .get(filtro)
      .subscribe({
        next: (resultado) => {
          this.resultado = resultado;
          this.filtroGerado = filtro;
          this.carregando = false;
        },
        error: (e) => {
          this.carregando = false;
          this.erro = this.mensagem(e, 'Não foi possível gerar o relatório.');
        },
      });
  }

  /**
   * Clique numa celula com `detalhe` no catalogo: lista os documentos no modal. Faixa e filiais sao as que o usuario
   * escolheu ao gerar (nenhuma = todas; o backend as resolve como na consulta), e os depositos, no em producao, os que o
   * backend somou. Nada disso e o que esta marcado agora nos filtros.
   */
  abrirDetalhe(linha: NecessidadeProducaoLinha, detalhe: string | undefined): void {
    if (!this.resultado || !this.filtroGerado || !DETALHES_NECESSIDADE.includes(detalhe as DetalheNecessidade)) return;
    const filtro: NecessidadeProducaoDetalheFiltro = {
      itemCode: linha.itemCode,
      detalhe: detalhe as DetalheNecessidade,
      filiais: this.filtroGerado.filiais,
      itemDe: this.filtroGerado.itemDe,
      itemAte: this.filtroGerado.itemAte,
      ...(detalhe == 'EM_PRODUCAO' ? { depositos: this.resultado.depositos } : {}),
    };
    this.celula = { linha, filtro };
    this.detalhe = null;
    this.erroDetalhe = null;
    this.carregandoDetalhe = true;
    this.modalDetalhe?.openModal();
    this.service.getDetalhe(filtro).subscribe({
      next: (resposta) => {
        // Clique em outra celula antes de esta responder: descarta.
        if (this.celula?.filtro !== filtro) return;
        this.detalhe = resposta;
        this.carregandoDetalhe = false;
      },
      error: (e) => {
        if (this.celula?.filtro !== filtro) return;
        this.carregandoDetalhe = false;
        this.erroDetalhe = this.mensagem(e, 'Não foi possível carregar os documentos.');
      },
    });
  }

  abrirDetalheNovaAba(): void {
    if (!this.celula) return;
    const tree = this.router.createUrlTree([ROTA_DETALHE], {
      queryParams: queryParamsDetalhe(this.celula.filtro, this.celula.linha.itemName),
    });
    window.open(this.router.serializeUrl(tree), '_blank', 'noopener');
  }

  get tituloModal(): string {
    return this.celula ? `${tituloDetalhe(this.celula.filtro.detalhe)} · ${this.celula.linha.itemName}` : 'Documentos';
  }

  /** Na ordem que o backend mandou. Sem movimento = todas as quantidades zeradas, mesmo as de colunas ocultas. */
  get linhas(): NecessidadeProducaoLinha[] {
    return this.modelo.linhas;
  }

  /**
   * Produtos agrupados pela linha (U_linha_sustennutri), na ordem dos valores validos do SAP; sem
   * linha vai por ultimo. Dentro do grupo segue a ordem do backend.
   */
  get grupos(): GrupoLinhaProduto[] {
    return this.modelo.grupos;
  }

  /** Refeito so quando mudam o resultado, o filtro de "sem movimento" ou as colunas (identidade do array). */
  private get modelo(): ModeloTabela {
    const c = this.cacheModelo;
    if (c && c.resultado === this.resultado && c.ocultar === this.ocultarSemMovimento && c.colunas === this.colunas) return c.valor;
    const todas = this.resultado?.linhas ?? [];
    const linhas = this.ocultarSemMovimento ? todas.filter((it) => QUANTIDADES.some((id) => Number(LEITORES.get(id)!(it)) != 0)) : todas;
    const porLinha = new Map<string, { nome: string; ordem: number; linhas: NecessidadeProducaoLinha[] }>();
    linhas.forEach((it) => {
      const chave = it.linha ?? '';
      const grupo = porLinha.get(chave) ?? {
        nome: it.linhaNome || (it.linha ? it.linha.toUpperCase() : 'Sem linha'),
        ordem: it.linha ? it.linhaOrdem ?? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER,
        linhas: [],
      };
      grupo.linhas.push(it);
      porLinha.set(chave, grupo);
    });
    const grupos = [...porLinha.entries()]
      .sort(([, a], [, b]) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
      .map(([chave, grupo]) => ({
        chave, nome: grupo.nome, linhas: grupo.linhas, totais: this.somar(grupo.linhas), erros: this.contarErros(grupo.linhas),
      }));
    const valor = { linhas, grupos, total: this.somar(linhas), erros: this.contarErros(linhas) };
    this.cacheModelo = { resultado: this.resultado, ocultar: this.ocultarSemMovimento, colunas: this.colunas, valor };
    return valor;
  }

  /** Soma das linhas de cada coluna de quantidade visivel, por id. Calculada em erro fica fora da soma. */
  totais(linhas?: NecessidadeProducaoLinha[]): Map<string, number> {
    return linhas ? this.somar(linhas) : this.modelo.total;
  }

  private somar(linhas: NecessidadeProducaoLinha[]): Map<string, number> {
    return new Map(
      this.colunas
        .filter((it) => it.campo.tipo == 'QUANTIDADE')
        .map((it) => [it.campo.id, linhas.reduce((soma, linha) => soma + Number(it.ler(linha) || 0), 0)])
    );
  }

  trackByGrupo(_: number, grupo: GrupoLinhaProduto): string {
    return grupo.chave;
  }

  get resumoDepositos(): string {
    const usados = this.resultado?.depositos ?? [];
    return usados.length == this.depositos.length ? 'todos' : usados.join(', ');
  }

  get resumoFiliais(): string {
    const usadas = this.resultado?.filiais ?? [];
    return usadas.length == this.opcoesFiliais.length
      ? 'todas'
      : usadas.map((filial) => this.opcoesFiliais.find((it) => it.value == String(filial))?.description ?? filial).join(', ');
  }

  numero(valor: number | string | null): string {
    return FORMATO_NUMERO.format(Number(valor || 0));
  }

  /**
   * Filiais e depositos vem da mesma lista, mas nao se limitam: marcar uma filial nao esconde
   * deposito nenhum. Uma nova faixa so tira o que deixou de existir.
   */
  private montarOpcoes(): void {
    const porFilial = new Map<number, DepositoNecessidade[]>();
    this.depositos.forEach((it) => porFilial.set(it.filial, [...(porFilial.get(it.filial) ?? []), it]));

    // Filial 0 e deposito sem filial: nao tem venda para somar.
    this.opcoesFiliais = [...porFilial.entries()]
      .filter(([filial]) => filial != 0)
      .map(([filial, depositos]) => new Option(String(filial), this.nomeFilial(filial, depositos[0]?.filialNome)));
    const filiais = new Set(this.opcoesFiliais.map((it) => it.value));
    this.filiaisSelecionadas = this.filiaisSelecionadas.filter((it) => filiais.has(it));

    this.gruposDepositos = [...porFilial.keys()].map(
      (filial) =>
        new OptionGroup(
          this.nomeFilial(filial, porFilial.get(filial)[0]?.filialNome),
          porFilial.get(filial).map(
            (it) => new Option(it.whsCode, `${it.whsCode} - ${it.whsName}` + (it.estoque ? ` (${this.numero(it.estoque)})` : ''))
          )
        )
    );

    const disponiveis = new Set(this.gruposDepositos.flatMap((grupo) => grupo.options.map((it) => it.value)));
    this.depositosSelecionados = this.depositosSelecionados.filter((it) => disponiveis.has(it));
  }

  private nomeFilial(filial: number, nome: string | null | undefined): string {
    return filial ? `${filial} - ${nome ?? ''}` : 'Sem filial';
  }

  private faixaValida(): boolean {
    this.itemDe = (this.itemDe ?? '').trim().toUpperCase();
    this.itemAte = (this.itemAte ?? '').trim().toUpperCase();
    if (!this.itemDe || !this.itemAte) {
      this.alert.info('Informe o produto inicial e o final da faixa.');
      return false;
    }
    return true;
  }

  private mensagem(e: any, padrao: string): string {
    return e?.error?.mensagem || e?.error?.message || padrao;
  }
}
