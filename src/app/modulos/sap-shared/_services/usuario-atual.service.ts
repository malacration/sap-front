import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ConfigService } from '../../../core/services/config.service';
import { UsuarioAtual } from '../../../sap/model/usuario-atual';
import { SILENT_ERRORS } from '../../../interceptors/error.interceptor';

@Injectable({
  providedIn: 'root'
})
export class UsuarioAtualService {

  url = "http://localhost:8080/me"

  constructor(private config : ConfigService, private httpCliente : HttpClient) {
    this.url = config.getHost()+"/me"
  }

  /** `silencioso`: quem chama trata o erro, sem o alerta global. */
  get(silencioso = false) : Observable<UsuarioAtual>{
    return this.httpCliente
      .get<UsuarioAtual>(this.url, { context: new HttpContext().set(SILENT_ERRORS, silencioso) })
      .pipe(map(it => Object.assign(new UsuarioAtual(), it)))
  }
}
