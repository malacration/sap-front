import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { formatDate } from '@angular/common';
import { Subscription } from 'rxjs';
import { TravaOtpService, TravaOtpResponse, RegraPermitida, OpcoesOtp } from '../../service/trava-otp.service';

/**
 * Pagina que gera o codigo de liberacao (OTP) das travas da TransactionNotification.
 *
 * O calculo e feito no backend (sap-service /trava/otp), que guarda o segredo e
 * restringe por papel. Aqui so exibimos o codigo e o tempo restante. O codigo da
 * janela anterior tambem e aceito pela funcao HANA, entao ha folga de ~1 janela
 * alem do contador mostrado. O codigo e uma autorizacao: so sai de um clique, nunca do contador.
 *
 * A lista vem de /trava/regras/permitidas: cada papel so ve as regras que pode gerar. As regras de
 * contrato de venda futura (frete digitado, inadimplencia, desconto) exigem o numero do contrato e
 * o codigo so vale para ele; a de inadimplencia aceita o novo vencimento do boleto e a de desconto
 * o desconto maximo liberado.
 */
@Component({
    selector: 'app-liberacao-trava',
    templateUrl: './liberacao-trava.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class LiberacaoTravaComponent implements OnInit, OnDestroy {

  regra = 'DESCONTO';
  regras: RegraPermitida[] = [];
  contrato: number | null = null;
  limite: number | null = null;
  vencimento: string | null = null;
  frete: number | null = null;
  mostrarAjuda = false;

  codigo: string | null = null;
  regraGerada: string | null = null;
  /** O contrato para o qual o codigo da tela foi gerado, e nao o que esta digitado agora. */
  contratoGerado: number | null = null;
  segundosRestantes = 0;
  carregando = false;
  erro: string | null = null;
  copiado = false;

  private timer: any = null;
  private gerarSub: Subscription | null = null;

  constructor(private travaOtpService: TravaOtpService) {}

  ngOnInit(): void {
    this.travaOtpService.regrasPermitidas().subscribe({
      next: regras => {
        this.regras = regras;
        if (regras.length && !regras.some(r => r.codigo === this.regra)) {
          this.regra = regras[0].codigo;
        }
      },
      error: () => this.erro = 'Nao foi possivel carregar as regras que voce pode liberar.'
    });
  }

  /** Hoje no fuso de quem usa: o toISOString ja estaria no dia seguinte a noite. */
  get hoje(): string {
    return formatDate(new Date(), 'yyyy-MM-dd', 'en-US');
  }

  get regraSelecionada(): RegraPermitida | undefined {
    return this.regras.find(r => r.codigo === this.regra);
  }

  /** Mudou o que o codigo libera: o da tela, ou o que ainda esta chegando, nao vale para os dados novos. */
  descartarCodigo(): void {
    this.pararContagem();
    this.gerarSub?.unsubscribe();
    this.carregando = false;
    this.codigo = null;
    this.regraGerada = null;
    this.contratoGerado = null;
    this.erro = null;
  }

  mudouRegra(): void {
    this.descartarCodigo();
    if (!this.regraSelecionada?.aceitaLimite) this.limite = null;
    if (!this.regraSelecionada?.aceitaVencimento) this.vencimento = null;
    if (!this.regraSelecionada?.aceitaFrete) this.frete = null;
  }

  opcoes(): OpcoesOtp | null {
    const r = this.regraSelecionada;
    if (!r?.vinculaContrato) {
      return {};
    }
    if (!this.contrato || this.contrato <= 0) {
      this.erro = 'Informe o numero do contrato de venda futura.';
      return null;
    }
    if (r.aceitaLimite && (this.limite == null || this.limite < 0 || this.limite > 100)) {
      this.erro = 'Informe o desconto maximo liberado, entre 0 e 100%.';
      return null;
    }
    if (r.aceitaFrete && (this.frete == null || this.frete < 0)) {
      this.erro = 'Informe o frete por unidade aprovado.';
      return null;
    }
    return {
      contrato: this.contrato,
      limite: r.aceitaLimite ? this.limite : null,
      vencimento: r.aceitaVencimento ? this.vencimento : null,
      frete: r.aceitaFrete ? this.frete : null,
    };
  }

  gerar(): void {
    // Evita chamadas concorrentes no clique repetido.
    if (this.carregando) {
      return;
    }
    const regra = (this.regra || '').trim().toUpperCase();
    if (!regra) {
      this.erro = 'Informe a regra.';
      return;
    }
    this.erro = null;
    const opcoes = this.opcoes();
    if (opcoes == null) {
      return;
    }
    this.carregando = true;
    this.gerarSub?.unsubscribe();
    this.gerarSub = this.travaOtpService.gerar(regra, opcoes).subscribe({
      next: (resp: TravaOtpResponse) => {
        this.codigo = resp.codigo;
        this.regraGerada = resp.regra;
        this.contratoGerado = opcoes.contrato ?? null;
        this.segundosRestantes = resp.expiraEmSegundos;
        this.carregando = false;
        this.iniciarContagem();
      },
      error: (e) => {
        this.descartarCodigo();
        this.erro = e?.status === 403
          ? 'Voce nao tem permissao para gerar codigo de liberacao.'
          : (e?.status === 400 && e?.error?.mensagem) || 'Erro ao gerar o codigo. Tente novamente.';
      }
    });
  }

  copiar(): void {
    if (!this.codigo) {
      return;
    }
    const ok = () => {
      this.copiado = true;
      setTimeout(() => (this.copiado = false), 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(this.codigo).then(ok).catch(() => this.copiarFallback(ok));
    } else {
      this.copiarFallback(ok);
    }
  }

  private copiarFallback(ok: () => void): void {
    const ta = document.createElement('textarea');
    ta.value = this.codigo ?? '';
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      ok();
    } catch {
      // sem clipboard disponível; ignora
    }
    document.body.removeChild(ta);
  }

  private iniciarContagem(): void {
    this.pararContagem();
    this.timer = setInterval(() => {
      this.segundosRestantes--;
      if (this.segundosRestantes <= 0) {
        this.pararContagem();
      }
    }, 1000);
  }

  private pararContagem(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  ngOnDestroy(): void {
    this.pararContagem();
    this.gerarSub?.unsubscribe();
  }
}
