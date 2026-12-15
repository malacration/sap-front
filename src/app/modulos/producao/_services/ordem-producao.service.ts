import { Injectable } from "@angular/core"
import { HttpClient, HttpContext, HttpParams } from "@angular/common/http"
import { Observable, map } from "rxjs"
import { ConfigService } from "../../../core/services/config.service"
import { Page } from "../../../sap/model/page.model"
import { MapaRelacoesResponse } from "../../../sap/model/mapa-relacoes"
import { OrdemProducao } from "../_model/ordem-producao"
import { SILENT_ERRORS } from "../../../interceptors/error.interceptor"

@Injectable({
    providedIn: 'root'
})
export class OrdemProducaoService {

    private url : string

    constructor(config : ConfigService, private http : HttpClient) {
        this.url = config.getHost()+"/ordens-producao"
    }

    // status/tipo vazio = todos; varios repetem o parametro (?status=A&status=B). de/ate em AAAA-MM-DD (lancamento).
    listar(page : number, status : Array<string> = [], tipos : Array<string> = [], de? : string, ate? : string) : Observable<Page<OrdemProducao>> {
        let params = new HttpParams().set('page', page.toString())
        status.forEach(it => params = params.append('status', it))
        tipos.forEach(it => params = params.append('tipo', it))
        if(de)
            params = params.set('de', de)
        if(ate)
            params = params.set('ate', ate)
        return this.http.get<Page<any>>(this.url, { params }).pipe(
            map(pagina => ({ ...pagina, content: (pagina.content ?? []).map(OrdemProducao.from) }))
        )
    }

    // Ordem com as linhas (materias-primas) e o numero de bateladas.
    detalhe(absoluteEntry : number) : Observable<OrdemProducao> {
        return this.http.get<any>(`${this.url}/${absoluteEntry}`).pipe(map(OrdemProducao.from))
    }

    // Lote e/ou validade digitados no detalhe. So vai o campo alterado (o outro fica como esta no SAP);
    // null limpa. Validade em AAAA-MM-DD. Erro sem modal: a tela mostra a mensagem junto do campo.
    atualizarLoteValidade(absoluteEntry : number, campos : { U_lote_producao? : string, U_validade_producao? : string }) : Observable<OrdemProducao> {
        return this.http.patch<any>(`${this.url}/${absoluteEntry}`, campos, {
            context: new HttpContext().set(SILENT_ERRORS, true),
        }).pipe(map(OrdemProducao.from))
    }

    // Um nivel do rastreio: o lote, a OP que o gerou e os lotes que ela consumiu. item vai no clique de um
    // lote do mapa (o numero do lote so e unico junto do item); na busca digitada fica de fora.
    rastreioLote(lote : string, item? : string) : Observable<MapaRelacoesResponse> {
        let params = new HttpParams().set('lote', lote)
        if(item)
            params = params.set('item', item)
        return this.http.get<MapaRelacoesResponse>(`${this.url}/rastreio-lote`, { params })
    }

    // Destino do lote: OPs que o consumiram, lotes que elas geraram e as vendas com o cliente.
    rastreioDestino(lote : string, item : string) : Observable<MapaRelacoesResponse> {
        const params = new HttpParams().set('lote', lote).set('item', item)
        return this.http.get<MapaRelacoesResponse>(`${this.url}/rastreio-lote/destino`, { params })
    }
}
