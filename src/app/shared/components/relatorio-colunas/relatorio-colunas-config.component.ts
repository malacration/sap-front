import {
  ChangeDetectionStrategy, Component, ElementRef, EventEmitter, HostListener, OnInit, QueryList, ViewChildren, ViewEncapsulation,
} from '@angular/core';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { BsModalRef, BsModalService } from 'ngx-bootstrap/modal';
import { Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../service/alert.service';
import { aplicarLayout, layoutDe } from './aplicar-layout';
import { corTexto, corValida } from './cores';
import {
  aparar, calcularLinha, compilar, formatarResultado, LIMITES, MENSAGEM_ERRO, ehErro, normalizarFormula, novoIdCalculada, ResultadoCalculo,
  tokenizar, usadaPor, validarCalculadas, ValidacaoCalculadas,
} from './formula';
import { CalculadaLayout, CatalogoRelatorio, ColunaLayout, LayoutRelatorio } from './relatorio-colunas.model';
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
    Partial<Pick<RelatorioColunasConfigComponent, 'calculadas' | 'amostra'>>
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

  /** Layout gravado: o chamador aplica na tela. */
  readonly salvou = new EventEmitter<LayoutRelatorio>();
  readonly idTitulo = ID_TITULO;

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

  @ViewChildren('linha') linhas?: QueryList<ElementRef<HTMLElement>>;

  private original = '';
  /** Pergunta de descarte em andamento: Esc, voltar e a navegacao do router compartilham a mesma resposta. */
  private decisao?: Promise<void>;
  private forcado = false;
  private fechamentoAutorizado = false;
  private readonly descartado = new Subject<void>();

  constructor(
    private modalRef: BsModalRef,
    private visoes: RelatorioVisoesService,
    private alert: AlertService,
    private host: ElementRef<HTMLElement>
  ) {}

  ngOnInit(): void {
    this.rascunhoCalc = this.calculadas.map((it) => ({ ...it }));
    this.rascunho = aplicarLayout(this.catalogo, layoutDe(this.colunas, this.rascunhoCalc));
    this.original = this.assinatura();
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
    if (this.salvando || this.rascunhoCalc.length >= LIMITES.calculadas) return;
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
    if (this.salvando) return;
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
    if (!this.salvando) coluna.cor = null;
  }

  aoEscolherCor(coluna: CalculadaLayout, evento: Event): void {
    const cor = (evento.target as HTMLInputElement).value;
    if (!this.salvando && corValida(cor)) coluna.cor = cor.toLowerCase();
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
    if (this.salvando) return;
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
    if (this.salvando || !coluna) return;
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
    if (this.salvando || destino < 0 || destino >= this.rascunho.length) return;
    moveItemInArray(this.rascunho, indice, destino);
    this.anunciar(destino);
  }

  soltar(evento: CdkDragDrop<ColunaLayout[]>): void {
    if (this.salvando || evento.previousIndex == evento.currentIndex) return;
    moveItemInArray(this.rascunho, evento.previousIndex, evento.currentIndex);
    this.anunciar(evento.currentIndex);
  }

  /** Alt + seta cima/baixo na linha focada: o mesmo que os botoes. Seta sozinha continua rolando a lista. */
  aoTeclar(evento: KeyboardEvent, indice: number): void {
    if (this.salvando || !evento.altKey || (evento.key != 'ArrowUp' && evento.key != 'ArrowDown')) return;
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
    if (this.salvando) return;
    this.rascunho = aplicarLayout(this.catalogo, null);
    this.rascunhoCalc = [];
    this.abertas.clear();
    this.ativa = null;
    this.erroExcluir = null;
    this.aviso = 'Colunas restauradas para o padrão, sem colunas calculadas. Clique em Salvar para gravar.';
  }

  salvar(): void {
    if (this.salvando || !this.validacao.valido) return;
    this.salvando = true;
    this.erro = null;
    const layout = layoutDe(this.rascunho, this.rascunhoCalc.map((it) => ({ ...it, nome: aparar(it.nome) })));
    this.visoes.salvar(this.relatorioId, layout).pipe(takeUntil(this.descartado)).subscribe({
      next: (visao) => {
        this.salvando = false;
        this.original = this.assinatura();
        this.salvou.emit(visao?.layout ?? layout);
        this.modalRef.hide();
      },
      error: (e) => {
        this.salvando = false;
        this.erro = e?.error?.mensagem || e?.error?.message || 'Não foi possível salvar as colunas.';
      },
    });
  }

  fechar(): void {
    if (!this.salvando) this.modalRef.hide();
  }

  /** closeInterceptor: sem alteracoes fecha; com alteracoes, so se o usuario confirmar o descarte. */
  confirmarFechamento(): Promise<void> {
    if (this.forcado) return Promise.resolve();
    if (this.salvando) return Promise.reject(new Error('salvando'));
    if (!this.sujo) return Promise.resolve();
    // O interceptor do modal e o canDeactivate da rota podem perguntar juntos: uma pergunta so, mesma resposta.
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
