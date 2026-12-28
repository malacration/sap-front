import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { AutorizacaoService } from '../../../modulos/sap-shared/_services/autorizacao.service';
import { AlertService } from '../../../shared/service/alert.service';
import { Autorizacao } from '../../model/autorizacao';
import { Column } from '../../../shared/components/table/column.model';
import { ActionReturn } from '../../../shared/components/action/action.model';
import { mensagemErroVendaFutura } from '../venda-futura/mensagem-erro';

@Component({
    selector: 'app-autorizacao',
    templateUrl: './autorizacao.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AutorizacaoComponent implements OnInit, OnDestroy {

  loadingPendentes = false
  loadingHistorico = false
  erroPendentes = ''
  erroHistorico = ''
  private leituraPendentes : Subscription
  private leituraHistorico : Subscription
  pendentes : Array<Autorizacao> = []
  historico : Array<Autorizacao> = []

  definicaoPendentes : Array<Column> = [
    new Column('Tipo', 'tipoDocumentoLabel'),
    new Column('Cliente', 'U_cardName'),
    new Column('Valor', 'U_valor'),
    new Column('Motivo', 'U_motivo'),
    new Column('Solicitante', 'U_solicitante'),
  ]

  definicaoHistorico : Array<Column> = [
    new Column('Tipo', 'tipoDocumentoLabel'),
    new Column('Cliente', 'U_cardName'),
    new Column('Valor', 'U_valor'),
    new Column('Motivo', 'U_motivo'),
    new Column('Status', 'statusLabel'),
    new Column('Solicitante', 'U_solicitante'),
    new Column('Autorizador', 'U_autorizador'),
    new Column('Observação', 'U_observacao'),
  ]

  constructor(private service : AutorizacaoService, private alert : AlertService){
  }

  ngOnInit(): void {
    this.carregar()
    this.carregarHistorico()
  }

  carregar(){
    this.leituraPendentes?.unsubscribe()
    this.loadingPendentes = true
    this.erroPendentes = ''
    this.leituraPendentes = this.service.getPendentes().subscribe({
      next : (it) => { this.pendentes = it; this.loadingPendentes = false },
      error : (e) => {
        this.loadingPendentes = false
        //a lista antiga ainda mostraria o que acabou de ser decidido
        this.pendentes = []
        this.erroPendentes = mensagemErroVendaFutura(e, 'Não foi possível carregar as autorizações pendentes.')
      }
    })
  }

  //sem isto a consulta seguiria repetindo depois de sair da tela
  ngOnDestroy(): void {
    this.leituraHistorico?.unsubscribe()
    this.leituraPendentes?.unsubscribe()
  }

  carregarHistorico(){
    this.leituraHistorico?.unsubscribe()
    this.loadingHistorico = true
    this.erroHistorico = ''
    this.leituraHistorico = this.service.getTodas().subscribe({
      next : (it) => { this.historico = it; this.loadingHistorico = false },
      error : (e) => {
        this.loadingHistorico = false
        this.erroHistorico = mensagemErroVendaFutura(e, 'Não foi possível carregar o histórico de autorizações.')
      }
    })
  }

  onAction(event : ActionReturn){
    const autorizacao : Autorizacao = event.data
    if(event.type === 'aprovar')
      this.aprovar(autorizacao)
    else if(event.type === 'rejeitar')
      this.rejeitar(autorizacao)
  }

  private aprovar(autorizacao : Autorizacao){
    this.alert.confirm(
      `Aprovar ${autorizacao.tipoDocumentoLabel()} de ${autorizacao.U_cardName} (motivo: ${autorizacao.U_motivo})? ` +
      'O documento será criado no SAP imediatamente.'
    ).then(res => {
      if(!res.isConfirmed) return
      this.loadingPendentes = true
      this.service.aprovar(autorizacao.Code).subscribe({
        next : () => {
          this.alert.info('Documento aprovado e criado com sucesso.')
          this.carregar()
          this.carregarHistorico()
        },
        error : (e) => { this.loadingPendentes = false; this.alert.error(this.mensagemErro(e)) }
      })
    })
  }

  private rejeitar(autorizacao : Autorizacao){
    this.alert.confirmWithInput(
      `Rejeitar ${autorizacao.tipoDocumentoLabel()} de ${autorizacao.U_cardName}? Informe o motivo da rejeição:`,
      'textarea'
    ).then(res => {
      if(!res.isConfirmed) return
      this.loadingPendentes = true
      this.service.rejeitar(autorizacao.Code, res.value).subscribe({
        next : () => {
          this.alert.info('Documento rejeitado.')
          this.carregar()
          this.carregarHistorico()
        },
        error : (e) => { this.loadingPendentes = false; this.alert.error(this.mensagemErro(e)) }
      })
    })
  }

  private mensagemErro(e : any) : string {
    return e?.error?.message || e?.error?.error?.message?.value || e?.error || e?.message || 'Nao foi possivel completar a operacao'
  }
}
