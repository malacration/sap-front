import { Injectable } from "@angular/core";
import { ConfigService } from "../../core/services/config.service";
import { HttpClient } from "@angular/common/http";
import { Page } from "../model/page.model";
import { Observable, map } from "rxjs";
import {LinhaItem, VendaFutura} from "../model/venda/venda-futura"
import { PedidoRetirada } from "../model/venda/pedido-retirada";
import { PedidoTroca } from "../model/venda/pedido-troca";
import { FutureDeliverySales } from "../model/markting/future-delivery-sales";
import { EntregaPendenteBaixa } from "../model/venda/entrega-pendente-baixa";

export interface NegociacaoContrato {
  formaPagamentoCodigo : string | null
  formaPagamento : string | null
  condicaoPagamentoCodigo : number | null
  condicaoPagamento : string | null
  quantidadeParcelas : number | null
}

export interface PreviaAdiantamentos {
  total: number;
  saldo: number;
  adiantamentos: Array<{
    docEntry: number; docNum: number; vencimento: string; valor: number;
    classe: string; valorConsiderado: number;
  }>;
}

@Injectable({
    providedIn: 'root'
  })
export class VendaFuturaService{

    url = "http://localhost:8080/contrato-venda-futura"

    constructor(private config : ConfigService, private http : HttpClient){
        this.url = config.getHost()+"/contrato-venda-futura"
    }

    /** Forma de pagamento e parcelamento do pedido de origem, para a minuta do contrato. */
    negociacao(docEntry : number): Observable<NegociacaoContrato> {
      return this.http.get<NegociacaoContrato>(`${this.url}/${docEntry}/negociacao`)
    }

    get(id : string): Observable<VendaFutura> {
      let url = this.url+"/"+id
      return this.http.get<VendaFutura>(url).pipe(
        map((venda) => {
          return this.vendaFuturaAssing(venda);
        })
      );
    }

    getNextLink(nextLink: string): Observable<Page<VendaFutura>> {
      let url = this.url+"/nextlink"
      return this.http.post<Page<VendaFutura>>(url,nextLink).pipe(
        map((page) => {
          page.content = page.content.map((venda) => {
            return this.vendaFuturaAssing(venda);
          });
          return page;
        })
      );
    }
    
    getAll(filialSelecionada : string, idContrato : string, status : string, cardCode : string = '-1'): Observable<Page<VendaFutura>> {
      const parans = { params:
        {
          'filial' : filialSelecionada,
          'idContrato' : idContrato,
          'status' : status,
          'cliente' : cardCode,
        },
      }
      return this.http.get<Page<VendaFutura>>(this.url,parans).pipe(
        map((page) => {
          page.content = page.content.map((venda) => {
            return this.vendaFuturaAssing(venda);
          });
          return page;
        })
      );
    }

    getAllItens(docEntry : number): Observable<Array<LinhaItem>> {
      let url =  this.url+`/${docEntry}/produtos`
      return this.http.get<Array<LinhaItem>>(url).pipe(
        map((items) => {
          return items.map(it => Object.assign(new LinhaItem(), it))
        })
      );
    }

    getEntregas(docEntry: number): Observable<Array<FutureDeliverySales>> {
      return this.http.get<Array<FutureDeliverySales>>(this.url + "/entregas/"+docEntry)
        .pipe(
          map((it) => {
            return it.map(i => Object.assign(new FutureDeliverySales(), i));
          })
        );
    }

    /** Muda estado no SAP: POST e so para vf_devolucao_entrega/admin da filial da nota (o backend confere). */
    cancelarConciliacao(docEntry) : Observable<string>{
      let url = this.url+"/devolver/"+docEntry
      return this.http.post<string>(url, {})
    }

    baixarComSpread(docEntry: number, spread: number): Observable<any> {
      return this.http.post<any>(this.url + "/baixar-com-spread/" + docEntry, { spread })
    }

    listarPendentesBaixa(docEntryContrato: number): Observable<EntregaPendenteBaixa[]> {
      return this.http.get<EntregaPendenteBaixa[]>(this.url + "/pendentes-baixa/" + docEntryContrato).pipe(
        map(list => list.map(it => Object.assign(new EntregaPendenteBaixa(), it)))
      );
    }


    encerrarContrato(docEntry) : Observable<string>{
      let url = this.url+"/encerrar/"+docEntry
      return this.http.get<string>(url)
    }

    private vendaFuturaAssing(it) : VendaFutura{
      const vendaFutura = Object.assign(new VendaFutura(), it);
      if(vendaFutura.AR_CF_LINHACollection){
        vendaFutura.AR_CF_LINHACollection = vendaFutura?.AR_CF_LINHACollection?.map(item => 
          Object.assign(new LinhaItem(), item)
        );
      }
      return vendaFutura
    }

    /**
     * Preenche a condicao de pagamento de contrato antigo com a do pedido original. O valor e
     * resolvido no back - aqui so se dispara. Idempotente.
     */
    sanitizarCondicaoPagamento(docEntry : number) : Observable<VendaFutura> {
      return this.http.post<any>(this.url+"/"+docEntry+"/condicao-pagamento/sanitizar", {})
        .pipe(map(it => this.vendaFuturaAssing(it)))
    }

    trocar(pedido : PedidoTroca) : Observable<any> {
      return this.http.post<any>(this.url+"/troca",pedido)
    }

    retirar(body : PedidoRetirada) : Observable<any>{
      return this.http.post<any>(this.url+"/pedido-retirada",body)
    }

    emitirBoletos(docEntry : number){
      return this.http.get<{ avisos?: string[] } | null>(this.url+"/emitir-boletos/"+docEntry)
    }

    previaAdiantamentos(docEntry: number): Observable<PreviaAdiantamentos> {
      return this.http.get<PreviaAdiantamentos>(`${this.url}/${docEntry}/previa-emissao-adiantamentos`);
    }

    vincularDevolucao(docEntryContrato : number, devolucaoDocNum : number, notaSaidaDocEntry : number) : Observable<any> {
      return this.http.post<any>(this.url+"/"+docEntryContrato+"/vincular-devolucao", {
        devolucaoDocNum,
        notaSaidaDocEntry,
      })
    }

}
