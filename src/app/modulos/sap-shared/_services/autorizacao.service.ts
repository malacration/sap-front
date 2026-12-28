import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ConfigService } from '../../../core/services/config.service';
import { SCREEN_SHOWS_ERRORS } from '../../../interceptors/error.interceptor';
import { Autorizacao } from '../../../sap/model/autorizacao';
import { aguardarPrevia } from '../../../sap/service/aguardar-operacao';

@Injectable({
  providedIn: 'root'
})
export class AutorizacaoService {

  url = "http://localhost:8080/autorizacao"

  constructor(private config : ConfigService, private httpCliente : HttpClient) {
    this.url = config.getHost()+"/autorizacao"
  }

  private toAutorizacao(it : any) : Autorizacao {
    return Object.assign(new Autorizacao(), it)
  }

  //fila do usuario logado - so o que ele pode decidir (roteamento por motivo em @AUTORIZADOR)
  //SAP lento responde 409 EM_ANDAMENTO: repete sem o alerta global a cada tentativa
  getPendentes() : Observable<Array<Autorizacao>>{
    return aguardarPrevia(this.httpCliente
      .get<Array<Autorizacao>>(this.url+"/pendentes", { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }))
      .pipe(map(it => (it || []).map(a => this.toAutorizacao(a))))
  }

  //historico completo, pra auditoria
  getTodas() : Observable<Array<Autorizacao>>{
    return aguardarPrevia(this.httpCliente
      .get<Array<Autorizacao>>(this.url, { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }))
      .pipe(map(it => (it || []).map(a => this.toAutorizacao(a))))
  }

  aprovar(id : number) : Observable<Autorizacao>{
    return this.httpCliente
      .post<Autorizacao>(this.url+"/"+id+"/aprovar", null)
      .pipe(map(it => this.toAutorizacao(it)))
  }

  rejeitar(id : number, observacao : string) : Observable<Autorizacao>{
    return this.httpCliente
      .post<Autorizacao>(this.url+"/"+id+"/rejeitar", observacao)
      .pipe(map(it => this.toAutorizacao(it)))
  }
}
