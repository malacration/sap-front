import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';

export interface Alternador { valor: string; rotulo: string; ligado: boolean }

/** Grupo de botoes que ligam e desligam: o mesmo para "Status" e "Mostrar só". Quem usa guarda o que esta ligado. */
@Component({
  selector: 'app-grupo-alternadores',
  templateUrl: './grupo-alternadores.component.html',
  styleUrls: ['./grupo-alternadores.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class GrupoAlternadoresComponent {
  @Input() titulo: string;
  /** Ao lado do titulo: por que o grupo esta desabilitado ou como os ligados se combinam. */
  @Input() nota = '';
  /** Comeco do id de cada botao. */
  @Input() prefixo: string;
  @Input() opcoes: Alternador[] = [];
  @Input() desabilitado = false;
  @Output() alternado = new EventEmitter<string>();
}
