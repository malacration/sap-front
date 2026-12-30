import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Icons } from '../../icons';

interface PixLinkData {
  qrCode: string;
  /** Quanto o PIX cobra. Ausente quando nao se sabe: a pagina nao mostra valor. */
  valor?: number | null;
  vencimento: string;
}

@Component({
    selector: 'app-pix-link',
    templateUrl: './pix-link.component.html',
    styleUrls: ['./pix-link.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class PixLinkComponent implements OnInit, OnDestroy {
  readonly icons = Icons;
  data: PixLinkData | null = null;
  copiado = false;
  invalido = false;

  countdown = '';
  /** Ultimo minuto. */
  acabando = false;
  expirado = false;
  private timer: any;

  constructor(private route: ActivatedRoute) {}

  ngOnInit(): void {
    const raw = this.route.snapshot.queryParamMap.get('d');
    if (!raw) { this.invalido = true; return; }
    try {
      this.data = JSON.parse(atob(raw));
      this.iniciarContagem();
    } catch {
      this.invalido = true;
    }
  }

  private iniciarContagem(): void {
    const atualizar = () => {
      const vencimento = new Date(this.data.vencimento).getTime();
      const agora = Date.now();
      const diff = vencimento - agora;

      if (diff <= 0) {
        this.expirado = true;
        this.countdown = '00:00';
        clearInterval(this.timer);
        return;
      }

      const dias = Math.floor(diff / 86400000);
      const horas = Math.floor((diff % 86400000) / 3600000);
      const minutos = Math.floor((diff % 3600000) / 60000);
      const segundos = Math.floor((diff % 60000) / 1000);

      this.acabando = diff <= 60000;
      if (dias > 0) {
        this.countdown = `${dias} ${dias === 1 ? 'dia' : 'dias'}, ${this.pad(horas)}:${this.pad(minutos)}:${this.pad(segundos)}`;
      } else if (horas > 0) {
        this.countdown = `${this.pad(horas)}:${this.pad(minutos)}:${this.pad(segundos)}`;
      } else {
        this.countdown = `${this.pad(minutos)}:${this.pad(segundos)}`;
      }
    };

    atualizar();
    this.timer = setInterval(atualizar, 1000);
  }

  private pad(n: number): string {
    return n.toString().padStart(2, '0');
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  get isMobile(): boolean {
    return /Android|iPhone|iPad/i.test(navigator.userAgent);
  }

  get podeCompartilhar(): boolean {
    return this.isMobile;
  }

  copiar() {
    if (!this.data?.qrCode) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(this.data.qrCode).then(() => {
        this.copiado = true;
        setTimeout(() => this.copiado = false, 3000);
      });
    } else {
      const el = document.createElement('textarea');
      el.value = this.data.qrCode;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.focus();
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      this.copiado = true;
      setTimeout(() => this.copiado = false, 3000);
    }
  }

  abrirNoBanco() {
    if (!this.data?.qrCode) return;
    navigator.share({
      title: 'Pagamento via PIX',
      text: this.data.qrCode,
    });
  }
}
