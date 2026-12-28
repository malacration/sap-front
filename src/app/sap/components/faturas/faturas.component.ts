import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Subscription } from 'rxjs';
import { FaturasService } from '../../service/fatura/faturas.service';
import { ActionReturn } from '../../../shared/components/action/action.model';
import { Fatura, FaturaDefinition } from '../../model/fatura/fatura.model';
import { BusinessPartnerService } from '../../../modulos/sap-shared/_services/business-partners.service';
import { Page } from '../../model/page.model';
import { AlertService } from '../../../shared/service/alert.service';
import { RadioItem } from '../form/radio/radio.model';
import { OneTimePasswordService } from '../../service/one-time-password.service';
import { ConfigService } from '../../../core/services/config.service';
import { BusinessPartner } from '../../model/business-partner/business-partner';
import { AuthService } from '../../../shared/service/auth.service';



@Component({
    selector: 'app-faturas',
    templateUrl: './faturas.component.html',
    styleUrls: ['./faturas.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class FaturasComponent implements OnInit, OnDestroy {
  
  finalizado = false;
  faturas : Page<Fatura> = new Page();
  faturaSelecionada : any;
  clienteSelecionado : BusinessPartner;
  cpfCnpjInput : any;
  loading = false;
  definition = new FaturaDefinition().getFaturaDefinition();
  disableAvancar : boolean = false
  contatosOpcoes : Array<RadioItem>
  private sessao : Subscription

  phoneNumber = this.configService.commercial_phone

  constructor(private faturaService : FaturasService,
    private otpService : OneTimePasswordService,
    private configService :  ConfigService,
    private alertService : AlertService,
    private authService : AuthService,
    private bpService : BusinessPartnerService){
      
  }

  ngOnInit(){
    // so o cliente que entrou por codigo tem CPF/CNPJ no token: com o de um funcionario a busca pelo cliente dava erro
    if(this.authService.isCliente()){
      this.getCurrentBp()
    }
    this.sessao = this.authService.loginChange$.subscribe(() => {
      if(!this.authService.isCliente()){
        this.loading = false
        this.close()
      }
    })
  }

  ngOnDestroy(){
    this.sessao?.unsubscribe()
  }

  buscarContatos(){
    this.disableAvancar=true
    this.bpService.getContactsOpaco(this.cpfCnpjInput)
    .subscribe({
      next: (it) => {
        this.disableAvancar=false
        let i = -1
        this.contatosOpcoes = it.map( c => new RadioItem(c.contato,i++))
      }, error: (err) => {
        this.disableAvancar=false
      }
    });
  }

  loadFaturas(page = 0){
    this.loading = true;
    this.faturaService.getFaturas(this.clienteSelecionado.CardCode,page).subscribe((faturas) => {
      this.faturas = faturas;
      this.loading = false;
    })
  }

  selecionaFatura($event){
    this.faturaSelecionada = $event;
  }

  descelecionarFatura($event){
    this.faturaSelecionada = undefined;
  }

  recebeCodigo(codigo){
    this.otpService.loginOtp(this.cpfCnpjInput,codigo).subscribe({next: (it) => {
        localStorage.setItem("token", JSON.parse(it).token)
        this.getCurrentBp()
      },
      error : (err) => {
        this.alertService.error("Codigo invalido")
      }
    })
  }

  getCurrentBp(){
    this.loading = true
    this.bpService.getByCurrentUser().subscribe((cliente) => {
      this.clienteSelecionado = cliente;
      this.loading = false
      this.loadFaturas();
    })
  }

  close(){
    this.contatosOpcoes = undefined
    this.faturaSelecionada = undefined;
    this.clienteSelecionado = undefined;
  }


}
