import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { firstValueFrom, retry, Subject, takeUntil, throwError, timer } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { OperacaoContrato } from '../../service/adiantamento-contrato.service';
import { resultadoDesconhecido } from '../../service/aguardar-operacao';
import { ContratoExcluido, CorrecaoPendenciaService } from '../../service/correcao-pendencia.service';

type SituacaoExcluido = 'AGUARDANDO' | 'POR_CORRECAO' | 'DECIDIDO' | 'SEM_REGISTRO' | 'MANTIDO_FORA' | 'LIBERADO';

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
  /** Correções aceitas como feitas à mão: a situação delas na lista de pendências mudou. */
  @Output() aceitou = new EventEmitter<void>();
  contratos: ContratoExcluido[] = null;
  carregando = false;
  /** Contrato com o diálogo aberto ou a decisão sendo gravada. */
  registrando: number = null;
  erro = '';
  /** O SAP demorou e a consulta continua no servidor: não é falha, basta consultar de novo. */
  aviso = '';
  resultados: Record<number, { classe: string; mensagem: string }> = {};
  /** Correções (ids) que o admin marcou como feitas à mão no SAP. */
  marcadas = new Set<string>();
  /** O que foi digitado e não gravou volta no campo na tentativa seguinte. */
  private rascunhos: Record<number, string> = {};
  private destruido = new Subject<void>();
  /** Não dá para usar destruido.closed: no RxJS 7 ele continua false depois do complete(). */
  private saiu = false;
  private dialogoAberto = false;

  readonly situacoes: Record<SituacaoExcluido, { texto: string; classe: string }> = {
    AGUARDANDO: { texto: 'Aguardando decisão', classe: 'badge-warning' },
    POR_CORRECAO: { texto: 'Aguardando correção', classe: 'badge-secondary' },
    DECIDIDO: { texto: 'Decisão registrada; faltam correções', classe: 'badge-info' },
    SEM_REGISTRO: { texto: 'Concluído; aguardando registro', classe: 'badge-secondary' },
    MANTIDO_FORA: { texto: 'Mantido fora por decisão', classe: 'badge-dark' },
    LIBERADO: { texto: 'Liberado', classe: 'badge-success' },
  };
  readonly ordem: SituacaoExcluido[] = ['AGUARDANDO', 'POR_CORRECAO', 'DECIDIDO', 'SEM_REGISTRO', 'MANTIDO_FORA', 'LIBERADO'];
  /** Entre uma consulta e outra, enquanto a decisão é gravada. */
  intervaloMs = 2000;
  private readonly incerto = { classe: 'alert-warning', mensagem:
    'Não foi possível confirmar se a decisão foi gravada. Consulte de novo; se ela não aparecer, registre outra vez: ela não entra duas vezes.' };
  private readonly nomes: Record<string, string> = { NOTA: 'NF', ORIN: 'Devolução', ODPI: 'Adiantamento' };

  constructor(private service: CorrecaoPendenciaService, private alert: AlertService) {}

  ngOnChanges(mudancas: SimpleChanges): void {
    if (mudancas['atualizacao'] && !mudancas['atualizacao'].firstChange && this.contratos) this.carregar();
  }
  ngOnDestroy(): void {
    this.saiu = true;
    // o diálogo ficaria sobre a outra tela, e confirmar nele não faria nada
    if (this.dialogoAberto) this.alert.fechar();
    this.destruido.next(); this.destruido.complete();
  }

  get ocupado(): boolean { return this.carregando || this.registrando != null; }
  situacao(c: ContratoExcluido): SituacaoExcluido {
    if (c.mantidoFora) return 'MANTIDO_FORA';
    if (c.liberado) return 'LIBERADO';
    // sem decisão e sem correção que o resolva, o contrato ainda espera a decisão, mesmo com as correções concluídas
    if (this.soAceita(c) && !c.correcoesPendentes.length && c.correcoesSemRegistro?.length) return 'SEM_REGISTRO';
    if (c.resolvidoPor) return 'POR_CORRECAO';
    return c.decisao ? 'DECIDIDO' : 'AGUARDANDO';
  }
  quantidade(s: SituacaoExcluido): number { return (this.contratos || []).filter(c => this.situacao(c) === s).length; }
  documentos(c: ContratoExcluido): string { return c.documentos.map(d => `${this.nomes[d.tipo] ?? d.tipo} ${d.docNum || d.docEntry}`).join(', '); }
  /** Decisão já gravada, ou contrato que uma correção resolve: não há decisão a registrar, só o que foi feito à mão a aceitar. */
  soAceita(c: ContratoExcluido): boolean { return !!(c.decisao || c.resolvidoPor); }
  podeRegistrar(c: ContratoExcluido): boolean { return !c.mantidoFora && (!!c.correcoesDivergentes.length || (!this.soAceita(c) && !c.liberado)); }
  marcar(id: string, marcada: boolean): void { if (marcada) this.marcadas.add(id); else this.marcadas.delete(id); }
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
    this.erro = this.aviso = '';
    try {
      const lista = await firstValueFrom(this.service.contratosExcluidos().pipe(takeUntil(this.destruido)), { defaultValue: this.contratos });
      // a ordem só muda na consulta: a linha que acabou de ser decidida fica onde estava
      this.contratos = lista && this.ordem.flatMap(s => lista.filter(c => this.situacao(c) === s));
      // o SAP foi lido de novo: a conferência também precisa ser
      this.marcadas.clear();
    } catch (e) {
      if ((e as any)?.error?.codigo === 'EM_ANDAMENTO') {
        this.aviso = this.recusa(e) || 'A consulta está demorando mais que o normal. Consulte de novo em alguns segundos.';
        return;
      }
      this.contratos = null;
      this.erro = this.recusa(e) || 'Não foi possível consultar os contratos excluídos.';
    } finally { this.carregando = false; }
  }

  async registrar(c: ContratoExcluido): Promise<void> {
    if (this.ocupado || !this.podeRegistrar(c)) return;
    const aceitas = c.correcoesDivergentes.filter(id => this.marcadas.has(id));
    if (this.soAceita(c) && !aceitas.length) {
      this.resultados[c.contrato] = { classe: 'alert-warning', mensagem:
        `${c.decisao ? 'A decisão já está registrada' : 'Este contrato não precisa de decisão'}. Marque as correções que foram feitas à mão no SAP.` };
      return;
    }
    const maximo = this.maximo(aceitas);
    this.registrando = c.contrato;
    try {
      const pendentes = c.correcoesPendentes.filter(id => !aceitas.includes(id));
      const faltam = pendentes.length ? `\nAs rotinas só voltam a mexer nele depois destas correções: ${pendentes.join(', ')}.` : '';
      const feitas = aceitas.length ? `\nVocê confirma que conferiu e que foram feitas à mão no SAP: ${aceitas.join(', ')}.` : '';
      this.dialogoAberto = true;
      const resposta = await this.alert.confirmWithInput(
        (this.soAceita(c) ? `Aceitar as correções marcadas do contrato ${c.contrato}?`
          : `Registrar a decisão e devolver o contrato ${c.contrato} às rotinas automáticas?`) + ` Não há como desfazer.${feitas}${faltam}\n\n` +
        'O texto fica no histórico do contrato, visível também para quem não é admin. CPF e CNPJ são mascarados; ' +
        'não escreva outros dados pessoais.', 'textarea', {
          inputLabel: `O que foi decidido (10 a ${maximo} caracteres)`, inputPlaceholder: 'Ex.: sobra devolvida ao cliente em 20/12',
          inputValue: this.rascunhos[c.contrato] ?? '', inputAttributes: { maxlength: String(maximo), 'aria-label': 'O que foi decidido' },
          confirmButtonText: this.soAceita(c) ? 'Aceitar correções' : 'Registrar e liberar', cancelButtonText: 'Voltar',
          customClass: { htmlContainer: 'alert-preserve-lines' }, preConfirm: undefined,
          inputValidator: (valor: string) => this.validar(valor, maximo),
        }, valor => this.validar(valor, maximo));
      this.dialogoAberto = false;
      if (!resposta.isConfirmed || this.saiu) return;
      const motivo = this.limpar(resposta.value);
      this.rascunhos[c.contrato] = motivo;
      await this.gravar(c, motivo, aceitas);
    } finally { this.registrando = null; this.dialogoAberto = false; }
  }

  private async gravar(c: ContratoExcluido, motivo: string, aceitas: string[]): Promise<void> {
    const id = c.contrato;
    let operacao: OperacaoContrato;
    try {
      operacao = await firstValueFrom(this.service.liberarContrato(id, motivo, aceitas).pipe(takeUntil(this.destruido)), { defaultValue: null });
    } catch (e) {
      const recusa = this.recusa(e);
      // 409 sem código: outra operação está com o contrato; nada foi gravado, mas é só esperar
      const ocupado = !!recusa && (e as any).status === 409 && !(e as any).error?.codigo;
      this.resultados[id] = !recusa ? this.incerto
        : ocupado ? { classe: 'alert-warning', mensagem: `${recusa.replace(/\.$/, '')}. Aguarde alguns segundos e consulte de novo.` }
        : { classe: 'alert-danger', mensagem: recusa };
      return;
    }
    if (operacao && !['CONCLUIDO', 'ERRO'].includes(operacao.situacao)) {
      try {
        operacao = await firstValueFrom(
          this.service.aguardarDecisao(id, operacao.id, this.intervaloMs).pipe(takeUntil(this.destruido)), { defaultValue: null });
      } catch {
        // já estava na fila: nem um 4xx daqui quer dizer que a decisão foi recusada
        this.resultados[id] = this.incerto;
        return;
      }
    }
    if (!operacao || this.saiu) return;
    if (operacao.situacao === 'ERRO') { this.resultados[id] = this.falha(operacao); return; }

    delete this.rascunhos[id];
    delete this.resultados[id];
    aceitas.forEach(correcao => this.marcadas.delete(correcao));
    const atual = await this.reler(id);
    if (this.saiu) return;
    // se outro admin decidiu antes, a lista traz a decisão dele: a linha mostra sempre a que está gravada
    if (atual) this.contratos = this.contratos.map(it => it.contrato === id ? atual : it);
    // o motivo das aceitas vai para o histórico, não para a linha: sem o aviso, nada mostraria que gravou
    const mensagem = [aceitas.length ? `Aceitas como feitas à mão no SAP: ${aceitas.join(', ')}.` : !atual && 'Decisão registrada.',
      !atual && 'Consulte de novo para ver a situação atual do contrato.'].filter(Boolean).join(' ');
    if (mensagem) this.resultados[id] = { classe: 'alert-success', mensagem };
    if (aceitas.length) this.aceitou.emit();
  }

  /** A linha do contrato como está gravada; nulo se a lista não pôde ser lida. Com o SAP lento, insiste algumas vezes. */
  private async reler(contrato: number): Promise<ContratoExcluido | null> {
    try {
      const lista = await firstValueFrom(this.service.contratosExcluidos().pipe(
        retry({ count: 5, delay: e => e?.error?.codigo === 'EM_ANDAMENTO' ? timer(this.intervaloMs) : throwError(() => e) }),
        takeUntil(this.destruido)), { defaultValue: null });
      return lista?.find(it => it.contrato === contrato) ?? null;
    } catch { return null; }
  }

  private falha(operacao: OperacaoContrato): { classe: string; mensagem: string } {
    if (resultadoDesconhecido(operacao) || !operacao.mensagem) return this.incerto;
    const podeRepetir = ['RESULTADO_INCERTO', 'FILA_CHEIA'].includes(operacao.codigo);
    return { classe: podeRepetir ? 'alert-warning' : 'alert-danger', mensagem: operacao.mensagem };
  }

  /** Mesma conta do servidor: espaços repetidos valem um. */
  private limpar(valor: unknown): string { return String(valor ?? '').trim().replace(/\s+/g, ' '); }
  /** A linha de cada correção aceita leva um prefixo no histórico: sobra menos espaço para o texto. */
  private maximo(aceitas: string[]): number { return aceitas.length ? 200 : 254; }
  validar(valor: string, maximo = 254): string | null {
    const tamanho = this.limpar(valor).length;
    return tamanho < 10 || tamanho > maximo ? `Escreva a decisão tomada, com 10 a ${maximo} caracteres (agora: ${tamanho}).` : null;
  }

  /** Só a recusa (4xx) traz mensagem para o usuário; no resto o resultado é desconhecido. */
  private recusa(e: any): string {
    return e?.status >= 400 && e.status < 500 ? e.error?.message || e.error?.mensagem || '' : '';
  }
}
