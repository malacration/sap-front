import { Injectable } from "@angular/core";
import { ConfigService } from "../../core/services/config.service";
import { HttpClient, HttpContext } from "@angular/common/http";
import { Page } from "../model/page.model";
import { Observable, catchError, from, map, switchMap, throwError } from "rxjs";
import { SCREEN_SHOWS_ERRORS, SILENT_ERRORS } from "../../interceptors/error.interceptor";
import { OperacaoContrato } from "./adiantamento-contrato.service";
import { aguardarOperacao, aguardarPrevia } from "./aguardar-operacao";
import {LinhaItem, SaldoItemContrato, VendaFutura} from "../model/venda/venda-futura"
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
  /** Nulo quando o cadastro nao pode ser lido; o pagamento continua valendo. */
  cliente : ClienteMinuta | null
}

/** Valores prontos para mostrar. Contrato cancelado: nulo no que falta entregar e nas comparações. */
export interface ResumoContrato {
  contrato: number;
  situacao: 'BALANCEADO' | 'FALTAM' | 'SOBRAM' | 'CANCELADO';
  /** Produtos + `frete`. */
  total: number;
  frete: number;
  /** Notas de entrega menos devoluções, com o frete delas. */
  entregue: number;
  /** Só os produtos, como na lista; o frete das próximas notas é `freteAEntregar`. */
  aEntregar: number | null;
  freteAEntregar: number | null;
  adiantamentos: number;
  /** Quanto de `adiantamentos` já foi pago. */
  recebido: number;
  /** Quanto falta ou sobra em adiantamentos, sempre positivo: `situacao` diz qual. */
  diferenca: number | null;
  /** Entregue acima do que os adiantamentos cobrem. */
  entregueSemCobertura: number | null;
  /** Quanto falta (ou, negativo, passa) para entregue + a entregar fecharem com o total. Não é desbalanceamento. */
  diferencaDasNotas: number | null;
}

export interface VendedorDaLista { codigo: number; nome: string }

/** `cpfCnpj` como esta no cadastro; `logradouro` ja traz o tipo (RUA, AV). O endereco e o da localidade do contrato. */
export interface ClienteMinuta {
  codigo : string | null
  nome : string | null
  cpfCnpj : string | null
  enderecoEntrega : { logradouro : string | null, numero : string | null, bairro : string | null, cidade : string | null, estado : string | null } | null
}

/** Endereco de entrega do cliente, para a retirada. `padrao`: o que a tela ja traz escolhido; so um da lista. */
export interface EnderecoEntregaContrato {
  AddressName : string | null
  AddressType : string | null
  Street : string | null
  StreetNo : string | null
  ZipCode : string | null
  U_Localidade : number | null
  padrao : boolean
}

export interface PreviaAdiantamentos {
  total: number;
  saldo: number;
  avisos?: string[];
  bloqueio?: string | null;
  /** O que a confirmacao vai gerar. */
  parcelas?: Array<{ parcela: number; vencimento: string; valor: number }>;
  /** Uma emissao anterior parou no meio: `parcelas` sao so as que faltam. */
  retomada?: boolean;
  adiantamentos: Array<{
    docEntry: number; docNum: number; vencimento: string; valor: number;
    classe: string; valorConsiderado: number;
  }>;
}

/** O que cancelar o contrato vai fazer: `devolver` sao os adiantamentos sem pagamento; `bloqueios` impede, `avisos` nao. */
export interface PreviaEncerramento {
  contrato: number;
  status: string;
  devolver: Array<{ docEntry: number; docNum: number; vencimento: string; valor: number }>;
  bloqueios: string[];
  avisos?: string[];
}

@Injectable({
    providedIn: 'root'
  })
export class VendaFuturaService{

    url = "http://localhost:8080/contrato-venda-futura"

    constructor(private config : ConfigService, private http : HttpClient){
        this.url = config.getHost()+"/contrato-venda-futura"
    }

    /** Pagamento do pedido de origem e dados do cliente, para a minuta do contrato. */
    negociacao(docEntry : number): Observable<NegociacaoContrato> {
      return aguardarPrevia(this.http.get<NegociacaoContrato>(`${this.url}/${docEntry}/negociacao`, this.erroNaTela()))
    }

    /** Lista vazia = cliente sem endereco de entrega; leitura que falha vem como erro. */
    enderecosEntrega(docEntry : number): Observable<EnderecoEntregaContrato[]> {
      return aguardarPrevia(this.http.get<EnderecoEntregaContrato[]>(`${this.url}/${docEntry}/enderecos-entrega`, this.erroNaTela()))
    }

    get(id : string): Observable<VendaFutura> {
      let url = this.url+"/"+id
      return aguardarPrevia(this.http.get<VendaFutura>(url, this.erroNaTela())).pipe(
        map((venda) => {
          return this.vendaFuturaAssing(venda);
        })
      );
    }

    getNextLink(nextLink: string): Observable<Page<VendaFutura>> {
      let url = this.url+"/nextlink"
      return aguardarPrevia(this.http.post<Page<VendaFutura>>(url,nextLink, this.erroNaTela())).pipe(
        map((page) => {
          page.content = page.content.map((venda) => {
            return this.vendaFuturaAssing(venda);
          });
          return page;
        })
      );
    }
    
    /** `status` "todos" = qualquer um. `situacoes`: o contrato precisa atender a todas (ver FILTROS_CONTRATO). */
    getAll(filialSelecionada : string, idContrato : string, status : string, cardCode : string = '-1',
           mais : { vendedor?: string | null, situacoes?: string[] } = {}): Observable<Page<VendaFutura>> {
      const parans = { params:
        {
          'filial' : filialSelecionada,
          'idContrato' : idContrato,
          'status' : status,
          'cliente' : cardCode,
          ...(mais.vendedor && { 'vendedor' : mais.vendedor }),
          ...(mais.situacoes?.length && { 'filtros' : mais.situacoes.join(',') }),
        },
        ...this.erroNaTela(),
      }
      return aguardarPrevia(this.http.get<Page<VendaFutura>>(this.url,parans)).pipe(
        map((page) => {
          page.content = page.content.map((venda) => {
            return this.vendaFuturaAssing(venda);
          });
          return page;
        })
      );
    }

    /** Opcoes do filtro de vendedor; vazia para quem so ve a propria carteira. */
    getVendedores(): Observable<VendedorDaLista[]> {
      return aguardarPrevia(this.http.get<VendedorDaLista[]>(`${this.url}/vendedores`, this.erroNaTela()));
    }

    getAllItens(docEntry : number): Observable<Array<LinhaItem>> {
      let url =  this.url+`/${docEntry}/produtos`
      return aguardarPrevia(this.http.get<Array<LinhaItem>>(url, this.erroNaTela())).pipe(
        map((items) => {
          return items.map(it => Object.assign(new LinhaItem(), it))
        })
      );
    }

    /** Saldo por item. Contrato desconhecido e 404; nulo (204) ou vazio tambem nao e saldo zero. */
    getSaldo(docEntry: number): Observable<SaldoItemContrato[] | null> {
      return aguardarPrevia(this.http.get<SaldoItemContrato[] | null>(`${this.url}/${docEntry}/saldo`, this.silencioso()));
    }

    /** Total, entregue, a entregar e adiantamentos, com as contas da lista. Mesma rota do contrato, para valer o mesmo acesso. */
    getResumo(docEntry: number): Observable<ResumoContrato> {
      return aguardarPrevia(this.http.get<ResumoContrato>(`${this.url}/${docEntry}?resumo=1`, this.erroNaTela()));
    }

    getEntregas(docEntry: number): Observable<Array<FutureDeliverySales>> {
      return aguardarPrevia(this.http.get<Array<FutureDeliverySales>>(this.url + "/entregas/"+docEntry, this.erroNaTela()))
        .pipe(
          map((it) => {
            return it.map(i => Object.assign(new FutureDeliverySales(), i));
          })
        );
    }

    /** PDF do boleto ja emitido. A recusa chega como Blob, pelo responseType: volta a ser JSON para a tela ler a mensagem. */
    boletoPdf(contrato: number, adiantamento: number, parcela: number): Observable<Blob> {
      return this.http.get(`${this.url}/${contrato}/adiantamentos/${adiantamento}/parcelas/${parcela}/boleto`, { ...this.erroNaTela(), responseType: 'blob' }).pipe(
        catchError(err => err?.error instanceof Blob
          ? from(err.error.text().then(JSON.parse).catch((): null => null)).pipe(switchMap(error => throwError(() => ({ status: err.status, error }))))
          : throwError(() => err)));
    }

    baixarComSpread(docEntry: number, spread: number): Observable<any> {
      return this.http.post<any>(this.url + "/baixar-com-spread/" + docEntry, { spread }, this.erroNaTela())
    }

    listarPendentesBaixa(docEntryContrato: number): Observable<EntregaPendenteBaixa[]> {
      return aguardarPrevia(this.http.get<EntregaPendenteBaixa[]>(this.url + "/pendentes-baixa/" + docEntryContrato, this.erroNaTela())).pipe(
        map(list => list.map(it => Object.assign(new EntregaPendenteBaixa(), it)))
      );
    }


    previaEncerramento(docEntry: number): Observable<PreviaEncerramento> {
      return this.http.get<PreviaEncerramento>(`${this.url}/${docEntry}/encerramento/previa`, this.erroNaTela());
    }

    encerrarContrato(docEntry: number): Observable<OperacaoContrato> {
      return this.http.post<OperacaoContrato>(`${this.url}/${docEntry}/encerrar`, {}, this.erroNaTela());
    }

    aguardarEncerramento(docEntry: number, inicial: OperacaoContrato, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
      return aguardarOperacao(() => this.http.get<OperacaoContrato>(
        `${this.url}/${docEntry}/encerramento/operacoes/${encodeURIComponent(inicial.id)}`, this.erroNaTela()), intervaloMs, limiteMs);
    }

    /** Leitura de fundo: sem alerta e sem ir para o login. */
    private silencioso() { return { context: new HttpContext().set(SILENT_ERRORS, true) }; }

    /** A tela trata o proprio erro, sem o alerta global por cima; o 401 segue o caminho normal. */
    private erroNaTela() { return { context: new HttpContext().set(SCREEN_SHOWS_ERRORS, true) }; }

    private vendaFuturaAssing(it) : VendaFutura{
      const vendaFutura = Object.assign(new VendaFutura(), it);
      if(vendaFutura.AR_CF_LINHACollection){
        vendaFutura.AR_CF_LINHACollection = vendaFutura?.AR_CF_LINHACollection?.map(item => 
          Object.assign(new LinhaItem(), item)
        );
      }
      return vendaFutura
    }

    trocar(pedido : PedidoTroca) : Observable<any> {
      return this.http.post<any>(this.url+"/troca",pedido)
    }

    retirar(body : PedidoRetirada) : Observable<any>{
      return this.http.post<any>(this.url+"/pedido-retirada",body, this.erroNaTela())
    }

    iniciarEmissao(docEntry: number, pedido: { chave: string; valorConferido: number }): Observable<OperacaoContrato | null> {
      return this.http.post<OperacaoContrato | null>(`${this.url}/${docEntry}/emissao-adiantamentos`, pedido, this.erroNaTela());
    }

    operacaoEmissao(docEntry: number, id: string): Observable<OperacaoContrato | null> {
      return this.http.get<OperacaoContrato | null>(`${this.url}/${docEntry}/emissao-adiantamentos/operacoes/${encodeURIComponent(id)}`, this.erroNaTela());
    }

    aguardarEmissao(docEntry: number, inicial: OperacaoContrato, intervaloMs = 2000, limiteMs = 180000): Observable<OperacaoContrato> {
      return aguardarOperacao(() => this.operacaoEmissao(docEntry, inicial.id), intervaloMs, limiteMs);
    }

    previaAdiantamentos(docEntry: number): Observable<PreviaAdiantamentos> {
      return this.http.get<PreviaAdiantamentos>(`${this.url}/${docEntry}/previa-emissao-adiantamentos`, this.erroNaTela());
    }

    vincularDevolucao(docEntryContrato : number, devolucaoDocNum : number, notaSaidaDocEntry : number) : Observable<any> {
      return this.http.post<any>(this.url+"/"+docEntryContrato+"/vincular-devolucao", {
        devolucaoDocNum,
        notaSaidaDocEntry,
      }, this.erroNaTela())
    }

}
