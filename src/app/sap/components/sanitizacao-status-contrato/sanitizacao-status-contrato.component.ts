import { Component, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AlertService } from '../../../shared/service/alert.service';
import {
  ContratoRevisaoStatus, ResultadoRevisaoStatus, SanitizacaoContratoService
} from '../../service/sanitizacao-contrato.service';

/**
 * Contratos entregue/concluído que receberam devolução (ou nota cancelada) e cuja entrega não fecha mais com o
 * contratado: volta para aberto, um a um ou em lote. O schedule só pega devolução dos últimos 30 dias.
 */
@Component({
    selector: 'app-sanitizacao-status-contrato',
    templateUrl: './sanitizacao-status-contrato.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class SanitizacaoStatusContratoComponent implements OnDestroy {
  contratos: ContratoRevisaoStatus[] = null;
  carregando = false;
  aplicando = false;
  filtro = '';
  erro = '';
  processados = 0;
  totalProcessar = 0;
  selecionados = new Set<number>();
  resultados: Record<number, ResultadoRevisaoStatus> = {};
  private destruido = false;

  constructor(private service: SanitizacaoContratoService, private alert: AlertService) {}
  ngOnDestroy(): void { this.destruido = true; }

  get ocupado(): boolean { return this.carregando || this.aplicando; }
  get visiveis(): ContratoRevisaoStatus[] {
    const filtro = this.filtro.trim().toLocaleLowerCase();
    return (this.contratos || []).filter(c =>
      `${c.contrato} ${c.docNum} ${c.cliente} ${c.nomeCliente}`.toLocaleLowerCase().includes(filtro));
  }

  divergentes(c: ContratoRevisaoStatus) {
    return c.itens.filter(i => Math.abs(i.entregue - i.contratado) >= 0.0001);
  }

  async verificar(): Promise<void> {
    if (this.ocupado) return;
    this.carregando = true;
    this.erro = '';
    this.contratos = null;
    this.selecionados.clear();
    this.resultados = {};
    this.processados = this.totalProcessar = 0;
    try { this.contratos = await firstValueFrom(this.service.previaStatus()); }
    catch (e) { this.erro = this.mensagemErro(e, 'Não foi possível consultar os contratos.'); }
    finally { this.carregando = false; }
  }

  selecionar(c: ContratoRevisaoStatus, marcado: boolean): void {
    if (this.ocupado || this.resultados[c.contrato]) return;
    if (marcado) this.selecionados.add(c.contrato); else this.selecionados.delete(c.contrato);
  }

  selecionarVisiveis(): void { this.visiveis.forEach(c => this.selecionar(c, true)); }

  async reabrir(contratos: number[]): Promise<void> {
    contratos = contratos.filter(c => !this.resultados[c]);
    if (this.ocupado || !contratos.length) return;
    const resposta = await this.alert.confirm(
      `Voltar ${contratos.length} contrato(s) para aberto? Cada um é conferido de novo no SAP antes da alteração.`);
    if (!resposta.isConfirmed || this.destruido) return;
    this.aplicando = true;
    this.erro = '';
    this.processados = 0;
    this.totalProcessar = contratos.length;
    try {
      for (const contrato of contratos) {
        if (this.destruido) break;
        try { this.resultados[contrato] = await firstValueFrom(this.service.aplicarStatus(contrato)); }
        catch (e) { this.resultados[contrato] = { contrato, status: 'ERRO', mensagem: this.mensagemErro(e, 'Resposta não recebida; confira o contrato.') }; }
        this.selecionados.delete(contrato);
        this.processados++;
      }
    } finally {
      this.aplicando = false;
    }
  }

  private mensagemErro(e: any, fallback: string): string {
    return e?.error?.mensagem || e?.error?.message || fallback;
  }
}
