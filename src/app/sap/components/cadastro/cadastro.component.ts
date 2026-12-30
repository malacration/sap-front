import { Component, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { BusinessPartnerService } from '../../../modulos/sap-shared/_services/business-partners.service';
import { AlertService } from '../../../shared/service/alert.service';
import { FileUploadComponent } from '../../../shared/components/file-upload/file-upload.component';
import { ActivatedRoute, ParamMap } from '@angular/router';
import { Store } from '@ngrx/store';
import { AppState } from '../../../store/state';
import { ToggleHeaderMenu } from '../../../store/ui/actions';
import { concat, defer, finalize, switchMap, tap, toArray } from 'rxjs';
import { BPAddress, BusinessPartner, Person, Referencia } from '../../model/business-partner/business-partner';
import { envioIncerto, mensagemErroVendaFutura } from '../venda-futura/mensagem-erro';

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

  @ViewChild(FileUploadComponent) anexos: FileUploadComponent

  /** Anexos que o servidor ja recebeu: tentar de novo nao os envia outra vez. */
  private enviados = new Set<any>()
  /** Um save anterior ficou sem resposta: ele pode ter gravado e gasto a chave. */
  private saveSemResposta = false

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
    this.anexos?.incluirEscolhido()
    this.loading = true
    let salvando = false
    //a chave do link vale para um save so: todos os anexos sobem antes, um por vez, e o cadastro e salvo uma vez no fim.
    //toArray espera o ultimo e emite tambem sem anexo nenhum; se um anexo falha, nada e salvo e a chave continua valendo
    const pendentes = this.files.filter(file => !this.enviados.has(file))
    concat(...pendentes.map(file => this.pnService.attachment(this.hash, file).pipe(tap({ complete: () => this.enviados.add(file) })))).pipe(
      toArray(),
      switchMap(() => defer(() => { salvando = true; return this.pnService.save(this.hash, this.pn) })),
      finalize(() => this.loading = false),
    ).subscribe({
      next: () => {
        this.finalizado = true
        this.alert.info('Cadastro atualizado. Este link não vale mais.').then(() => window.close())
      },
      error: err => this.avisarFalha(err, salvando),
    })
  }

  private avisarFalha(err: any, salvando: boolean) {
    if (err?.status === 404) {
      this.alert.atencao(this.saveSemResposta
        ? 'Este link não vale mais: o cadastro provavelmente foi atualizado na tentativa anterior. Confirme com o seu vendedor.'
        : 'Este link não vale mais, e o cadastro não foi salvo. Peça um novo link ao seu vendedor.')
      return
    }
    if (salvando && envioIncerto(err)) {
      this.saveSemResposta = true
      this.alert.atencao('Não foi possível confirmar se o cadastro foi salvo. Seus dados continuam na tela: clique em Salvar para tentar de novo.', 'Resultado não confirmado')
      return
    }
    const oQueFalhou = salvando ? 'Não foi possível salvar o cadastro.' : 'Não foi possível enviar um dos anexos, e o cadastro ainda não foi salvo.'
    const motivo = mensagemErroVendaFutura(err, '')
    this.alert.error(`${oQueFalhou}${motivo ? `\n${motivo}` : ''}\nSeus dados continuam na tela: clique em Salvar para tentar de novo.`)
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
