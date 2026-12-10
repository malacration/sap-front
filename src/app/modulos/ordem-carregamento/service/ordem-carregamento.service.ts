import { Injectable } from '@angular/core';
import { ConfigService } from '../../../core/services/config.service';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { Page } from '../../../sap/model/page.model';
import { LinhaItem } from '../../../sap/model/venda/venda-futura';
import { OrdemCarregamento } from '../models/ordem-carregamento';
import { OrdemCarregamentoDto } from '../models/ordem-carregamento-dto';
import { DocumentList } from '../../../sap/model/markting/document-list';
import { PedidoVenda } from '../../../sap/model/document/pedido-venda.model';

export interface ResultadoBoleto {
  nota: string;
  situacao: 'GERADO' | 'JA_TINHA' | 'JA_PAGA' | 'NAO_E_BOLETO' | 'ERRO';
  mensagem: string;
}

export interface ResultadoSincronizacaoNotas {
  vinculadas: number[];
  jaVinculadas: number[];
  // notas que ja estao em outra ordem de carregamento
  conflitos: number[];
  pedidosSemNota: number[];
  // retiradas de fatura de reserva ainda pendentes (mantem todosFaturados=false)
  faturasReservaPendentes?: number;
  // entregas de venda futura feitas direto no SAP: vinculadas agora / nao vinculadas (passam da quantidade da retirada)
  entregasVinculadas?: number[];
  entregasConflito?: number[];
  todosFaturados: boolean;
}

export interface CarregamentoDetalhes {
  DocEntry: number;
  Quantity: number;
  Weight1: number;
  docEntryQuantity: number;
}

export interface OrdemCarregamentoFilter {
  id?: string | null;
  status?: string | null;
  createDateFrom?: string | null;
  createDateTo?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class OrdemCarregamentoService {
  private url: string;

  constructor(private config: ConfigService, private http: HttpClient) {
    this.url = `${this.config.getHost()}/carregamento`;
  }

  get(id: string): Observable<OrdemCarregamento> {
    return this.http.get<OrdemCarregamento>(`${this.url}/${id}`).pipe(
      map((ordem) => this.ordemCarregamentoAssign(ordem))
    );
  }

  getAll(
    page: number,
    allVendedores: boolean = false,
    filters?: OrdemCarregamentoFilter
  ): Observable<Page<OrdemCarregamento>> {
    const endpoint = allVendedores ? `${this.url}/all` : this.url;
    let params = new HttpParams().set('page', page.toString());

    if (filters?.id) {
      params = params.set('id', filters.id);
    }

    if (filters?.status) {
      params = params.set('status', filters.status);
    }

    if (filters?.createDateFrom) {
      params = params.set('createDateFrom', filters.createDateFrom);
    }

    if (filters?.createDateTo) {
      params = params.set('createDateTo', filters.createDateTo);
    }

    return this.http.get<Page<OrdemCarregamento>>(endpoint, { params }).pipe(
      map((page) => {
        const shouldHideFailed = filters?.status !== 'Falhou';
        page.content = page.content
          .filter((ordem) => !shouldHideFailed || ordem.U_Status !== 'Falhou')
          .map((ordem) => this.ordemCarregamentoAssign(ordem));
        return page;
      })
    );
  }

  save(body: OrdemCarregamentoDto): Observable<any> {
    return this.http.post<any>(`${this.url}`, body);
  }

  finalizar(id: number): Observable<any> {
    return this.http.post(`${this.url}/${id}/finalizar`, {});
  }

  // Vincula a ordem as notas ja emitidas no SAP; nao fecha a ordem.
  sincronizarNotas(id: number): Observable<ResultadoSincronizacaoNotas> {
    return this.http.post<ResultadoSincronizacaoNotas>(`${this.url}/${id}/sincronizar-notas`, {});
  }

  // Linhas de fatura de reserva ainda sem entrega (Quantity = saldo), no formato que o modal de lotes ja usa.
  getEntregasPendentes(id: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.url}/${id}/entregas-pendentes`);
  }

  // Linhas que ainda faltam faturar numa ordem que ja tem notas; 400 {mensagem} quando a geracao esta recusada.
  getLinhasAGerar(id: number): Observable<{ DocEntry: number; LineNum: number; DocNum: number; ItemCode: string; Quantity: number }[]> {
    return this.http.get<any[]>(`${this.url}/${id}/linhas-a-gerar`);
  }

  // Quantidade em ordens Abertas de todos os itens: { ItemCode: quantidade }.
  getEstoqueEmCarregamentoItens(): Observable<{ [itemCode: string]: number }> {
    return this.http.get<{ [itemCode: string]: number }>(`${this.url}/estoque-em-carregamento-itens`);
  }

  cancelar(id: number): Observable<any> {
    return this.http.post(`${this.url}/${id}/cancel`, {});
  }

  saveSelectedLotes(docEntry: number, lotes: any[]): Observable<any> {
    return this.http.post(`${this.url}/generate-from-loading-order/${docEntry}`, lotes);
  }

  getDetalhes(id: number): Observable<CarregamentoDetalhes[]> {
    return this.http.get<CarregamentoDetalhes[]>(`${this.url}/${id}/detalhes`);
  }

  private ordemCarregamentoAssign(it: any): OrdemCarregamento {
    const ordemCarregamento = Object.assign(new OrdemCarregamento(), it);
    ordemCarregamento.Ord_CRG_LINHACollection = (it.ORD_CRG_LINHACollection || []).map(item =>
      Object.assign(new LinhaItem(), {
        DocEntry: item.docEntry,
        LineId: item.LineId,
        U_orderDocEntry: item.u_orderDocEntry,
        U_docNumPedido: item.u_docNumPedido,
        U_cardCode: item.u_cardCode,
        U_cardName: item.u_cardName,
        U_quantidade: item.u_quantidade,
        U_pesoItem: item.u_pesoItem
      })
    );
    return ordemCarregamento;
  }

  atualizarLogistica(docEntry: number, dados: { U_placa: string, U_motorista: string, U_capacidadeCaminhao?: string | number | null, U_transportadora?: string | null, U_custoFrete?: number | null}): Observable<any>{
    return this.http.post(`${this.url}/${docEntry}/logistica`, dados);
  }

  atualizarStatus(docEntry: number, dados: any): Observable<any> {
    return this.http.post(`${this.url}/${docEntry}/status`, dados);
  }


  getNotasByCarregamentos(idCarregamento: number): Observable<DocumentList[]> {
    const endpoint = `${this.url}/notas/${idCarregamento}`;
    
    return this.http.get<DocumentList[]>(endpoint).pipe(
      map((docs) =>
        docs.map((d) => Object.assign(new DocumentList(), d)) 
      )
    );
  }

    // Pedidos da ordem de carregamento (sap-odbc), paginados por pedido.
    // frete: 'com' | 'sem' | 'todos'.
    searchPedidos(dataInicial: string, dataFinal: string, filial: string, localidades: string[], vendedor: number, cidade: string, frete: string, pagina: number): Observable<{ content: PedidoVenda[]; temMais: boolean }> {
      const params = this.filtrosBusca(dataInicial, dataFinal, filial, localidades, vendedor, cidade).set('frete', frete).set('pagina', String(pagina));
      return this.http
        .get<{ content: PedidoVenda[]; temMais: boolean }>(`${this.url}/search-pedidos`, { params })
        .pipe(
          map((response) => ({ ...response, content: response.content.map((item) => Object.assign(new PedidoVenda(), item)) }))
        );
    }

    // NF de venda futura com saldo, paginada por documento.
    searchFaturas(dataInicial: string, dataFinal: string, filial: string, localidades: string[], vendedor: number, cidade: string, pagina: number): Observable<{ content: PedidoVenda[]; temMais: boolean }> {
      const params = this.filtrosBusca(dataInicial, dataFinal, filial, localidades, vendedor, cidade).set('pagina', String(pagina));
      return this.http
        .get<{ content: PedidoVenda[]; temMais: boolean }>(`${this.url}/search-faturas`, { params })
        .pipe(
          map((response) => ({ ...response, content: response.content.map((item) => Object.assign(new PedidoVenda(), item)) }))
        );
    }

    // Quem fez o que na ordem: uma linha por gravacao (log do SAP).
    historico(idCarregamento: number): Observable<any[]> {
      return this.http.get<any[]>(`${this.url}/${idCarregamento}/historico`);
    }

    statusNotas(idCarregamento: number): Observable<any[]> {
      return this.http.get<any[]>(`${this.url}/notas-status/${idCarregamento}`);
    }

    danfes(idCarregamento: number): Observable<Blob> {
      return this.http.get(`${this.url}/danfes/${idCarregamento}`, { responseType: 'blob' });
    }

    // Gera na BankPlus os boletos que faltam nas NFs da ordem; clicar de novo nao duplica.
    gerarBoletos(idCarregamento: number): Observable<ResultadoBoleto[]> {
      return this.http.post<ResultadoBoleto[]>(`${this.url}/${idCarregamento}/boletos`, {});
    }

    boletos(idCarregamento: number): Observable<Blob> {
      return this.http.get(`${this.url}/boletos/${idCarregamento}`, { responseType: 'blob' });
    }

    private filtrosBusca(dataInicial: string, dataFinal: string, filial: string, localidades: string[], vendedor: number, cidade: string): HttpParams {
      let params = new HttpParams()
        .set('filial', filial.toString())

      if (cidade) {
        params = params.set('cidade', cidade);
      }

      // parametro repetido (localidade=5&localidade=7); o backend aceita ate 10
      for (const localidade of localidades) {
        params = params.append('localidade', localidade);
      }

      if (vendedor != null) {
        params = params.set('vendedor', vendedor.toString());
      }
  
      if (dataInicial) {
        params = params.set('dataInicial', dataInicial);
      }
  
      if (dataFinal) {
        params = params.set('dataFinal', dataFinal);
      }
  
      return params;
    }
}
