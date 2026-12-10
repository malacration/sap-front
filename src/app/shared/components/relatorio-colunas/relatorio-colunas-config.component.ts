import {
  ChangeDetectionStrategy, Component, ElementRef, EventEmitter, HostListener, OnInit, QueryList, ViewChildren, ViewEncapsulation,
} from '@angular/core';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { BsModalRef, BsModalService } from 'ngx-bootstrap/modal';
import { Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../service/alert.service';
import { aplicarLayout, layoutDe } from './aplicar-layout';
import { CatalogoRelatorio, ColunaLayout, LayoutRelatorio } from './relatorio-colunas.model';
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
  estado: Pick<RelatorioColunasConfigComponent, 'relatorioId' | 'catalogo' | 'colunas'>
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

  /** Layout gravado: o chamador aplica na tela. */
  readonly salvou = new EventEmitter<LayoutRelatorio>();
  readonly idTitulo = ID_TITULO;

  rascunho: ColunaLayout[] = [];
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
    this.rascunho = aplicarLayout(this.catalogo, layoutDe(this.colunas));
    this.original = this.assinatura();
  }

  get sujo(): boolean {
    return this.assinatura() != this.original;
  }

  rotulo(id: string): string {
    return this.catalogo.campos.find((it) => it.id == id)?.rotulo ?? id;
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
    this.aviso = 'Colunas restauradas para o padrão. Clique em Salvar para gravar.';
  }

  salvar(): void {
    if (this.salvando) return;
    this.salvando = true;
    this.erro = null;
    const layout = layoutDe(this.rascunho);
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
      'Alterações não salvas'
    );
    if (!resposta.isConfirmed) throw new Error('descarte recusado');
  }

  /** Fecha sem confirmar, mesmo salvando: a tela que abriu o modal esta saindo. Um PUT tardio nao faz mais nada. */
  descartarEFechar(): void {
    this.forcado = true;
    this.descartado.next();
    this.modalRef.hide();
  }

  @HostListener('document:keydown.escape')
  aoApertarEsc(): void {
    // Com o alerta de confirmacao aberto, o Esc e dele.
    if (!this.decisao) this.fechar();
  }

  @HostListener('document:click', ['$event'])
  aoClicar(evento: MouseEvent): void {
    const alvo = evento.target as HTMLElement | null;
    // Fundo = a propria .modal, fora do dialog.
    if (alvo?.classList?.contains('modal') && alvo.contains(this.host.nativeElement)) this.fechar();
  }

  private anunciar(indice: number): void {
    this.aviso = `${this.rotulo(this.rascunho[indice].id)}, posição ${indice + 1} de ${this.rascunho.length}`;
  }

  private assinatura(): string {
    return JSON.stringify(this.rascunho.map((it) => [it.id, it.visivel]));
  }
}
