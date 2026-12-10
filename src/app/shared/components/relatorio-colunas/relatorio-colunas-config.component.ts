import {
  ChangeDetectionStrategy, Component, ElementRef, EventEmitter, HostListener, OnInit, QueryList, ViewChild, ViewChildren, ViewEncapsulation,
} from '@angular/core';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { BsModalRef, BsModalService } from 'ngx-bootstrap/modal';
import { map, Observable, of, Subject, switchMap, takeUntil } from 'rxjs';
import { AlertService } from '../../service/alert.service';
import { aplicarLayout, calculadasDe, layoutDe } from './aplicar-layout';
import { mensagemErroVisao, validarNomeVisao } from './erros-visao';
import { corTexto, corValida } from './cores';
import {
  aparar, calcularLinha, compilar, formatarResultado, LIMITES, MENSAGEM_ERRO, ehErro, normalizarFormula, novoIdCalculada, ResultadoCalculo,
  tokenizar, usadaPor, validarCalculadas, ValidacaoCalculadas,
} from './formula';
import { CalculadaLayout, CatalogoRelatorio, ColunaLayout, ExibicaoVisao, LayoutRelatorio, VisaoDetalhe, VisaoRelatorio, VisaoResumo } from './relatorio-colunas.model';
import { RelatorioVisoesListaComponent } from './relatorio-visoes-lista.component';
import { RelatorioVisoesService } from './relatorio-visoes.service';

/** Classe do .modal-dialog: quase tela cheia (ver o scss). */
export const CLASSE_MODAL_COLUNAS = 'modal-colunas-config';

/** Id do titulo: nome acessivel do dialog. */
const ID_TITULO = 'relatorio-colunas-titulo';

/**
 * Abre o modal de colunas. Fundo e Esc ficam desligados no ngx-bootstrap e viram fechar() aqui; o
 * closeInterceptor cobre todo o resto que chama hide() (voltar do navegador, fechar pelo codigo) e e
 * o unico lugar que confirma o descarte de alteracoes.
 */
export function abrirConfigColunas(
  modal: BsModalService,
  estado: Pick<RelatorioColunasConfigComponent, 'relatorioId' | 'catalogo' | 'colunas'> &
    Partial<Pick<RelatorioColunasConfigComponent, 'calculadas' | 'amostra' | 'visao' | 'previaDe' | 'padraoCode' | 'definirPadrao' | 'padraoEmUso'>>
): BsModalRef<RelatorioColunasConfigComponent> {
  const ref: BsModalRef<RelatorioColunasConfigComponent> = modal.show(RelatorioColunasConfigComponent, {
    initialState: estado,
    class: CLASSE_MODAL_COLUNAS,
    ariaLabelledBy: ID_TITULO,
    ignoreBackdropClick: true,
    keyboard: false,
    closeInterceptor: () => ref.content!.autorizarFechamento(),
  });
  return ref;
}

/** Pedaco da formula para desenhar: referencia (chip) ou simbolo/numero/parentese. */
export interface Segmento {
  tipo: 'ref' | 'sim' | 'x';
  texto: string;
  id?: string;
  tipoRef?: 'fixo' | 'calc' | 'desconhecido';
}

/** Modal de colunas do relatorio: mostrar/ocultar e reordenar um rascunho; so "Salvar" grava. */
@Component({
  selector: 'app-relatorio-colunas-config',
  templateUrl: './relatorio-colunas-config.component.html',
  styleUrls: ['./relatorio-colunas-config.component.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class RelatorioColunasConfigComponent implements OnInit {
  /** Preenchidos pelo initialState do BsModalService. */
  relatorioId = '';
  catalogo: CatalogoRelatorio = { id: '', campos: [] };
  colunas: ColunaLayout[] = [];
  /** Calculadas ja salvas. */
  calculadas: CalculadaLayout[] = [];
  /** Valores de exemplo para a previa (id do campo -> valor), tipicamente a primeira linha dos dados; sem ela, valores neutros. */
  amostra: Record<string, number | string | null> | null = null;

  /** Visualizacao nomeada que a tela mostra agora (null = colunas pessoais/padrao do sistema) e se e so uma previa. */
  visao: VisaoResumo | null = null;
  /**
   * A visualizacao que a TELA esta so pre-visualizando (null = a tela mostra a minha padrao). Nao e a mesma coisa que `visao`
   * (a que o editor edita): depois de "Criar copia" o editor edita a copia e a previa continua sendo a original.
   */
  previaDe: VisaoResumo | null = null;
  /** Code da minha padrao (a de fundo quando ha previa na tela): salvar essa visualizacao atualiza o estado dela na tela. */
  padraoCode: string | null = null;

  /**
   * Quem grava a minha padrao (PUT /padrao). O relatorio que hospeda passa o dele, que serializa todas as escritas da padrao
   * (banner, lista, este modal) e aplica o resultado na tela; sem ele, chama o servico direto.
   */
  definirPadrao: (code: string | null) => Observable<VisaoRelatorio> = (code) => this.visoes.definirPadrao(this.relatorioId, code);
  /** Ha uma escrita da padrao em andamento em outro lugar (os botoes "usar como padrao" ficam desabilitados). */
  padraoEmUso: () => boolean = () => false;

  /** Layout gravado: o chamador aplica na tela. */
  readonly salvou = new EventEmitter<LayoutRelatorio>();
  /** A tela deve mostrar outra visualizacao (usar, previa) ou a mesma com versao nova. Previa nunca grava. */
  readonly exibir = new EventEmitter<ExibicaoVisao>();
  /** Excluida/privada a que a tela usava: a tela busca de novo a que vale (e mostra o aviso). */
  readonly recarregar = new EventEmitter<string | void>();
  /** A minha padrao mudou aqui (usar como padrao): o corpo completo do PUT /padrao, que a tela aplica (limpa previa e aviso). */
  readonly padraoDefinido = new EventEmitter<VisaoRelatorio>();
  /** So a padrao de fundo mudou (ex.: excluida atras de uma previa): a tela atualiza o estado dela sem perder a previa. */
  readonly padraoMudou = new EventEmitter<void>();
  /** "Sair da previa" a partir do modal. */
  readonly sairPrevia = new EventEmitter<void>();
  /** Excluiu a visualizacao que a tela so pre-visualizava: a tela volta a padrao. */
  readonly previaExcluida = new EventEmitter<void>();
  readonly idTitulo = ID_TITULO;

  /** Aba aberta: configurar o layout ou gerenciar as visualizacoes. */
  aba: 'configurar' | 'visoes' = 'configurar';
  /** A lista so carrega na primeira vez que a aba abre. */
  visitouVisoes = false;
  /** Copiando/trocando de visualizacao: bloqueia o editor. */
  trabalhando = false;
  /** Uma acao da aba Visualizacoes esta em andamento (usar/previa/renomear...): o editor fica bloqueado tambem. */
  listaOcupada = false;
  /**
   * O servidor tem outra versao do layout que o rascunho: Salvar fica desligado ate recarregar ou salvar como copia. A versao
   * do editor so muda junto com o layout dele (adotar o que o servidor devolveu), nunca por uma alteracao de nome/visibilidade.
   */
  conflito = false;
  readonly liberar = (): Promise<boolean> => this.liberarEdicao();
  /** Code do que a tela mostra (muda com usar/previa); o editor pode estar numa copia que ainda nao esta na tela. */
  private naTelaCode: string | null = null;
  private layoutSalvo: LayoutRelatorio = { v: 1, colunas: [], calculadas: [] };
  private cacheLayoutNova?: { chave: string; valor: LayoutRelatorio | null };
  rascunho: ColunaLayout[] = [];
  rascunhoCalc: CalculadaLayout[] = [];
  readonly limites = LIMITES;
  /** Cartoes abertos. */
  abertas = new Set<string>();
  /** Formula que recebe a paleta: a ultima em que o usuario clicou ou digitou. */
  ativa: string | null = null;
  erroExcluir: string | null = null;
  sugestoes: { id: string; rotulo: string; calculada: boolean }[] = [];
  sugestaoIdx = 0;
  sugestaoDe: string | null = null;
  private sugestaoPos = -1;
  private sugestaoIntervalo: { de: number; ate: number } | null = null;
  private selecao = new Map<string, number>();
  private cacheValidacao?: { chave: string; valor: ValidacaoCalculadas };
  private cachePrevia?: { chave: string; valor: Map<string, ResultadoCalculo> };
  salvando = false;
  erro: string | null = null;
  /** Texto do aria-live: onde a coluna foi parar apos mover. */
  aviso = '';

  @ViewChild(RelatorioVisoesListaComponent) private lista?: RelatorioVisoesListaComponent;
  @ViewChildren('linha') linhas?: QueryList<ElementRef<HTMLElement>>;

  private original = '';
  /** Pergunta de descarte em andamento: Esc, voltar e a navegacao do router compartilham a mesma resposta. */
  private decisao?: Promise<void>;
  private forcado = false;
  private fechamentoAutorizado = false;
  private readonly descartado = new Subject<void>();

  constructor(
    private modalRef: BsModalRef,
    public visoes: RelatorioVisoesService,
    private alert: AlertService,
    private host: ElementRef<HTMLElement>
  ) {}

  ngOnInit(): void {
    this.rascunhoCalc = this.calculadas.map((it) => ({ ...it }));
    this.rascunho = aplicarLayout(this.catalogo, layoutDe(this.colunas, this.rascunhoCalc));
    this.original = this.assinatura();
    this.layoutSalvo = layoutDe(this.rascunho, this.rascunhoCalc);
    this.naTelaCode = this.visao?.code ?? null;
    if (!this.padraoCode && !this.previaDe) this.padraoCode = this.visao?.code ?? null;
  }

  // ---------- visualizacoes ----------

  /** Sem permissao de editar a visualizacao aberta: so leitura, com "Criar copia". */
  get somenteLeitura(): boolean {
    // Previa nunca edita o original: so criar copia, definir como padrao ou sair.
    return this.editandoPrevia || (!!this.visao && !this.visao.podeEditar);
  }

  /** O editor esta na propria visualizacao em previa (nao numa copia dela). */
  get editandoPrevia(): boolean {
    return !this.editandoVisao && !!this.previaDe && this.visao?.code == this.previaDe.code;
  }

  /** Sessao do editor: cada layout carregado abre uma nova; resposta de PUT de sessao anterior nao mexe no editor. */
  private sessao = 0;

  /** Editando uma visualizacao escolhida na lista ("Editar"): Salvar vai para o PUT /{code}; "Cancelar edicao" volta ao que o editor tinha. */
  private edicao: { code: string; voltar: { visao: VisaoResumo | null; layout: LayoutRelatorio } } | null = null;

  get editandoVisao(): boolean {
    return !!this.edicao && this.visao?.code == this.edicao.code;
  }

  /** "Editar" na lista (o descarte ja foi confirmado): o editor passa a ser a visualizacao escolhida, com a versao do detalhe. */
  aoEditar(det: VisaoDetalhe): void {
    if (this.salvando || this.trabalhando) return;
    const voltar = this.editandoVisao ? this.edicao!.voltar : { visao: this.visao, layout: this.layoutSalvo };
    this.edicao = { code: det.visao.code, voltar };
    this.visao = det.visao;
    this.carregarLayout(det.layout);
    this.escolherAba('configurar');
    setTimeout(() => this.campo('aba-configurar')?.focus());
  }

  async cancelarEdicao(): Promise<void> {
    const e = this.edicao;
    if (!e || this.ocupado || !(await this.liberarEdicao()) || this.ocupado) return;
    this.edicao = null;
    this.visao = e.voltar.visao;
    this.carregarLayout(e.voltar.layout);
  }

  /** Modo em que a tela mostra a visualizacao `naTelaCode`. */
  private get modoNaTela(): 'padrao' | 'previa' {
    return this.previaDe && this.previaDe.code == this.naTelaCode ? 'previa' : 'padrao';
  }

  /** Escrita do editor ou acao da lista em andamento. */
  get ocupado(): boolean {
    return this.salvando || this.trabalhando || this.listaOcupada;
  }

  /** O editor esta gravando/trocando: a lista nao pode iniciar outra acao (Editar, usar...) por cima. */
  readonly editorOcupado = (): boolean => this.salvando || this.trabalhando;

  get bloqueado(): boolean {
    return this.salvando || this.trabalhando || this.listaOcupada || this.somenteLeitura;
  }

  aoOcupada(ocupada: boolean): void {
    this.listaOcupada = ocupada;
  }

  /** Antes de a lista excluir `v`: se o editor tem alteracoes nao salvas DESSA visualizacao, pergunta antes do DELETE. */
  readonly liberarExclusao = async (v: VisaoResumo): Promise<boolean> => (v.code == this.visao?.code ? this.liberarEdicao() : true);

  get atualCode(): string | null {
    return this.naTelaCode;
  }

  /** Layout do editor para "Nova visualizacao" (null se tem erro). Em cache: o input da lista nao pode mudar de identidade a cada ciclo. */
  get layoutNova(): LayoutRelatorio | null {
    const chave = JSON.stringify([this.rascunho.map((it) => [it.id, it.visivel, it.cor]), this.rascunhoCalc]);
    if (this.cacheLayoutNova?.chave != chave) {
      this.cacheLayoutNova = { chave, valor: this.validacao.valido ? layoutDe(this.rascunho, this.rascunhoCalc.map((it) => ({ ...it, nome: aparar(it.nome) }))) : null };
    }
    return this.cacheLayoutNova.valor;
  }

  escolherAba(aba: 'configurar' | 'visoes'): void {
    this.aba = aba;
    if (aba == 'visoes') this.visitouVisoes = true;
  }

  /** Setas, Home e End entre as duas abas. */
  aoTeclarAba(evento: KeyboardEvent): void {
    const destino = evento.key == 'ArrowRight' || evento.key == 'ArrowLeft' ? (this.aba == 'configurar' ? 'visoes' : 'configurar') : evento.key == 'Home' ? 'configurar' : evento.key == 'End' ? 'visoes' : null;
    if (!destino) return;
    evento.preventDefault();
    this.escolherAba(destino);
    setTimeout(() => this.campo('aba-' + destino)?.focus());
  }

  /** Antes de trocar o layout do editor: alteracoes nao salvas pedem confirmacao (a mesma pergunta do fechar). */
  async liberarEdicao(): Promise<boolean> {
    try {
      await this.confirmarDescarte();
      return true;
    } catch {
      return false;
    }
  }

  /** Poe um layout no editor como se tivesse acabado de abrir (nao fica "sujo"). */
  private carregarLayout(layout: LayoutRelatorio): void {
    this.sessao++;
    this.rascunhoCalc = calculadasDe(layout).map((it) => ({ ...it }));
    this.rascunho = aplicarLayout(this.catalogo, { ...layout, calculadas: this.rascunhoCalc });
    this.layoutSalvo = layoutDe(this.rascunho, this.rascunhoCalc);
    this.original = this.assinatura();
    this.conflito = false;
    this.abertas.clear();
    this.ativa = null;
    this.erroExcluir = null;
    this.erro = null;
    this.fecharSugestoes();
  }

  /** Virou a minha padrao (vinculada a original): o editor e a tela passam a ela com o corpo completo do PUT /padrao. */
  aoUsar(minha: VisaoRelatorio): void {
    if (!minha.visao) return;
    this.visao = minha.visao;
    this.previaDe = null;
    this.edicao = null; // trocou a padrao: nao ha mais para onde "cancelar" (o snapshot era da visualizacao anterior)
    this.padraoCode = minha.visao.code;
    this.naTelaCode = minha.visao.code;
    this.carregarLayout(minha.layout);
    this.padraoDefinido.emit(minha);
    this.escolherAba('configurar');
    // O foco nao pode ficar no botao da lista que acabou de sumir (painel oculto): vai para a aba escolhida.
    setTimeout(() => this.campo('aba-configurar')?.focus());
  }

  /** Previa: so a tela muda (nada e gravado) e o modal fecha. */
  aoPrevisualizar(det: VisaoDetalhe): void {
    this.visao = det.visao;
    this.previaDe = det.visao;
    this.naTelaCode = det.visao.code;
    this.carregarLayout(det.layout);
    this.exibir.emit({ visao: det.visao, layout: det.layout, modo: 'previa' });
    // O lock da lista acaba aqui (a previa ja foi aplicada): sem isto o closeInterceptor recusaria o fechar.
    this.listaOcupada = false;
    this.modalRef.hide();
  }

  /**
   * "Definir prévia como padrão" (PUT /padrao) sem sair do modal. Se o editor tem um rascunho (ex.: de uma copia), pergunta o
   * descarte ANTES: o editor passa a mostrar a visualizacao que virou padrao e o rascunho se perderia.
   */
  async definirPreviaComoPadrao(): Promise<void> {
    const visao = this.previaDe;
    if (!visao || this.trabalhando || this.padraoEmUso() || !(await this.liberarEdicao())) return;
    this.trabalhando = true;
    this.erro = null;
    this.definirPadrao(visao.code).pipe(takeUntil(this.descartado)).subscribe({
      next: (minha) => {
        this.trabalhando = false;
        this.aoUsar(minha);
      },
      error: (e) => {
        this.trabalhando = false;
        this.erro = mensagemErroVisao(e, 'Não foi possível definir a prévia como padrão.');
      },
    });
  }

  /** Confirma o descarte ANTES de a tela voltar a padrao: "continuar editando" mantem a tela, o editor e a previa como estavam. */
  async sairDaPrevia(): Promise<void> {
    if (this.ocupado || !(await this.liberarEdicao()) || this.ocupado) return;
    this.sairPrevia.emit();
    this.descartarEFechar();
  }

  /**
   * Nome/visibilidade (ou o PUT de metadados da lista) mudou a visualizacao do editor. O servidor devolve o layout dele: sem
   * alteracoes locais, o editor adota layout e versao juntos; com alteracoes, o rascunho fica e so adota a versao se o layout do
   * servidor for o mesmo da base do rascunho; senao, conflito (nunca versao nova com layout velho).
   */
  aoAtualizada(det: VisaoDetalhe): void {
    const resumo = det.visao;
    const padraoEmitida = this.adotarAtualizada(det);
    // A padrao mudou (nome, visibilidade, versao): o cache da tela a acompanha, mesmo com o editor em outra visualizacao ou com
    // uma previa na tela. A previa visivel e o rascunho do editor nao mudam.
    if (det.layout && resumo.code == this.padraoCode && !padraoEmitida) {
      this.exibir.emit({ visao: resumo, layout: det.layout, modo: 'padrao' });
    }
  }

  /** Aplica `det` ao editor (se for a visualizacao dele). Devolve true se ja avisou a tela como padrao. */
  private adotarAtualizada(det: VisaoDetalhe): boolean {
    const resumo = det.visao;
    if (!this.visao || resumo.code != this.visao.code) return false;
    const { versao, ...metadados } = resumo;
    this.visao = { ...this.visao, ...metadados };
    if (det.layout && !this.mesmoLayout(det.layout, this.layoutSalvo)) {
      if (!this.sujo) {
        this.visao = resumo;
        this.carregarLayout(det.layout);
      } else {
        this.conflito = true;
      }
    } else if (versao !== undefined) {
      // O layout do servidor e o da base do rascunho: a versao nova vale para ele.
      this.visao = { ...this.visao, versao };
    }
    if (this.visao.code == this.naTelaCode && !this.conflito) {
      const modo = this.modoNaTela;
      this.exibir.emit({ visao: this.visao, layout: this.layoutSalvo, modo });
      return modo == 'padrao';
    }
    return false;
  }

  private mesmoLayout(a: LayoutRelatorio, b: LayoutRelatorio): boolean {
    const norm = (l: LayoutRelatorio) => {
      const calc = calculadasDe(l);
      return JSON.stringify([aplicarLayout(this.catalogo, { ...l, calculadas: calc }).map((it) => [it.id, it.visivel, it.cor]), calc]);
    };
    return norm(a) == norm(b);
  }

  /** Descarta o rascunho e busca a versao atual (com confirmacao se ha alteracoes). */
  async recarregarVisao(): Promise<void> {
    const visao = this.visao;
    const sessao = this.sessao;
    // Depois da pergunta o editor pode ter mudado (lista, outra acao): revalida o lock e a sessao.
    if (!visao || this.ocupado || !(await this.liberarEdicao()) || this.ocupado || sessao != this.sessao) return;
    this.trabalhando = true;
    this.visoes.obter(this.relatorioId, visao.code).pipe(takeUntil(this.descartado)).subscribe({
      next: (det) => {
        this.trabalhando = false;
        if (sessao != this.sessao) return;
        this.visao = det.visao;
        this.carregarLayout(det.layout);
        if (det.visao.code == this.naTelaCode) this.exibir.emit({ visao: det.visao, layout: det.layout, modo: this.modoNaTela });
      },
      error: (e) => {
        this.trabalhando = false;
        this.erro = mensagemErroVisao(e, 'Não foi possível recarregar a visualização.');
      },
    });
  }

  /** Conflito: guarda o rascunho como uma visualizacao nova, privada, minha (o editor passa a ela). */
  async salvarComoCopia(): Promise<void> {
    const layout = this.layoutNova;
    const sessao = this.sessao;
    if (!layout || this.ocupado) return;
    const r = await (this.alert as any).confirmWithInput('Nome da cópia', 'text', { inputLabel: 'Nome da visualização', inputValue: `${this.visao?.nome ?? ''} (cópia)`, confirmButtonText: 'Salvar cópia' });
    if (!r?.isConfirmed || this.ocupado || sessao != this.sessao) return; // o editor mudou durante a pergunta
    const nome = aparar(String(r.value));
    const invalido = validarNomeVisao(nome);
    if (invalido) {
      this.erro = invalido;
      return;
    }
    this.trabalhando = true;
    this.erro = null;
    this.visoes.criar(this.relatorioId, { nome, visibilidade: 'PRIVADA', layout }).pipe(takeUntil(this.descartado)).subscribe({
      next: (det) => {
        this.trabalhando = false;
        this.visao = det.visao;
        this.carregarLayout(det.layout);
        this.aviso = `Cópia "${det.visao.nome}" criada com as suas alterações.`;
      },
      error: (e) => {
        this.trabalhando = false;
        this.erro = mensagemErroVisao(e, 'Não foi possível salvar a cópia.');
      },
    });
  }

  /**
   * Excluida: so fecha o editor se a excluida e a que ele esta editando (o descarte foi confirmado antes do DELETE). Se era a
   * que a tela mostra, a tela recarrega; se era so a padrao de fundo (atras de uma previa), so o estado da tela e atualizado.
   */
  aoExcluida(resumo: VisaoResumo): void {
    // Sem fallback velho: excluida a visualizacao para onde "cancelar edicao" voltaria, o modo de edicao simplesmente acaba.
    if (this.edicao?.voltar.visao?.code == resumo.code) this.edicao = null;
    if (resumo.code == this.padraoCode) this.padraoCode = null;
    if (resumo.code == this.previaDe?.code) this.previaExcluida.emit();
    if (resumo.code == this.visao?.code) {
      this.recarregar.emit();
      this.descartarEFechar();
    } else if (resumo.code == this.naTelaCode) {
      this.naTelaCode = null;
      this.previaDe = null;
      this.recarregar.emit();
    } else if (resumo.padrao) {
      this.padraoMudou.emit();
    }
  }

  /** Somente leitura: cria uma copia minha e o editor passa a ela (a tela so muda se o usuario a usar). */
  async criarCopia(): Promise<void> {
    if (!this.visao || this.ocupado) return;
    const origem = this.visao;
    const sessao = this.sessao;
    const r = await (this.alert as any).confirmWithInput('Nome da cópia', 'text', { inputLabel: 'Nome da visualização', inputValue: `${origem.nome} (cópia)`, confirmButtonText: 'Criar cópia' });
    if (!r?.isConfirmed || this.ocupado || sessao != this.sessao) return;
    this.trabalhando = true;
    this.erro = null;
    this.visoes.copiar(this.relatorioId, origem.code, String(r.value).trim()).subscribe({
      next: (det) => {
        this.trabalhando = false;
        this.visao = det.visao;
        this.carregarLayout(det.layout);
        this.aviso = `Cópia "${det.visao.nome}" criada. Edite e salve; use "Usar como padrão" na aba Visualizações para aplicá-la.`;
      },
      error: (e) => {
        this.trabalhando = false;
        this.erro = mensagemErroVisao(e, 'Não foi possível criar a cópia.');
      },
    });
  }

  get sujo(): boolean {
    return this.assinatura() != this.original;
  }

  rotulo(id: string): string {
    return this.rascunhoCalc.find((it) => it.id == id)?.nome || this.catalogo.campos.find((it) => it.id == id)?.rotulo || id;
  }

  ehCalculada(id: string): boolean {
    return this.rascunhoCalc.some((it) => it.id == id);
  }

  // ---------- colunas calculadas ----------

  get quantidades(): { id: string; rotulo: string }[] {
    return this.catalogo.campos.filter((it) => it.tipo == 'QUANTIDADE');
  }

  get validacao(): ValidacaoCalculadas {
    const chave = JSON.stringify(this.rascunhoCalc);
    if (this.cacheValidacao?.chave != chave) {
      const reservados = ['Produto', ...this.catalogo.campos.map((it) => it.rotulo)];
      this.cacheValidacao = { chave, valor: validarCalculadas(this.rascunhoCalc, this.quantidades, reservados) };
    }
    return this.cacheValidacao.valor;
  }

  errosDe(id: string): string[] {
    return this.validacao.porColuna.get(id) ?? [];
  }

  aberta(id: string): boolean {
    return this.abertas.has(id);
  }

  alternar(id: string): void {
    if (this.abertas.has(id)) {
      this.abertas.delete(id);
      if (this.ativa == id) this.ativa = null;
    } else this.abertas.add(id);
  }

  nova(): void {
    if (this.bloqueado || this.rascunhoCalc.length >= LIMITES.calculadas) return;
    const usados = new Set(this.rascunhoCalc.map((it) => it.nome.toLowerCase()));
    let n = this.rascunhoCalc.length + 1;
    while (usados.has(`calculada ${n}`)) n++;
    const coluna: CalculadaLayout = { id: novoIdCalculada(), nome: `Calculada ${n}`, formula: '', cor: null, casas: 2 };
    this.rascunhoCalc.push(coluna);
    this.rascunho.push({ id: coluna.id, visivel: true, cor: null });
    this.abertas.add(coluna.id);
    this.ativa = coluna.id;
    this.erroExcluir = null;
    this.aviso = `Coluna ${coluna.nome} criada.`;
    setTimeout(() => this.campo('calc-nome-' + coluna.id)?.focus());
  }

  excluir(coluna: CalculadaLayout): void {
    if (this.bloqueado) return;
    const usam = usadaPor(this.rascunhoCalc, coluna.id);
    if (usam.length) {
      this.erroExcluir = `Não dá para excluir "${coluna.nome}": ela é usada em ${usam.map((it) => `"${it.nome || '(sem nome)'}"`).join(', ')}. Altere ${usam.length > 1 ? 'essas fórmulas' : 'essa fórmula'} primeiro.`;
      return;
    }
    this.erroExcluir = null;
    this.rascunhoCalc = this.rascunhoCalc.filter((it) => it.id != coluna.id);
    this.rascunho = this.rascunho.filter((it) => it.id != coluna.id);
    this.abertas.delete(coluna.id);
    if (this.ativa == coluna.id) this.ativa = null;
    this.aviso = `Coluna ${coluna.nome} excluída.`;
  }

  corPadrao(coluna: CalculadaLayout): void {
    if (!this.bloqueado) coluna.cor = null;
  }

  aoEscolherCor(coluna: CalculadaLayout, evento: Event): void {
    const cor = (evento.target as HTMLInputElement).value;
    if (!this.bloqueado && corValida(cor)) coluna.cor = cor.toLowerCase();
  }

  /** Estilo do chip de uma referencia: a cor da coluna calculada, com texto de contraste. */
  estiloChip(id: string): Record<string, string> | null {
    const cor = this.rascunhoCalc.find((it) => it.id == id)?.cor;
    return corValida(cor) ? { 'background-color': cor, color: corTexto(cor), 'border-color': cor } : null;
  }

  segmentos(formula: string): Segmento[] {
    return tokenizar(formula).map((t) =>
      t.k == 'ref'
        ? { tipo: 'ref', id: t.id, texto: t.texto, tipoRef: this.ehCalculada(t.id) ? 'calc' : this.quantidades.some((q) => q.id == t.id) ? 'fixo' : 'desconhecido' }
        : { tipo: t.k == 'x' ? 'x' : 'sim', texto: t.texto }
    ) as Segmento[];
  }

  /** Resultado de cada calculada para a linha de exemplo; recalcula quando a formula muda. */
  private get previa(): Map<string, ResultadoCalculo> {
    const chave = JSON.stringify([this.rascunhoCalc, this.amostra]);
    if (this.cachePrevia?.chave != chave) {
      const mapa = this.mapaAmostra();
      this.cachePrevia = { chave, valor: calcularLinha(compilar(this.rascunhoCalc), (id) => mapa.get(id)) };
    }
    return this.cachePrevia.valor;
  }

  /** Formula vazia ou com erro: a previa nao avalia, so a validacao fala. */
  previaDisponivel(coluna: CalculadaLayout): boolean {
    return !this.validacao.formulaInvalida.has(coluna.id);
  }

  textoPrevia(coluna: CalculadaLayout): string {
    if (!this.previaDisponivel(coluna)) return '—';
    const r = this.previa.get(coluna.id);
    return ehErro(r) ? MENSAGEM_ERRO[r.erro] : formatarResultado(r, coluna.casas);
  }

  previaComErro(coluna: CalculadaLayout): boolean {
    return this.previaDisponivel(coluna) && ehErro(this.previa.get(coluna.id));
  }

  /** "Estoque = 120 · Pedido = 30": os valores de exemplo dos campos que a formula usa. */
  valoresUsados(coluna: CalculadaLayout): string {
    if (!this.previaDisponivel(coluna)) return '';
    const ids = [...new Set(this.segmentos(coluna.formula).flatMap((it) => (it.tipo == 'ref' ? [it.id!] : [])))];
    return ids
      .map((id) => {
        const r = this.ehCalculada(id) ? this.previa.get(id) : this.valorAmostra(id);
        const calc = this.rascunhoCalc.find((it) => it.id == id);
        return `${this.rotulo(id)} = ${ehErro(r) ? '—' : formatarResultado(r, calc ? calc.casas : 2)}`;
      })
      .join(' · ');
  }

  get origemAmostra(): string {
    return this.amostra ? 'primeira linha dos dados' : 'valores de exemplo';
  }

  /** So os campos QUANTIDADE do catalogo, na chave do catalogo: nada de amostra[id] com id arbitrario. */
  private mapaAmostra(): Map<string, number | string | null> {
    const amostra = this.amostra;
    return new Map(
      this.quantidades.map((it, i) => [
        it.id,
        !amostra ? (i + 1) * 10 : Object.prototype.hasOwnProperty.call(amostra, it.id) ? amostra[it.id] : null,
      ])
    );
  }

  private valorAmostra(id: string): ResultadoCalculo {
    const v = this.mapaAmostra().get(id);
    return typeof v == 'number' && Number.isFinite(v) ? v : { erro: 'SEM_VALOR' };
  }

  // ---------- editor de formula ----------

  /** Lembra onde esta o cursor: o clique na paleta tira o foco do textarea. */
  aoFocarFormula(coluna: CalculadaLayout, evento: Event): void {
    this.ativa = coluna.id;
    this.guardarCursor(coluna.id, evento.target as HTMLTextAreaElement);
  }

  guardarCursor(id: string, el: HTMLTextAreaElement): void {
    this.selecao.set(id, el.selectionStart ?? el.value.length);
  }

  /** Clique ou seta moveu o cursor: com a lista aberta ela e refeita para a nova posicao (ou fecha). */
  aoMoverCursor(coluna: CalculadaLayout, evento: Event): void {
    const el = evento.target as HTMLTextAreaElement;
    // Sempre grava o cursor (seta para cima/baixo tambem o move); so a lista aberta ignora essas teclas.
    this.guardarCursor(coluna.id, el);
    if (['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes((evento as KeyboardEvent).key)) return;
    if (this.sugestaoDe == coluna.id && (el.selectionStart != this.sugestaoPos || el.selectionStart != el.selectionEnd)) {
      this.sugerir(coluna, el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length);
    }
  }

  aoDigitar(coluna: CalculadaLayout, evento: Event): void {
    if (this.bloqueado) return;
    const el = evento.target as HTMLTextAreaElement;
    const pos = el.selectionStart ?? el.value.length;
    const limpo = normalizarFormula(el.value);
    if (limpo != el.value) {
      el.value = limpo;
      el.setSelectionRange(pos, pos);
    }
    coluna.formula = limpo;
    this.selecao.set(coluna.id, pos);
    this.sugerir(coluna, limpo, pos, el.selectionEnd ?? pos);
  }

  /**
   * Cursor logo depois de "{abc" sem fechar: oferece os campos que combinam. A lista guarda o trecho que vai trocar
   * (de "{" ate o fim da referencia, inclusive o que vem depois do cursor): escolher substitui a referencia inteira.
   */
  private sugerir(coluna: CalculadaLayout, texto: string, pos: number, fim: number): void {
    if (pos != fim) return this.fecharSugestoes();
    const antes = texto.slice(0, pos);
    const abre = antes.lastIndexOf('{');
    if (abre < 0 || antes.indexOf('}', abre) >= 0) return this.fecharSugestoes();
    const prefixo = antes.slice(abre + 1).toLowerCase();
    const sufixo = /^[A-Za-z0-9_]*\}?/.exec(texto.slice(pos))![0];
    const opcoes = [...this.quantidades.map((it) => ({ id: it.id, rotulo: it.rotulo, calculada: false })),
      ...this.rascunhoCalc.filter((it) => it.id != coluna.id).map((it) => ({ id: it.id, rotulo: it.nome || it.id, calculada: true }))];
    this.sugestoes = opcoes.filter((it) => it.id.toLowerCase().includes(prefixo) || it.rotulo.toLowerCase().includes(prefixo));
    this.sugestaoIdx = 0;
    this.sugestaoDe = this.sugestoes.length ? coluna.id : null;
    this.sugestaoPos = pos;
    this.sugestaoIntervalo = this.sugestoes.length ? { de: abre, ate: pos + sufixo.length } : null;
  }

  fecharSugestoes(): void {
    this.sugestoes = [];
    this.sugestaoDe = null;
    this.sugestaoIntervalo = null;
  }

  idSugestao(colunaId: string, indice: number): string {
    return `calc-sug-${colunaId}-${indice}`;
  }

  aoTeclarFormula(coluna: CalculadaLayout, evento: KeyboardEvent): void {
    if (this.sugestaoDe != coluna.id || !this.sugestoes.length) return;
    const total = this.sugestoes.length;
    if (evento.key == 'ArrowDown' || evento.key == 'ArrowUp') {
      evento.preventDefault();
      this.sugestaoIdx = (this.sugestaoIdx + (evento.key == 'ArrowDown' ? 1 : total - 1)) % total;
      // A opcao ativa fica visivel na lista com rolagem.
      setTimeout(() => this.campo(this.idSugestao(coluna.id, this.sugestaoIdx))?.scrollIntoView?.({ block: 'nearest' }));
    } else if (evento.key == 'Enter' || evento.key == 'Tab') {
      evento.preventDefault();
      this.escolherSugestao(coluna, this.sugestoes[this.sugestaoIdx].id);
    } else if (evento.key == 'Escape') {
      // So fecha a lista: o Esc nao chega ao modal.
      evento.preventDefault();
      evento.stopPropagation();
      this.fecharSugestoes();
    }
  }

  escolherSugestao(coluna: CalculadaLayout, id: string): void {
    const intervalo = this.sugestaoIntervalo;
    this.fecharSugestoes();
    // O trecho ainda tem que ser uma referencia comecando em "{"; senao a formula mudou por fora e nao se mexe.
    if (!intervalo || coluna.formula[intervalo.de] != '{') return;
    this.colocar(coluna, intervalo.de, intervalo.ate, `{${id}}`);
  }

  /** Paleta: insere no cursor da formula ativa, com espacos em volta dos campos e operadores. */
  inserir(texto: string, campo = false): void {
    const coluna = this.rascunhoCalc.find((it) => it.id == this.ativa);
    if (this.bloqueado || !coluna) return;
    // O cursor vivo do textarea manda; o guardado so vale se o textarea nao existe.
    const vivo = (this.campo('calc-formula-' + coluna.id) as HTMLTextAreaElement | null)?.selectionStart;
    const pos = Math.min(vivo ?? this.selecao.get(coluna.id) ?? coluna.formula.length, coluna.formula.length);
    const antes = coluna.formula.slice(0, pos);
    const depois = coluna.formula.slice(pos);
    const espaco = campo || '+-*/'.includes(texto);
    const ins = (espaco && antes && !antes.endsWith(' ') && !antes.endsWith('(') ? ' ' : '') + texto + (espaco && !depois.startsWith(' ') && !depois.startsWith(')') ? ' ' : '');
    this.colocar(coluna, pos, pos, ins);
  }

  private colocar(coluna: CalculadaLayout, de: number, ate: number, texto: string): void {
    coluna.formula = coluna.formula.slice(0, de) + texto + coluna.formula.slice(ate);
    const cursor = de + texto.length;
    this.selecao.set(coluna.id, cursor);
    const el = this.campo('calc-formula-' + coluna.id) as HTMLTextAreaElement | null;
    if (el) el.value = coluna.formula;
    setTimeout(() => {
      const alvo = this.campo('calc-formula-' + coluna.id) as HTMLTextAreaElement | null;
      alvo?.focus();
      alvo?.setSelectionRange(cursor, cursor);
    });
  }

  private campo(id: string): HTMLElement | null {
    return this.host.nativeElement.querySelector('#' + id);
  }

  mover(indice: number, delta: number): void {
    const destino = indice + delta;
    if (this.bloqueado || destino < 0 || destino >= this.rascunho.length) return;
    moveItemInArray(this.rascunho, indice, destino);
    this.anunciar(destino);
  }

  soltar(evento: CdkDragDrop<ColunaLayout[]>): void {
    if (this.bloqueado || evento.previousIndex == evento.currentIndex) return;
    moveItemInArray(this.rascunho, evento.previousIndex, evento.currentIndex);
    this.anunciar(evento.currentIndex);
  }

  /** Alt + seta cima/baixo na linha focada: o mesmo que os botoes. Seta sozinha continua rolando a lista. */
  aoTeclar(evento: KeyboardEvent, indice: number): void {
    if (this.bloqueado || !evento.altKey || (evento.key != 'ArrowUp' && evento.key != 'ArrowDown')) return;
    evento.preventDefault();
    this.moverFocando(indice, evento.key == 'ArrowUp' ? -1 : 1);
  }

  /** Mover e devolver o foco a linha movida: o botao que clicou pode ter ficado desabilitado (primeira/ultima). */
  moverFocando(indice: number, delta: number): void {
    this.mover(indice, delta);
    const destino = indice + delta;
    setTimeout(() => this.linhas?.get(destino)?.nativeElement.focus());
  }

  restaurarPadrao(): void {
    if (this.bloqueado) return;
    this.rascunho = aplicarLayout(this.catalogo, null);
    this.rascunhoCalc = [];
    this.abertas.clear();
    this.ativa = null;
    this.erroExcluir = null;
    this.aviso = 'Colunas restauradas para o padrão, sem colunas calculadas. Clique em Salvar para gravar.';
  }

  salvar(): void {
    if (this.bloqueado || this.conflito || !this.validacao.valido) return;
    this.salvando = true;
    this.erro = null;
    const layout = layoutDe(this.rascunho, this.rascunhoCalc.map((it) => ({ ...it, nome: aparar(it.nome) })));
    const visao = this.visao;
    const sessao = this.sessao;
    this.gravar(visao, layout).pipe(takeUntil(this.descartado)).subscribe({
      next: ({ gravado, visaoNova }) => {
        this.salvando = false;
        // Resposta de outra sessao do editor (ele ja carregou outra visualizacao): so a tela e atualizada, o editor nao muda.
        const atual = sessao == this.sessao;
        if (atual) {
          this.original = this.assinatura();
          this.layoutSalvo = gravado;
          if (visaoNova) this.visao = visaoNova;
          if (visaoNova && this.previaDe?.code == visaoNova.code) this.previaDe = visaoNova;
        }
        if (!visao && visaoNova) this.naTelaCode = visaoNova.code;
        // Colunas pessoais (sem visualizacao) ou a visualizacao que esta na tela: a tela passa a mostrar o gravado.
        let padraoEmitida = false;
        if (!visao || visao.code == this.naTelaCode) {
          this.salvou.emit(gravado);
          if (visaoNova) {
            const modo = this.modoNaTela;
            this.exibir.emit({ visao: visaoNova, layout: gravado, modo });
            padraoEmitida = modo == 'padrao';
          }
        }
        // A padrao por tras de uma previa (ou a propria previa, quando e a mesma): a tela atualiza o estado (layout+versao) dela
        // sem trocar a previa visivel.
        if (visaoNova && visao && visao.code == this.padraoCode && !padraoEmitida) {
          this.exibir.emit({ visao: visaoNova, layout: gravado, modo: 'padrao' });
        }
        if (atual) this.modalRef.hide();
      },
      error: (e) => {
        this.salvando = false;
        if (sessao != this.sessao) return; // erro de outra sessao do editor: nao marca conflito na atual
        this.erro = mensagemErroVisao(e, 'Não foi possível salvar as colunas.');
        // Lista velha (404/409): recarrega; o rascunho do editor fica como esta.
        if (visao && (e?.status == 404 || e?.status == 409)) this.lista?.recarregar(false);
        if (e?.status == 409 && e?.error?.erro != 'nome_em_uso' && e?.error?.erro != 'padrao_alterado' && visao) this.conflito = true;
        // 409 padrao_alterado: a minha padrao mudou em outra aba, este editor esta velho. A tela busca a que vale
        // (e mostra a mensagem) e o modal fecha, sem gravar nada.
        if (e?.error?.erro == 'padrao_alterado') {
          this.recarregar.emit(this.erro);
          this.descartarEFechar();
        }
      },
    });
  }

  /** Visualizacao nomeada: PUT /visoes/{code} com a versao que o usuario viu; sem visualizacao: colunas pessoais (PUT /minha). */
  private gravar(visao: VisaoResumo | null, layout: LayoutRelatorio): Observable<{ gravado: LayoutRelatorio; visaoNova?: VisaoResumo }> {
    // PUT /minha: grava na minha padrao ou cria "Minha visualizacao" e a torna padrao (a resposta traz `visao`).
    if (!visao) return this.visoes.salvar(this.relatorioId, layout).pipe(map((r) => ({ gravado: r?.layout ?? layout, visaoNova: r?.visao ?? undefined })));
    // Sem versao na mao (o backend nao mandou no /minha): busca a atual agora.
    const versao$: Observable<number> = visao.versao !== undefined ? of(visao.versao) : this.visoes.obter(this.relatorioId, visao.code).pipe(map((d) => d.visao.versao ?? 0));
    return versao$.pipe(
      switchMap((versao) => this.visoes.atualizar(this.relatorioId, visao.code, { versao, layout })),
      map((r) => ({ gravado: r?.layout ?? layout, visaoNova: r?.visao ?? { ...visao, versao: (visao.versao ?? 0) + 1 } }))
    );
  }

  fechar(): void {
    if (!this.salvando) this.modalRef.hide();
  }

  /** closeInterceptor: sem alteracoes fecha; com alteracoes, so se o usuario confirmar o descarte. */
  confirmarFechamento(): Promise<void> {
    if (this.forcado) return Promise.resolve();
    // Autorizar FECHAR: com PUT ou acao da lista em andamento o modal nao fecha.
    if (this.salvando || this.listaOcupada) return Promise.reject(new Error('ocupado'));
    return this.confirmarDescarte();
  }

  /**
   * So a pergunta "descartar alteracoes?" (sem olhar o lock): usar/previa/excluir com o editor sujo perguntam ANTES de a lista
   * travar. O interceptor do modal e o canDeactivate da rota podem perguntar juntos: uma pergunta so, mesma resposta.
   */
  private confirmarDescarte(): Promise<void> {
    if (this.forcado || !this.sujo) return Promise.resolve();
    this.decisao ??= this.perguntarDescarte().finally(() => (this.decisao = undefined));
    return this.decisao;
  }

  /**
   * closeInterceptor: so UMA chamada autoriza a transicao de fechar (duas, ex. dois popstate, fariam o
   * ngx-bootstrap descontar o contador de modais abertos duas vezes). As demais recusam, sem efeito.
   */
  async autorizarFechamento(): Promise<void> {
    if (this.fechamentoAutorizado) throw new Error('fechamento ja autorizado');
    await this.confirmarFechamento();
    if (this.fechamentoAutorizado) throw new Error('fechamento ja autorizado');
    this.fechamentoAutorizado = true;
  }

  private async perguntarDescarte(): Promise<void> {
    const resposta = await this.alert.escolher(
      'Você alterou as colunas e não salvou. Descartar as alterações?',
      'Descartar alterações',
      'Continuar editando',
      'Alterações não salvas',
      false // so dois botoes: Cancelar faria o mesmo que "Continuar editando"
    );
    if (!resposta.isConfirmed) throw new Error('descarte recusado');
  }

  /** Fecha sem confirmar, mesmo salvando: a tela que abriu o modal esta saindo. Um PUT tardio nao faz mais nada. */
  descartarEFechar(): void {
    this.forcado = true;
    this.descartado.next();
    this.modalRef.hide();
  }

  @HostListener('document:keydown.escape', ['$event'])
  aoApertarEsc(evento?: Event): void {
    // Com o alerta de confirmacao aberto o Esc e dele; com a lista de sugestoes aberta, ou ja tratado por quem
    // fechou a lista, o Esc so fecha a lista; tambem nao vale no meio de uma composicao de texto (IME).
    if (this.decisao || this.sugestaoDe || evento?.defaultPrevented || (evento as KeyboardEvent | undefined)?.isComposing) return;
    this.fechar();
  }

  /**
   * Fundo = a propria .modal, fora do dialog. So conta como clique no fundo se o botao desceu E subiu no fundo: o clique
   * sintetico de quem arrasta de dentro do dialog (selecionar texto, soltar uma coluna) ate o fundo nao fecha nada.
   */
  private fundoPressionado = false;
  private fundoSolto = false;

  @HostListener('document:mousedown', ['$event'])
  aoPressionar(evento: MouseEvent): void {
    this.fundoPressionado = this.ehFundo(evento);
    this.fundoSolto = false;
  }

  @HostListener('document:mouseup', ['$event'])
  aoSoltar(evento: MouseEvent): void {
    this.fundoSolto = this.ehFundo(evento);
  }

  @HostListener('document:click', ['$event'])
  aoClicar(evento: MouseEvent): void {
    const valeu = this.fundoPressionado && this.fundoSolto && this.ehFundo(evento);
    this.fundoPressionado = false;
    this.fundoSolto = false;
    if (valeu) this.fechar();
  }

  /** Alvo e a .modal deste dialog e o ponto esta na area do fundo, nao na barra de rolagem da propria .modal. */
  private ehFundo(evento: MouseEvent): boolean {
    const alvo = evento.target as HTMLElement | null;
    return !!alvo?.classList?.contains('modal') && alvo.contains(this.host.nativeElement)
      && evento.offsetX < alvo.clientWidth && evento.offsetY < alvo.clientHeight;
  }

  private anunciar(indice: number): void {
    this.aviso = `${this.rotulo(this.rascunho[indice].id)}, posição ${indice + 1} de ${this.rascunho.length}`;
  }

  private assinatura(): string {
    return JSON.stringify([this.rascunho.map((it) => [it.id, it.visivel]), this.rascunhoCalc]);
  }
}
