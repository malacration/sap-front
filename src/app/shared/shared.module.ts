import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { TranslatePipe, TranslateDirective } from '@ngx-translate/core';

import { PageNotFoundComponent } from './components/';
import { WebviewDirective } from './directives/';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { BrowserModule } from '@angular/platform-browser';
import { TableComponent } from './components/table/table.component';
import { ActionComponent } from './components/action/action.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule } from '@angular/router';
import { SafeHtmlDirective } from './directives/safe-html/safe-html.directive';
import { ParameterService } from './service/parameter.service';
import { AuthService } from './service/auth.service';
import { PercentageDirective } from './directives/percentage.directive';
import { CurrencyDirective } from './directives/curency.directive';
import { PaginacaoComponent } from './components/paginacao/paginacao.component';
import { ModalComponent } from './components/modal/modal.component';
import { ChangePassowrd } from './components/change-password/change-password.component';
import { ProgressBarComponent } from './components/progress-bar/progress-bar.component';
import { NormalTextDirective } from './directives/normalText.directive';
import { TabsComponent } from './components/tabs/tabs.component';
import { TabComponent } from './components/tabs/tab/tab.component';
import { ModalSelectComponent } from './components/modal/select/modal.select.component';
import { AlertService } from './service/alert.service';
import { SelectComponent } from './components/select/select.component';
import { SearchComponent } from './components/search/search.component';
import { CardComponent } from './components/card/card.component';
import { WsService } from './WsService';
import { QRCodeComponent } from 'angularx-qrcode';
import { QrcodeComponent } from './components/qrcode/qrcode.component';
import { SapLinkButtonComponent } from './components/sap-link-button/sap-link-button.component';
import { SapLinkButtonDemoComponent } from './components/sap-link-button/sap-link-button-demo.component';
import { BsDatepickerModule } from 'ngx-bootstrap/datepicker';
import { CampoDataComponent } from './components/campo-data/campo-data.component';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { RelatorioColunasConfigComponent } from './components/relatorio-colunas/relatorio-colunas-config.component';
import { RelatorioVisoesListaComponent } from './components/relatorio-colunas/relatorio-visoes-lista.component';

@NgModule({
  providers: [
    ParameterService,
    AuthService,
    AlertService,
    WsService
  ],
  declarations: [
    PageNotFoundComponent,
    ModalSelectComponent,
    ProgressBarComponent,
    WebviewDirective,
    TableComponent,
    ActionComponent,
    SafeHtmlDirective,
    SelectComponent,
    PercentageDirective,
    CurrencyDirective,
    NormalTextDirective,
    PaginacaoComponent,
    TabsComponent,
    TabComponent,
    ModalComponent,
    SearchComponent,
    CardComponent,
    ChangePassowrd,
    QrcodeComponent,
    SapLinkButtonComponent,
    SapLinkButtonDemoComponent,
    CampoDataComponent,
    RelatorioColunasConfigComponent,
    RelatorioVisoesListaComponent
  ],
  imports: [
    CommonModule,
    BrowserModule,
    RouterModule,
    BrowserAnimationsModule,
    TranslatePipe, TranslateDirective,
    FormsModule,
    BrowserModule,
    ReactiveFormsModule,
    QRCodeComponent,
    BsDatepickerModule,
    DragDropModule
  ],
  exports: [
    TranslatePipe, TranslateDirective,
    ModalSelectComponent,
    WebviewDirective,
    FormsModule,
    TableComponent,
    CommonModule,
    SelectComponent,
    PercentageDirective,
    CurrencyDirective,
    NormalTextDirective,
    PaginacaoComponent,
    ModalComponent,
    ReactiveFormsModule,
    ProgressBarComponent,
    TabsComponent,
    TabComponent,
    ChangePassowrd,
    SearchComponent,
    CardComponent,
    QrcodeComponent,
    SapLinkButtonComponent,
    SapLinkButtonDemoComponent,
    CampoDataComponent,
    RelatorioColunasConfigComponent,
    RelatorioVisoesListaComponent,
  ]
})
export class SharedModule {}
