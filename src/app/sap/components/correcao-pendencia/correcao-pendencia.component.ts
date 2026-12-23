import { Component, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { OperacaoContrato } from '../../service/adiantamento-contrato.service';
import {
  CorrecaoPendencia, CorrecaoPendenciaService, PreviaCorrecoes, SituacaoCorrecao
} from '../../service/correcao-pendencia.service';
import { resultadoDesconhecido } from '../../service/aguardar-operacao';

/** `incerto`: pode ter gravado; é aviso para conferir, não recusa. */
interface ResultadoCorrecao { ok: boolean; incerto: boolean; mensagem: string; documentos: string[]; avisos: string[]; }

/**
 * Correção de pendências: aplica, uma por vez, as correções da lista fixa do backend. A tela só envia o identificador;
 * documentos e valores vêm do servidor, que confere o SAP de novo antes de gravar.
 */
@Component({
    selector: 'app-correcao-pendencia',
    templateUrl: './correcao-pendencia.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CorrecaoPendenciaComponent implements OnDestroy {
  previa: PreviaCorrecoes = null;
  carregando = false;
  aplicando: string = null;
  confirmando = false;
  filtro = '';
  /** PENDENTES = tudo menos a resolvida; '' = todas. */
  situacao: SituacaoCorrecao | 'PENDENTES' | '' = 'PENDENTES';
  erro = '';
  resultados: Record<string, ResultadoCorrecao> = {};
  /** Quantas vezes algo foi aplicado aqui: a lista de contratos excluídos se atualiza junto. */
  aplicadas = 0;
  private destruido = new Subject<void>();
  /** Não dá para usar destruido.closed: no RxJS 7 ele continua false depois do complete(). */
  private saiu = false;
  private dialogoAberto = false;
  /** Só a consulta mais nova vale: a anterior pode ter lido o SAP antes da última gravação. */
  private consulta = 0;

  readonly situacoes: Record<SituacaoCorrecao, { texto: string; classe: string }> = {
    PRONTA: { texto: 'Pronta para aplicar', classe: 'badge-primary' },
    AGUARDANDO: { texto: 'Aguardando outras correções do contrato', classe: 'badge-secondary' },
    INCOMPLETA: { texto: 'Falta concluir', classe: 'badge-warning' },
    DIVERGENTE: { texto: 'Mudou no SAP', classe: 'badge-danger' },
    APLICADA: { texto: 'Resolvida', classe: 'badge-success' },
  };
  readonly ordem: SituacaoCorrecao[] = ['PRONTA', 'AGUARDANDO', 'INCOMPLETA', 'DIVERGENTE', 'APLICADA'];

  constructor(private service: CorrecaoPendenciaService, private alert: AlertService) {}
  ngOnDestroy(): void {
    this.saiu = true;
    // o diálogo ficaria sobre a outra tela, e confirmar nele não faria nada
    if (this.dialogoAberto) this.alert.fechar();
    this.destruido.next(); this.destruido.complete();
  }

  get ocupado(): boolean { return this.carregando || this.confirmando || !!this.aplicando; }
  get visiveis(): CorrecaoPendencia[] {
    const filtro = this.filtro.trim().toLocaleLowerCase();
    const itens = (this.previa?.itens || []).filter(it => this.naSituacao(it) &&
      `${it.id} ${it.contrato} ${it.documento} ${it.titulo}`.toLocaleLowerCase().includes(filtro));
    return [...itens.filter(it => it.situacao !== 'APLICADA'), ...itens.filter(it => it.situacao === 'APLICADA')];
  }
  /** A que acabou de ser aplicada continua em "Pendentes", senao o resultado sumiria da tela junto com a linha. */
  private naSituacao(it: CorrecaoPendencia): boolean {
    if (this.situacao === 'PENDENTES') return it.situacao !== 'APLICADA' || !!this.resultados[it.id];
    return !this.situacao || it.situacao === this.situacao;
  }
  get pendentes(): number { return (this.previa?.itens || []).length - this.quantidade('APLICADA'); }
  quantidade(situacao: SituacaoCorrecao): number { return (this.previa?.itens || []).filter(it => it.situacao === situacao).length; }

  podeAplicar(item: CorrecaoPendencia): boolean {
    return !this.ocupado && !!this.previa?.habilitada && !this.previa.impedimento &&
      (item.situacao === 'PRONTA' || item.situacao === 'INCOMPLETA');
  }

  async verificar(): Promise<void> {
    if (this.ocupado) return;
    this.resultados = {};
    await this.carregar();
  }

  /** Correções aceitas na lista de contratos excluídos: relê a situação, se a lista já foi pedida. */
  async atualizarLista(): Promise<void> {
    if (this.previa || this.carregando) await this.carregar();
  }

  private async carregar(): Promise<void> {
    const consulta = ++this.consulta;
    this.carregando = true;
    this.erro = '';
    try {
      const previa = await firstValueFrom(this.service.previa().pipe(takeUntil(this.destruido)), { defaultValue: this.previa });
      if (consulta === this.consulta) this.previa = previa;
    } catch (e) {
      if (consulta === this.consulta) { this.previa = null; this.erro = this.mensagemErro(e, 'Não foi possível consultar as pendências.'); }
    } finally { if (consulta === this.consulta) this.carregando = false; }
  }

  async aplicar(item: CorrecaoPendencia): Promise<void> {
    if (!this.podeAplicar(item)) return;
    this.confirmando = true;
    try {
      this.dialogoAberto = true;
      const resposta = await this.alert.confirm(
        `${item.situacao === 'INCOMPLETA' ? 'Concluir' : 'Aplicar'} a correção do contrato ${item.contrato} (${item.documento})?\n\n` +
        item.passos.map(p => `• ${p}`).join('\n') + '\n\nOs lançamentos são gravados no SAP com a data de hoje.', 'Aplicar');
      this.dialogoAberto = false;
      if (!resposta.isConfirmed || this.saiu) return;
      this.aplicando = item.id;
      this.resultados[item.id] = await this.executar(item.id);
    } finally {
      this.dialogoAberto = false;
      this.aplicando = null;
      this.confirmando = false;
    }
    // a situação que vale é a do SAP, não a resposta da operação
    if (this.saiu) return;
    this.aplicadas++;
    await this.carregar();
  }

  private async executar(id: string): Promise<ResultadoCorrecao> {
    let enviada = false;
    try {
      let operacao = await firstValueFrom(this.service.aplicar(id).pipe(takeUntil(this.destruido)));
      enviada = true;
      if (operacao.situacao !== 'CONCLUIDO' && operacao.situacao !== 'ERRO')
        operacao = await firstValueFrom(this.service.aguardar(id).pipe(takeUntil(this.destruido)));
      return this.resultado(operacao);
    } catch (e) {
      // só um 4xx no envio é recusa: 5xx também traz `mensagem`, e depois do envio nenhum erro diz o que foi gravado
      const status = (e as any)?.status;
      const recusa = !enviada && status >= 400 && status < 500 ? this.mensagemErro(e, 'A correção não foi aplicada.') : '';
      return { ok: false, incerto: !recusa, documentos: [], avisos: [], mensagem: recusa ||
        'A resposta não chegou, mas a correção pode ter sido gravada. Confira a situação na lista antes de aplicar de novo.' };
    }
  }

  private resultado(op: OperacaoContrato): ResultadoCorrecao {
    const ok = op.situacao === 'CONCLUIDO';
    const desconhecido = !ok && resultadoDesconhecido(op);
    return { ok, incerto: desconhecido || (!ok && op.codigo === 'RESULTADO_INCERTO'), mensagem: ok ? 'Correção aplicada.'
      : desconhecido ? 'Não foi possível confirmar se a correção foi gravada. Confira a situação na lista antes de aplicar de novo.'
      : op.mensagem || 'A correção não foi aplicada.', avisos: op.avisos || [],
      documentos: (op.documentos || []).map(d => `${this.nomeDocumento(d.tipo)} ${d.docNum ?? d.docEntry}`) };
  }

  private nomeDocumento(tipo: string): string {
    return { APROPRIACAO: 'Apropriação nova', APROPRIACAO_CANCELADA: 'Apropriação cancelada', LANCAMENTO: 'Lançamento',
      AROU: 'Lançamento de ajuste' }[tipo] || tipo;
  }

  private mensagemErro(e: any, fallback: string): string {
    return e?.error?.mensagem || e?.error?.message || fallback;
  }
}
