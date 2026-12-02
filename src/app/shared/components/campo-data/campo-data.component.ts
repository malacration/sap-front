import { AfterViewInit, Component, ElementRef, forwardRef, Input, OnDestroy, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { defineLocale } from 'ngx-bootstrap/chronos';
import { BsDatepickerConfig, BsLocaleService } from 'ngx-bootstrap/datepicker';
import { ptBrLocale } from 'ngx-bootstrap/locale';

// O LOCALE_ID do Angular nao chega ao ngx-bootstrap, que tem locale proprio.
defineLocale('pt-br', ptBrLocale);

/**
 * Campo de data padrao do projeto: bsDatepicker em pt-BR.
 *
 * Fala **string ISO** com o formulario (`YYYY-MM-DD`, ou `YYYY-MM-DDTHH:mm:00`
 * com `hora`), o mesmo que o `<input type="date">` nativo que ele substitui -
 * assim as telas trocam so a tag, sem mexer na logica.
 *
 * Por padrao, texto digitado que nao e data vira `null` (igual ao input nativo).
 * Com `estrito` (so data, sem hora) - para quem grava sozinho, como autosave -
 * texto invalido ou pela metade nunca vira `null` nem e corrigido pelo
 * datepicker: chega ao formulario como o proprio texto (nao ISO, a tela decide
 * o erro) e continua no campo. `null` so quando o campo fica vazio (apagado ou
 * botao limpar). E avisa a cada tecla (evento `input`), nao so no `change`.
 */
@Component({
    selector: 'app-campo-data',
    templateUrl: './campo-data.component.html',
    providers: [
        { provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => CampoDataComponent), multi: true },
    ],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CampoDataComponent implements ControlValueAccessor, AfterViewInit, OnDestroy {
  @Input() inputId?: string;
  @Input() estrito = false;
  @Input() placeholder?: string;
  @Input() invalido = false;

  /** Data e hora (parametro `datetime` dos relatorios). */
  @Input()
  set hora(valor: boolean) {
    this.comHora = !!valor;
    this.config = this.montarConfig();
    if (this.valor) this.ultimo = this.paraIso(this.valor);
  }

  get hora(): boolean {
    return this.comHora;
  }

  valor: Date | null = null;
  desabilitado = false;
  config: Partial<BsDatepickerConfig>;

  private comHora = false;
  /** Ultimo valor visto pelo formulario - o bsDatepicker reemite o que recebe. */
  private ultimo: string | null = null;
  /**
   * Texto do `change` que o datepicker esta processando (modo estrito). O datepicker interpreta o texto
   * sem rigor ("27/03" vira 27/03 do ano atual, "27/03/20" vira 2020) e reescreve o campo; enquanto isso
   * a data que ele emite e ignorada e quem decide e o texto digitado.
   */
  private textoConfirmado: string | null = null;
  @ViewChild('caixa', { static: true }) private caixa!: ElementRef<HTMLElement>;
  @ViewChild('campo', { static: true }) private campo!: ElementRef<HTMLInputElement>;
  private onChange: (valor: string | null) => void = () => {};
  private onTouched: () => void = () => {};

  constructor(localeService: BsLocaleService) {
    localeService.use('pt-br');
    this.config = this.montarConfig();
  }

  get textoPlaceholder(): string {
    return this.placeholder ?? (this.comHora ? 'DD/MM/AAAA HH:mm' : 'DD/MM/AAAA');
  }

  ngAfterViewInit(): void {
    // Captura: roda antes do listener de `change` do proprio datepicker, que fica no input.
    this.caixa.nativeElement.addEventListener('change', this.antesDoChange, true);
  }

  ngOnDestroy(): void {
    this.caixa.nativeElement.removeEventListener('change', this.antesDoChange, true);
  }

  writeValue(valor: unknown): void {
    // Modo estrito: o formulario devolvendo o texto invalido que o proprio campo emitiu nao apaga o campo.
    if (this.modoEstrito && typeof valor === 'string' && valor && !this.paraData(valor)) {
      this.ultimo = valor;
      return;
    }
    this.valor = this.paraData(valor);
    this.ultimo = this.valor ? this.paraIso(this.valor) : null;
  }

  registerOnChange(fn: (valor: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(desabilitado: boolean): void {
    this.desabilitado = desabilitado;
  }

  aoMudar(data: Date | null | undefined): void {
    if (this.modoEstrito) {
      // Texto digitado: decide depoisDoChange, pelo texto e nao pela leitura frouxa do datepicker.
      if (this.textoConfirmado !== null) return;
      // Data invalida sem ser de texto digitado nao e limpeza: ignora.
      if (data instanceof Date && Number.isNaN(data.getTime())) return;
    }
    const iso = data instanceof Date && !Number.isNaN(data.getTime()) ? this.paraIso(data) : null;
    this.valor = iso ? data! : null;
    if (iso === this.ultimo) return;
    this.ultimo = iso;
    this.onChange(iso);
  }

  limpar(): void {
    this.aoMudar(null);
    this.onTouched();
  }

  tocado(): void {
    this.onTouched();
  }

  /** Cada tecla (modo estrito): o formulario sabe na hora, sem esperar o `change`. */
  digitou(texto: string): void {
    if (!this.modoEstrito) return;
    this.emitir(this.lerTexto(texto).resultado);
  }

  /** Depois que o datepicker processou o `change` (bolha): aplica o texto digitado. */
  depoisDoChange(): void {
    const texto = this.textoConfirmado;
    if (texto === null) return;
    this.textoConfirmado = null;
    const { data, resultado } = this.lerTexto(texto);
    if (data || resultado === null) {
      this.valor = data;
    } else {
      // O datepicker reescreveu o campo ("Invalid date" ou a data que ele adivinhou): volta o digitado.
      this.campo.nativeElement.value = texto;
    }
    this.emitir(resultado);
  }

  private readonly antesDoChange = (evento: Event): void => {
    if (this.modoEstrito && evento.target === this.campo.nativeElement)
      this.textoConfirmado = this.campo.nativeElement.value;
  };

  private get modoEstrito(): boolean {
    return this.estrito && !this.comHora;
  }

  /** Vazio = null; DD/MM/AAAA de verdade = ISO; qualquer outra coisa = o proprio texto. */
  private lerTexto(texto: string): { data: Date | null; resultado: string | null } {
    const limpo = (texto ?? '').trim();
    if (!limpo) return { data: null, resultado: null };
    const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(limpo);
    if (partes) {
      const [, d, m, a] = partes;
      const data = new Date(+a, +m - 1, +d);
      // new Date "conserta" 31/02 para 03/03: so vale se nao mudou.
      if (data.getFullYear() === +a && data.getMonth() === +m - 1 && data.getDate() === +d)
        return { data, resultado: this.paraIso(data) };
    }
    return { data: null, resultado: texto };
  }

  private emitir(valor: string | null): void {
    if (valor === this.ultimo) return;
    this.ultimo = valor;
    this.onChange(valor);
  }

  private montarConfig(): Partial<BsDatepickerConfig> {
    return {
      dateInputFormat: this.comHora ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY',
      containerClass: 'theme-green',
      showWeekNumbers: false,
      adaptivePosition: true,
      withTimepicker: this.comHora,
      keepDatepickerOpened: this.comHora,
    };
  }

  /** `YYYY-MM-DD` e lido em horario LOCAL: `new Date('YYYY-MM-DD')` e UTC e voltaria um dia no Brasil. */
  private paraData(valor: unknown): Date | null {
    if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
    if (typeof valor !== 'string' || !valor) return null;
    const partes = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(valor);
    if (!partes) return null;
    const [, a, m, d, h, min, s] = partes;
    const data = this.comHora
      ? new Date(+a, +m - 1, +d, +(h || 0), +(min || 0), +(s || 0))
      : new Date(+a, +m - 1, +d);
    return Number.isNaN(data.getTime()) ? null : data;
  }

  private paraIso(data: Date): string {
    const dia = `${data.getFullYear()}-${this.dois(data.getMonth() + 1)}-${this.dois(data.getDate())}`;
    return this.comHora ? `${dia}T${this.dois(data.getHours())}:${this.dois(data.getMinutes())}:00` : dia;
  }

  private dois(valor: number): string {
    return valor < 10 ? `0${valor}` : String(valor);
  }
}
