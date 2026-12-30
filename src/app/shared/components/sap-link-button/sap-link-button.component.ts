import { Component, Input, ChangeDetectionStrategy, OnChanges, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { RotaAcessivelService } from '../../../core/rota-acessivel.service';

type RouterLinkLike = string | any[];

@Component({
    selector: 'app-sap-link-button',
    templateUrl: './sap-link-button.component.html',
    styleUrls: ['./sap-link-button.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class SapLinkButtonComponent implements OnInit, OnChanges, OnDestroy {
  @Input() label: string | number = '';
  @Input() copyValue: string | number = null;
  @Input() sapRouterLink: RouterLinkLike = [];
  @Input() queryParams: any = null;
  @Input() disabled = false;
  /**
   * Esconde o botao de abrir e deixa so o numero + copiar. Para o registro que a propria
   * tela ja esta mostrando: abrir ele em nova aba recarrega a mesma tela, mas copiar a
   * chave continua sendo util.
   */
  @Input() somenteCopiar = false;
  /** Texto longo (nome de cliente) quebra a linha em vez de empurrar o botao de copiar para fora do card. */
  @Input() quebrarTexto = false;
  @Input() buttonClass = 'btn-outline-info';
  @Input() title = 'Abrir em nova aba';
  copiado = false;
  /** O perfil nao abre a tela de destino: abrir cairia em /home sem dizer por que. Fica o numero + copiar. */
  semAcesso = false;
  private destinoConferido: string = null;
  private permissoes: Subscription;

  constructor(private router: Router, private rotas: RotaAcessivelService) {}

  ngOnInit() {
    this.permissoes = this.rotas.mudou$.subscribe(() => {
      this.destinoConferido = null;
      this.conferirAcesso();
    });
  }

  ngOnChanges() {
    this.conferirAcesso();
  }

  ngOnDestroy() {
    this.permissoes?.unsubscribe();
  }

  get soTexto(): boolean {
    return this.somenteCopiar || this.semAcesso;
  }

  /** So quando o destino muda: na tabela os queryParams sao um objeto novo a cada ciclo. */
  private conferirAcesso() {
    if (this.somenteCopiar) return;
    const destino = this.comandos.join('/');
    if (destino === this.destinoConferido) return;
    this.destinoConferido = destino;
    this.semAcesso = !this.rotas.podeAbrir(destino);
  }

  private get comandos(): any[] {
    return Array.isArray(this.sapRouterLink) ? this.sapRouterLink : [this.sapRouterLink];
  }

  abrir() {
    if (this.disabled || this.soTexto) return;

    const tree = this.router.createUrlTree(this.comandos, { queryParams: this.queryParams || undefined });
    const url = this.router.serializeUrl(tree);
    window.open(url, '_blank', 'noopener');
  }

  copiar(event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();

    const valor = this.valorParaCopiar;
    if (!valor || this.disabled) return;

    this.copiarTexto(valor).then(() => {
      this.copiado = true;
      setTimeout(() => this.copiado = false, 1500);
    });
  }

  get valorParaCopiar(): string {
    const value = this.copyValue ?? this.label;
    return value === null || value === undefined ? '' : String(value);
  }

  private copiarTexto(valor: string): Promise<void> {
    if (navigator.clipboard) {
      return navigator.clipboard.writeText(valor);
    }

    const textarea = document.createElement('textarea');
    textarea.value = valor;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    return Promise.resolve();
  }
}
