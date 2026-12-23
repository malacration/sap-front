import { ChangeDetectionStrategy, Component } from '@angular/core';
import { sapLento } from '../../../sap/service/aguardar-operacao';

/** Vai dentro da area de carregamento: diz por que uma leitura do SAP esta demorando. */
@Component({
    selector: 'app-sap-lento',
    template: `@if (lento()) { <small class="text-muted">O SAP está lento; tentando de novo...</small> }`,
    host: { role: 'status', class: 'd-block text-center' },
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class SapLentoComponent {
  readonly lento = sapLento;
}
