import { BrowserModule } from '@angular/platform-browser';
import { APP_INITIALIZER, DEFAULT_CURRENCY_CODE, LOCALE_ID, NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { HttpClient, HTTP_INTERCEPTORS } from '@angular/common/http';
import { CoreModule } from './core/core.module';
import { SharedModule } from './shared/shared.module';

import { AppRoutingModule } from './app-routing.module';

import {BrowserAnimationsModule} from '@angular/platform-browser/animations';


// NG Translate

import { AppComponent } from './app.component';
import { HeaderComponent } from './layout/header/header.component';
import { StoreModule } from '@ngrx/store';
import { uiReducer } from './store/ui/reducer';
import { MenuSidebarComponent } from './layout/menu-sidebar/menu-sidebar.component';
import { MenuItemComponent } from './layout/menu-sidebar/menu-item/menu-item.component';
import { HomeComponent } from './home/home.component';
import { RomaneioFazendaInsumoComponent } from './sap/components/romaneio-fazenda-insumo/romaneio-fazenda-insumo.component';
import { RomaneioComponent } from './sap/components/romaneio/romaneio.component';
import { RomaneioFazendaInsumoService } from './sap/service/romaneio-fazenda-insumo.service';
import { TransferenciaClientesComponent } from './sap/components/transferencia-clientes/transferencia.clientes.component';



import { NgxPaginationModule } from 'ngx-pagination';
import { AlertService } from './shared/service/alert.service';
import { ErrorInterceptor } from './interceptors/error.interceptor';
import { BusinessPlacesService } from './sap/service/business-places.service';
import { FilterBusinessPlaceComponent } from './sap/components/filters/business-place/filter-business-place.component';
import { FilterNumeroNfComponent } from './sap/components/filters/numero-nf/filter-numero-nf.component';
import { CadastroComponent } from './sap/components/cadastro/cadastro.component';
import { NovoParceiroComponent } from './sap/components/parceiro-negocio/novo-parceiro/novo-parceiro.component';
import { EnderecoComponent } from './sap/components/cadastro/endereco/endereco.component';
import { ReferenciaComponent } from './sap/components/cadastro/referencia-comercial/referencia.component';
import { StateService } from './sap/service/addresses/state.service';
import { CitySelectComponent } from './sap/components/form/select/city/city-select.component';
import { CityService } from './sap/service/addresses/city.service';
import { FileUploadComponent } from './shared/components/file-upload/file-upload.component';
import { FaturasComponent } from './sap/components/faturas/faturas.component';
import { FaturaSelecionadaComponent } from './sap/components/faturas/fatura-selecionada/fatura-selecionada.component';
import { FaturasService } from './sap/service/fatura/faturas.service';

import { CpfCnpjPipe } from './shared/directives/pipes/cpf-cnpj-pipe';
import { MomentPipe } from './shared/directives/pipes/moment-pipe';
import localeBr from '@angular/common/locales/pt';
import { CurrencyPipe, registerLocaleData } from '@angular/common';
import { ListaFaturaComponent } from './sap/components/faturas/lista-fatura/lista-fatura.component';
import { AutenticacaoFaturaComponent } from './sap/components/faturas/autenticacao-fatura/autenticacao-fatura.component';
import { RadioComponent } from './sap/components/form/radio/radio.component';
import { OneTimePasswordService } from './sap/service/one-time-password.service';
import { JwtInterceptor } from './interceptors/jwt.interceptor';
import { DatasComponent } from './sap/components/filters/datas/datas.component';
import { DocumentStatementComponent } from './sap/components/document/documento.statement.component';
import { ItensComponent } from './sap/components/document/itens/itens.component';
import { BsModalService } from 'ngx-bootstrap/modal';
import { ItemSearchComponent } from './sap/components/search/item-search/item.component';
import { LotesItemComponent } from './sap/components/search/item-search/lotes-item/lotes-item.component';
import { ItemService } from './sap/service/item.service';
import { BranchService } from './sap/service/branch.service';
import { StateSelectComponent } from './sap/components/form/select/state/state-select.component';
import { FormaPagamentoSelectComponent } from './sap/components/form/select/forma-pagamento/forma-pagamento-select.component';
import { CondicaoPagamentoSelectComponent } from './sap/components/form/select/condicao-pagamento/condicao-pagamento-select.component';
import { CondicaoPagamentoService } from './sap/service/condicao-pagamento.service';
import { CurrencyInputComponent } from './shared/components/currency/currency-input.component';
import { LoginComponent } from './shared/components/login/login.component';
import { ListComponent } from './sap/components/marketing-document/core/list/list.component';
import { CotacoesStatementComponent } from './sap/components/marketing-document/cotacao-statement/cotacoes-statement.component';
import { DocumentCoreComponent } from './sap/components/marketing-document/core/document-core.component';
import { CotacaoService } from './sap/service/document/cotacao.service';
import { VendaFuturaStatementComponent } from './sap/components/venda-futura/venda-futura-statement.component';
import { GrupoAlternadoresComponent } from './sap/components/venda-futura/grupo-alternadores.component';
import { VendaFuturaSingleComponent } from './sap/components/venda-futura/single/single.component';
import { VincularAdiantamentoComponent } from './sap/components/venda-futura/vincular-adiantamento/vincular-adiantamento.component';
import { PedidosVendaService } from './sap/service/document/pedidos-venda.service';
import { PedidosVendaStatementComponent } from './sap/components/marketing-document/pedido-venda-statement/pedidos-venda-statement.component';
import { DocumentListSingleComponent } from './sap/components/marketing-document/core/single-document-list/single-document-list.component';
import { DownPaymentService } from './sap/service/DownPaymentService';
import { RetiradaComponent } from './sap/components/venda-futura/retirada/retirada.component';
import { FutureDeliverySalesService } from './sap/service/FutureDeliverySales.service';
import { FormaPagamentoService } from './sap/service/forma-pagamento.service';
import { ParceiroNegocioComponent } from './sap/components/parceiro-negocio/parceiro-negocio.component';
import { LinkAtualizacaoCadastralComponent } from './sap/components/parceiro-negocio/link-atualizacao-cadastral/link-atualizacao-cadastral.component';
import { ParceiroNegocioSingleComponent } from './sap/components/parceiro-negocio/single-parceiro-negocio/single-parceiro-negocio.component';
import { RegiaoComponent } from './sap/components/regiao/regiao.component';
import { NormalizacaoCadastroComponent } from './sap/components/normalizacao-cadastro/normalizacao-cadastro.component';
import { LancamentoRetornoComponent } from './sap/components/lancamento-retorno/lancamento-retorno.component';
import { SanitizacaoContratoComponent } from './sap/components/sanitizacao-contrato/sanitizacao-contrato.component';
import { SanitizacaoStatusContratoComponent } from './sap/components/sanitizacao-status-contrato/sanitizacao-status-contrato.component';
import { CorrecaoPendenciaComponent } from './sap/components/correcao-pendencia/correcao-pendencia.component';
import { ContratosExcluidosComponent } from './sap/components/correcao-pendencia/contratos-excluidos.component';
import { RegiaoFretePdfComponent } from './sap/components/regiao/regiao-frete-pdf/regiao-frete-pdf.component';
import { LocalidadeComponent } from './sap/components/localidade/localidade.component';
import { MapaRelacoesComponent } from './sap/components/mapa-relacoes/mapa-relacoes.component';
import { MapaRelacoesGrafoComponent } from './sap/components/mapa-relacoes/grafo/mapa-relacoes-grafo.component';
import { MapaRelacoesModalButtonComponent } from './sap/components/mapa-relacoes/modal-button/mapa-relacoes-modal-button.component';
import { RastreioLoteComponent } from './modulos/producao/componentes/rastreio-lote/rastreio-lote.component';
import { ComissaoComponent } from './sap/components/comissao/comissao.component';
import { AutorizacaoComponent } from './sap/components/autorizacao/autorizacao.component';
import { AutorizadorComponent } from './sap/components/autorizador/autorizador.component';
import { RegraFilialComponent } from './sap/components/regra-filial/regra-filial.component';
import { LiberacaoTravaComponent } from './sap/components/liberacao-trava/liberacao-trava.component';
import { RegrasTravaComponent } from './sap/components/regras-trava/regras-trava.component';
import { AgendaEmailComponent } from './sap/components/agenda-email/agenda-email.component';
import { MeusDadosComponent } from './sap/components/meus-dados/meus-dados.component';
import { DocumentosSapComponent } from './sap/components/documentos-sap/documentos-sap.component';
import { RegrasAcessoComponent } from './sap/components/regras-acesso/regras-acesso.component';
import { QuotationService } from './sap/service/document/quotation.service';
import { TrocaComponent } from './sap/components/venda-futura/troca/troca.component';
import { SobrasAdiantamentoComponent } from './sap/components/venda-futura/sobras-adiantamento/sobras-adiantamento.component';
import { HistoricoContratoComponent } from './sap/components/venda-futura/historico-contrato/historico-contrato.component';
import { ResumoContratoComponent } from './sap/components/venda-futura/resumo-contrato/resumo-contrato.component';
import { DevolucaoEntregaComponent } from './sap/components/venda-futura/devolucao-entrega/devolucao-entrega.component';
import { DescontoComponent } from './sap/components/document/desconto/desconto.component';
import { GerarPixComponent } from './shared/components/gerar-pix/gerar-pix.component';
import { PixLinkComponent } from './shared/components/pix-link/pix-link.component';
import { StatusPagamentoPixComponent } from './sap/components/status-pagamento-pix/status-pagamento-pix.component';
import { PixPageComponent } from './modulos/financeiro/pix-page/pix-page.component';
import { ImportacaoLancamentoComponent } from './sap/components/importacao-lancamento/importacao-lancamento.component';
import { GerarPdfComponent } from './sap/components/venda-futura/gerar-pdf/gerar-pdf.component';
import { ServiceWorkerModule } from '@angular/service-worker';
import { APP_CONFIG } from '../environments/environment';
import { NovaVersaoComponent } from './core/nova-versao/nova-versao.component';
import { OfflineStatusComponent } from './core/offline/offline-status/offline-status.component';
import { OfflineHistoryComponent } from './core/offline/offline-history/offline-history.component';
import { OfflineContextService } from './core/offline/offline-context.service';
import { PermissoesApiService } from './core/permissoes-api.service';
import { CalculadoraModule } from './modulos/calculadora-preco-venda/calculadora.module';
import { ProducaoModule } from './modulos/producao/producao.module';
import { LoadingBarModule } from '@ngx-loading-bar/core';
import { LoadingBarRouterModule } from '@ngx-loading-bar/router';
import { LoadingBarHttpClientModule } from '@ngx-loading-bar/http-client';
import { SapSharedModule } from './modulos/sap-shared/sap-shared.module';
import { InvoiceGenerationService } from './sap/service/invoice-generation.service';
import { OrdemCarregamentoModule } from './modulos/ordem-carregamento/ordem-carregamento.module';
import { PainelVendasModule } from './modulos/painel-vendas/painel-vendas.module';
import { RelatorioFreteModule } from './modulos/relatorio-frete/relatorio-frete.module';
import { NecessidadeProducaoModule } from './modulos/necessidade-producao/necessidade-producao.module';
import { QRCodeComponent } from 'angularx-qrcode';
import { CobrancaModule } from './modulos/cobranca/cobranca.module';
import { NotaFiscalLoteModule } from './modulos/nota-fiscal-lote/nota-fiscal-lote.module';
import { RelatorioModule } from './modulos/relatorio/relatorio.module';
import { BsDatepickerModule } from 'ngx-bootstrap/datepicker';
import { TypeaheadModule } from 'ngx-bootstrap/typeahead';


registerLocaleData(localeBr);

 
// AoT requires an exported function for factories

@NgModule({
  declarations: [
    CpfCnpjPipe,
    MenuItemComponent,
    MomentPipe,
    AppComponent,
    HeaderComponent,
    MenuSidebarComponent,
    MenuItemComponent,
    HomeComponent,
    RomaneioComponent,
    RomaneioFazendaInsumoComponent,
    TransferenciaClientesComponent,
    FilterNumeroNfComponent,
    FilterBusinessPlaceComponent,
    CadastroComponent,
    NovoParceiroComponent,
    EnderecoComponent,
    ReferenciaComponent,
    StateSelectComponent,
    CitySelectComponent,
    FileUploadComponent,
    FaturasComponent,
    FaturaSelecionadaComponent,
    ListaFaturaComponent,
    AutenticacaoFaturaComponent,
    RadioComponent,
    DatasComponent,
    DocumentStatementComponent,
    ItensComponent,
    ItemSearchComponent,
    LotesItemComponent,
    FormaPagamentoSelectComponent,
    CondicaoPagamentoSelectComponent,
    CurrencyInputComponent,
    LoginComponent,
    CurrencyInputComponent,
    ListComponent,
    CotacoesStatementComponent,
    PedidosVendaStatementComponent,
    DocumentCoreComponent,
    VendaFuturaStatementComponent,
    GrupoAlternadoresComponent,
    VendaFuturaSingleComponent,
    ResumoContratoComponent,
    VincularAdiantamentoComponent,
    ParceiroNegocioComponent,
    ParceiroNegocioSingleComponent,
    LinkAtualizacaoCadastralComponent,
    RegiaoComponent,
    NormalizacaoCadastroComponent,
    LancamentoRetornoComponent,
    SanitizacaoContratoComponent,
    SanitizacaoStatusContratoComponent,
    CorrecaoPendenciaComponent,
    ContratosExcluidosComponent,
    RegiaoFretePdfComponent,
    LocalidadeComponent,
    MapaRelacoesComponent,
    MapaRelacoesGrafoComponent,
    MapaRelacoesModalButtonComponent,
    // Tela de Producao, mas declarada aqui porque usa o grafo do mapa de relacoes (declarado neste modulo).
    RastreioLoteComponent,
    ComissaoComponent,
    AutorizacaoComponent,
    AutorizadorComponent,
    RegraFilialComponent,
    LiberacaoTravaComponent,
    RegrasTravaComponent,
    AgendaEmailComponent,
    RegrasAcessoComponent,
    MeusDadosComponent,
    DocumentosSapComponent,
    RetiradaComponent,
    GerarPdfComponent,
    DocumentListSingleComponent,
    PedidosVendaStatementComponent,
    DescontoComponent,
    TrocaComponent,
    SobrasAdiantamentoComponent,
    HistoricoContratoComponent,
    DevolucaoEntregaComponent,
    GerarPixComponent,
    PixLinkComponent,
    StatusPagamentoPixComponent,
    PixPageComponent,
    ImportacaoLancamentoComponent,
    NovaVersaoComponent,
    OfflineStatusComponent,
    OfflineHistoryComponent,
  ],
  imports: [
    // Providers do datepicker uma vez so; o campo (app-campo-data) vem do SharedModule.
    BsDatepickerModule,
    TypeaheadModule,
    NgxPaginationModule,
    CalculadoraModule,
    BrowserModule,
    BrowserAnimationsModule,
    ProducaoModule,
    FormsModule,
    CoreModule,
    SharedModule,
    SapSharedModule,
    QRCodeComponent,
    OrdemCarregamentoModule,
    PainelVendasModule,
    RelatorioFreteModule,
    NecessidadeProducaoModule,
    RelatorioModule,
    CobrancaModule,
    NotaFiscalLoteModule,
    ReactiveFormsModule,
    LoadingBarModule,
    LoadingBarRouterModule,
    LoadingBarHttpClientModule,
    AppRoutingModule,
    // ProfabricComponentsModule,
    StoreModule.forRoot({ui: uiReducer}),
    ServiceWorkerModule.register('ngsw-worker.js', {
      enabled: APP_CONFIG.production,
      registrationStrategy: 'registerWhenStable:30000'
    }),
  ],
  providers: [
    {
      provide: APP_INITIALIZER,
      // As permissoes do menu so disparam a busca (nao seguram o boot); o roleGuard espera a resposta.
      useFactory: (offline: OfflineContextService, permissoes: PermissoesApiService) =>
        () => offline.initialize().then(() => permissoes.iniciar()),
      deps: [OfflineContextService, PermissoesApiService],
      multi: true
    },
    {
      provide: LOCALE_ID,
      useValue: "pt-BR"
    },
    {
      provide:  DEFAULT_CURRENCY_CODE,
      useValue: 'BRL'
    },
    RomaneioFazendaInsumoService,
    FormaPagamentoService,
    BusinessPlacesService,
    StateService,
    AlertService,
    FaturasService,
    CityService,
    OneTimePasswordService,
    DownPaymentService,
    BsModalService,
    ItemService,
    BranchService,
    QuotationService,
    CondicaoPagamentoService,
    CotacaoService,
    PedidosVendaService,
    CurrencyPipe,
    InvoiceGenerationService,
    FutureDeliverySalesService,
    { provide: HTTP_INTERCEPTORS, useClass: ErrorInterceptor, multi: true },
    { provide: HTTP_INTERCEPTORS, useClass: JwtInterceptor, multi: true },
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
