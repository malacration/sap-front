import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { EMPTY, expand, map, Observable, reduce } from 'rxjs';
import { ConfigService } from '../../../../core/services/config.service';
import { DocumentAngularSave } from '../../../../sap/service/document/document-angular-save';
import { PedidoVenda } from '../../../../sap/model/document/pedido-venda.model';
import { NextLink } from '../../../../sap/model/next-link';

@Injectable({
  providedIn: 'root'
})
export class OrderSalesService  implements DocumentAngularSave{

  url = "http://localhost:8080/pedido-venda"

  constructor(private config : ConfigService, private hppCliente : HttpClient) {
      this.url = config.getHost()+"/pedido-venda"
  }

  save(body : PedidoVenda) : Observable<any>{
    return this.hppCliente.post<any>(this.url+"/angular",body)
  }

  // Segue o nextLink ate acabar (mesmo POST findAllLoadOrders de PedidosVendaService): o salvar da edicao
  // trata pedido ausente da lista como remocao, entao a lista tem que vir inteira.
  getPedidosBy(ordemId: number): Observable<PedidoVenda[]> {
    return this.hppCliente
      .get<NextLink<PedidoVenda>>(`${this.url}/findLoadOrders`, {
        params: { U_Ordem_Carregamento: ordemId.toString() }
      })
      .pipe(
        expand(r => r?.nextLink ? this.hppCliente.post<NextLink<PedidoVenda>>(`${this.url}/findAllLoadOrders`, r.nextLink) : EMPTY),
        reduce((acc: any[], r) => acc.concat(r?.content ?? []), []),
        map(itens => itens.map((item: any) => Object.assign(new PedidoVenda(), item)))
      );
  }
}
