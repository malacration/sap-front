import { ChangeDetectionStrategy, Component, Input, OnChanges, OnDestroy, SimpleChanges } from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { ContratoExcluido, CorrecaoPendenciaService } from '../../service/correcao-pendencia.service';

type SituacaoExcluido = 'AGUARDANDO' | 'DECIDIDO' | 'LIBERADO';

/** Contratos que as rotinas automáticas pulam até um admin registrar o que foi decidido. */
@Component({
    selector: 'app-contratos-excluidos',
    templateUrl: './contratos-excluidos.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class ContratosExcluidosComponent implements OnChanges, OnDestroy {
  /** Muda quando uma correção foi aplicada na tela: as correções que faltam a cada contrato podem ter mudado. */
  @Input() atualizacao = 0;
  contratos: ContratoExcluido[] = null;
  carregando = false;
  /** Contrato com o diálogo aberto ou a decisão sendo gravada. */
  registrando: number = null;
  erro = '';
  resultados: Record<number, { classe: string; mensagem: string }> = {};
  /** O que foi digitado e não gravou volta no campo na tentativa seguinte. */
  private rascunhos: Record<number, string> = {};
  private destruido = new Subject<void>();

  readonly situacoes: Record<SituacaoExcluido, { texto: string; classe: string }> = {
    AGUARDANDO: { texto: 'Aguardando decisão', classe: 'badge-warning' },
    DECIDIDO: { texto: 'Decisão registrada; faltam correções', classe: 'badge-info' },
    LIBERADO: { texto: 'Liberado', classe: 'badge-success' },
  };
  readonly ordem: SituacaoExcluido[] = ['AGUARDANDO', 'DECIDIDO', 'LIBERADO'];
  private readonly nomes: Record<string, string> = { NOTA: 'NF', ORIN: 'Devolução', ODPI: 'Adiantamento' };

  constructor(private service: CorrecaoPendenciaService, private alert: AlertService) {}

  ngOnChanges(mudancas: SimpleChanges): void {
    if (mudancas['atualizacao'] && !mudancas['atualizacao'].firstChange && this.contratos) this.carregar();
  }
  ngOnDestroy(): void { this.destruido.next(); this.destruido.complete(); }

  get ocupado(): boolean { return this.carregando || this.registrando != null; }
  situacao(c: ContratoExcluido): SituacaoExcluido { return c.liberado ? 'LIBERADO' : c.decisao ? 'DECIDIDO' : 'AGUARDANDO'; }
  quantidade(s: SituacaoExcluido): number { return (this.contratos || []).filter(c => this.situacao(c) === s).length; }
  documentos(c: ContratoExcluido): string { return c.documentos.map(d => `${this.nomes[d.tipo] ?? d.tipo} ${d.docNum || d.docEntry}`).join(', '); }
  quando(c: ContratoExcluido): string {
    const { data, hora } = c.decisao;
    return [data?.split('-').reverse().join('/'), hora?.slice(0, 5)].filter(Boolean).join(' ');
  }

  async consultar(): Promise<void> {
    if (this.ocupado) return;
    this.resultados = {};
    await this.carregar();
  }

  private async carregar(): Promise<void> {
    this.carregando = true;
    this.erro = '';
    try {
      const lista = await firstValueFrom(this.service.contratosExcluidos().pipe(takeUntil(this.destruido)), { defaultValue: this.contratos });
      // a ordem só muda na consulta: a linha que acabou de ser decidida fica onde estava
      this.contratos = lista && this.ordem.flatMap(s => lista.filter(c => this.situacao(c) === s));
    } catch (e) {
      this.contratos = null;
      this.erro = this.recusa(e) || 'Não foi possível consultar os contratos excluídos.';
    } finally { this.carregando = false; }
  }

  async registrar(c: ContratoExcluido): Promise<void> {
    if (this.ocupado || c.decisao) return;
    this.registrando = c.contrato;
    try {
      const faltam = c.correcoesPendentes.length
        ? `\nAs rotinas só voltam a mexer nele depois destas correções: ${c.correcoesPendentes.join(', ')}.` : '';
      const resposta = await this.alert.confirmWithInput(
        `Registrar a decisão e devolver o contrato ${c.contrato} às rotinas automáticas? Não há como desfazer.${faltam}\n\n` +
        'O texto fica no histórico do contrato, visível também para quem não é admin. CPF e CNPJ são mascarados; ' +
        'não escreva outros dados pessoais.', 'textarea', {
          inputLabel: 'O que foi decidido (10 a 254 caracteres)', inputPlaceholder: 'Ex.: sobra devolvida ao cliente em 20/12',
          inputValue: this.rascunhos[c.contrato] ?? '', inputAttributes: { maxlength: '254', 'aria-label': 'O que foi decidido' },
          confirmButtonText: 'Registrar e liberar', cancelButtonText: 'Voltar',
          customClass: { htmlContainer: 'alert-preserve-lines' }, preConfirm: undefined,
          inputValidator: (valor: string) => this.validar(valor),
        });
      if (!resposta.isConfirmed || this.destruido.closed) return;
      const motivo = this.limpar(resposta.value);
      this.rascunhos[c.contrato] = motivo;
      await this.gravar(c, motivo);
    } finally { this.registrando = null; }
  }

  private async gravar(c: ContratoExcluido, motivo: string): Promise<void> {
    try {
      // se outro admin decidiu antes, a resposta traz a decisão dele: a linha mostra sempre a que está gravada
      const atual = await firstValueFrom(this.service.liberarContrato(c.contrato, motivo).pipe(takeUntil(this.destruido)), { defaultValue: null });
      if (!atual) return;
      this.contratos = this.contratos.map(it => it.contrato === atual.contrato ? atual : it);
      delete this.rascunhos[c.contrato];
      delete this.resultados[c.contrato];
    } catch (e) {
      const recusa = this.recusa(e);
      const incerto = !recusa || (e as any)?.error?.codigo === 'RESULTADO_INCERTO';
      this.resultados[c.contrato] = { classe: incerto ? 'alert-warning' : 'alert-danger', mensagem: recusa ||
        'A resposta não chegou, mas a decisão pode ter sido gravada. Registre de novo: ela não entra duas vezes.' };
    }
  }

  /** Mesma conta do servidor: espaços repetidos valem um. */
  private limpar(valor: unknown): string { return String(valor ?? '').trim().replace(/\s+/g, ' '); }
  validar(valor: string): string | null {
    const tamanho = this.limpar(valor).length;
    return tamanho < 10 || tamanho > 254 ? `Escreva a decisão tomada, com 10 a 254 caracteres (agora: ${tamanho}).` : null;
  }

  /** Só a recusa (4xx) traz mensagem para o usuário; no resto o resultado é desconhecido. */
  private recusa(e: any): string {
    return e?.status >= 400 && e.status < 500 ? e.error?.message || e.error?.mensagem || '' : '';
  }
}
