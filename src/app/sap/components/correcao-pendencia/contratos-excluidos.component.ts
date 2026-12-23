import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, OnDestroy, Output, SimpleChanges } from '@angular/core';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import { ContratoExcluido, CorrecaoPendenciaService } from '../../service/correcao-pendencia.service';

type SituacaoExcluido = 'AGUARDANDO' | 'DECIDIDO' | 'SEM_REGISTRO' | 'LIBERADO';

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
    DECIDIDO: { texto: 'Decisão registrada; faltam correções', classe: 'badge-info' },
    SEM_REGISTRO: { texto: 'Decisão registrada; aguardando registro', classe: 'badge-secondary' },
    LIBERADO: { texto: 'Liberado', classe: 'badge-success' },
  };
  readonly ordem: SituacaoExcluido[] = ['AGUARDANDO', 'DECIDIDO', 'SEM_REGISTRO', 'LIBERADO'];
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
    if (c.liberado) return 'LIBERADO';
    if (!c.decisao) return 'AGUARDANDO';
    return !c.correcoesPendentes.length && c.correcoesSemRegistro?.length ? 'SEM_REGISTRO' : 'DECIDIDO';
  }
  quantidade(s: SituacaoExcluido): number { return (this.contratos || []).filter(c => this.situacao(c) === s).length; }
  documentos(c: ContratoExcluido): string { return c.documentos.map(d => `${this.nomes[d.tipo] ?? d.tipo} ${d.docNum || d.docEntry}`).join(', '); }
  /** Com a decisão já gravada, só falta aceitar o que foi feito à mão. */
  podeRegistrar(c: ContratoExcluido): boolean { return !!c.correcoesDivergentes.length || (!c.decisao && !c.liberado); }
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
    if (c.decisao && !aceitas.length) {
      this.resultados[c.contrato] = { classe: 'alert-warning', mensagem: 'A decisão já está registrada. Marque as correções que foram feitas à mão no SAP.' };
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
        (c.decisao ? `Aceitar as correções marcadas do contrato ${c.contrato}?`
          : `Registrar a decisão e devolver o contrato ${c.contrato} às rotinas automáticas?`) + ` Não há como desfazer.${feitas}${faltam}\n\n` +
        'O texto fica no histórico do contrato, visível também para quem não é admin. CPF e CNPJ são mascarados; ' +
        'não escreva outros dados pessoais.', 'textarea', {
          inputLabel: `O que foi decidido (10 a ${maximo} caracteres)`, inputPlaceholder: 'Ex.: sobra devolvida ao cliente em 20/12',
          inputValue: this.rascunhos[c.contrato] ?? '', inputAttributes: { maxlength: String(maximo), 'aria-label': 'O que foi decidido' },
          confirmButtonText: c.decisao ? 'Aceitar correções' : 'Registrar e liberar', cancelButtonText: 'Voltar',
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
    try {
      // se outro admin decidiu antes, a resposta traz a decisão dele: a linha mostra sempre a que está gravada
      const atual = await firstValueFrom(
        this.service.liberarContrato(c.contrato, motivo, aceitas).pipe(takeUntil(this.destruido)), { defaultValue: null });
      if (!atual) return;
      this.contratos = this.contratos.map(it => it.contrato === atual.contrato ? atual : it);
      delete this.rascunhos[c.contrato];
      delete this.resultados[c.contrato];
      aceitas.forEach(id => this.marcadas.delete(id));
      // o motivo delas vai para o histórico, não para a linha: sem o aviso, nada mostraria que gravou
      if (aceitas.length) {
        this.resultados[c.contrato] = { classe: 'alert-success', mensagem: `Aceitas como feitas à mão no SAP: ${aceitas.join(', ')}.` };
        this.aceitou.emit();
      }
    } catch (e) {
      const recusa = this.recusa(e);
      const codigo = (e as any)?.error?.codigo;
      // 409 sem código: outra operação está com o contrato; nada foi gravado, mas é só esperar
      const ocupado = !!recusa && (e as any).status === 409 && !codigo;
      const incerto = !recusa || codigo === 'RESULTADO_INCERTO';
      this.resultados[c.contrato] = { classe: incerto || ocupado ? 'alert-warning' : 'alert-danger', mensagem: !recusa
        ? 'A resposta não chegou, mas a decisão pode ter sido gravada. Consulte de novo; se ela não aparecer, registre outra vez: ela não entra duas vezes.'
        : ocupado ? `${recusa.replace(/\.$/, '')}. Aguarde alguns segundos e consulte de novo.` : recusa };
    }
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
