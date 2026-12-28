import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { BusinessPartnerService } from '../../../modulos/sap-shared/_services/business-partners.service';
import { AlertService } from '../../../shared/service/alert.service';
import { ActivatedRoute, ParamMap } from '@angular/router';
import { Store } from '@ngrx/store';
import { AppState } from '../../../store/state';
import { ToggleHeaderMenu } from '../../../store/ui/actions';
import { concat, switchMap, toArray } from 'rxjs';
import { BPAddress, BusinessPartner, Person, Referencia } from '../../model/business-partner/business-partner';

@Component({
    selector: 'app-cadastro',
    templateUrl: './cadastro.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class CadastroComponent implements OnInit {

  loading: boolean = true;
  finalizado = false

  isPessoaFisica: boolean = true

  pn: BusinessPartner = new BusinessPartner()

  enderecoSelecionado: BPAddress

  hash: string

  files: Array<any> = [];

  getFiles(files) {
    this.files = files
  }
  
  isCasado(): boolean {
    let conjugue = this.pn.getConjugue()
    return (conjugue != undefined && conjugue != null)
  }

  changeEstadoCivil($event) {
    const element = $event.currentTarget as HTMLSelectElement
    const value = element.value

    if (value == 'solteiro') {
      this.pn.RemoveContacts.push(this.pn.getConjugue().InternalCode)
      this.pn.ContactEmployees = this.pn.ContactEmployees.filter(it => it.U_tipoPessoa != 'conjuge')
    }
    else if (value == 'casado' && !this.isCasado()) {
      let conjuge = new Person();
      conjuge.CardCode = this.pn.CardCode;
      conjuge.U_tipoPessoa = 'conjuge';
      this.pn.ContactEmployees.push(conjuge)
    }

  }

  nameNewsAddress: string
  
  novoEndereco() {
    if (this.nameNewsAddress && this.nameNewsAddress != '') {
      let address = new BPAddress(this.nameNewsAddress)
      address.BPCode = this.pn.CardCode;
      address.RowNum = this.pn.BPAddresses.reduce((a, b) => a.RowNum > b.RowNum ? a : b).RowNum + 1
      this.pn.BPAddresses.push(address)
      this.nameNewsAddress = null
      this.enderecoSelecionado = this.pn.BPAddresses.slice(-1)[0]
    }
  }

  onSubmit() {
    this.loading = true
    //a chave do link vale para um save so: todos os anexos sobem antes, um por vez, e o cadastro e salvo uma vez no fim.
    //toArray espera o ultimo e emite tambem sem anexo nenhum; se um anexo falha, nada e salvo e a chave continua valendo
    concat(...this.files.map(file => this.pnService.attachment(this.hash, file))).pipe(
      toArray(),
      switchMap(() => this.pnService.save(this.hash, this.pn)),
    ).subscribe(() => {
      this.alert.info('Cadastro atualizdo com sucesso').then(() => {
        this.finalizado = true
        window.close()
      })
    })
  }

  selecionaEndereco($event) {
    this.enderecoSelecionado = this.pn.getAddressesByAddressName($event)
  }

  referenciaSelecionada: Referencia

  selecionaReferencia($event) {
    this.referenciaSelecionada = this.pn.Referencias.REFERENCIACollection.find(it => it.LineId == $event)
  }

  novaReferencia() {
    let lineNum = this.pn.Referencias.REFERENCIACollection.length + 1
    this.pn.Referencias.REFERENCIACollection.push(new Referencia(this.pn.CardCode, lineNum))
    this.referenciaSelecionada = this.pn.Referencias.REFERENCIACollection.slice(-1)[0]
  }

  constructor(private pnService: BusinessPartnerService,
    private alert: AlertService,
    private store: Store<AppState>,
    private route: ActivatedRoute) {
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe((params: ParamMap) => {
      this.hash = params.get('id')
      this.pnService.getByUpdate(this.hash).subscribe(pn => {
        this.pn = pn
        this.loading = false;
      })
    })
    this.loading = true;
  }

}
