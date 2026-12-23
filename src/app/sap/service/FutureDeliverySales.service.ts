import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ConfigService } from '../../core/services/config.service';
import { FutureDeliverySales } from '../model/markting/future-delivery-sales';
import { SCREEN_SHOWS_ERRORS } from '../../interceptors/error.interceptor';
import { aguardarPrevia } from './aguardar-operacao';

@Injectable({
  providedIn: 'root'
})
export class FutureDeliverySalesService {

  url = "http://localhost:8080/future-sales"

  constructor(private config : ConfigService, private hppCliente : HttpClient) {
      this.url = config.getHost()+"/future-sales"
  }
  
  getPedidosByContrato(docEntry: number): Observable<Array<FutureDeliverySales>> {
    return aguardarPrevia(this.hppCliente.get<Array<FutureDeliverySales>>(this.url + "/pedidos/"+docEntry,
      { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }))
      .pipe(
        map((it) => {
          return it.map(i => Object.assign(new FutureDeliverySales(), i));
        })
      );
  }
}