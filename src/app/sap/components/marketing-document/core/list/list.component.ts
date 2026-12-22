import { Component, Input, OnChanges, OnDestroy, OnInit, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { DocumentList } from '../../../../model/markting/document-list';
import { ActionReturn } from '../../../../../shared/components/action/action.model';
import { Page } from '../../../../model/page.model';
import { DocumentService } from '../documento.service';
import { AuthService } from '../../../../../shared/service/auth.service';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';

@Component({
    selector: 'app-marketing-document-list',
    templateUrl: './list.component.html',
    styleUrls: ['./list.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
}) export class ListComponent implements OnInit, OnChanges, OnDestroy{

  loading : boolean = false
  pageContent : Page<DocumentList>
  nomeUsuario : string
  selectedDocumentList: DocumentList = null;
  private routeSubscription: Subscription;
  private routeDocEntry: number = null;
  private docEntryEmCarga: number = null;
  
  @Input()
  title = ''

  @Input()
  showCard = true

  @Input()
  mapaRelacoesTipo : string = null

  constructor(private auth : AuthService, private route: ActivatedRoute){
    this.nomeUsuario = auth.getUser()
  }

  definition = [
  ]

  @Input()
  service :  DocumentService

  
  ngOnInit(): void {
    this.routeSubscription = this.route.queryParams.subscribe((params) => {
      this.routeDocEntry = params['id'] ? Number(params['id']) : null;
      this.selecionaDocumentoDaRota();
    });
  }

  action(event: ActionReturn) {
    if(event.type == "selectedDocumentList"){
      this.selectedDocumentList = event.data;
    }
  }
  
  close() {
    this.selectedDocumentList = null;
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['service']) {
      this.loading = true;
      this.service.get(0).subscribe({
        next : (it: Page<DocumentList>) => {
          this.pageContent = it
          this.selecionaDocumentoDaRota()
        },
        complete : () => {this.loading = false}
      })
      this.definition = this.service.getDefinition()
    }
  }

  pageChange($event){
    this.loading = true
    this.service.get($event).subscribe({
      next : (it: Page<DocumentList>) => {
        this.pageContent = it
        this.selecionaDocumentoDaRota()
      },
      complete : () => {this.loading = false}
    })
  }

  carregarMais() {
    if (!this.pageContent?.nextLink || !this.service.getNextLink) return;
    this.loading = true;
    this.service.getNextLink(this.pageContent.nextLink).subscribe({
      next: (it: Page<DocumentList>) => {
        it.content = [...this.pageContent.content, ...it.content];
        this.pageContent = it;
      },
      complete: () => { this.loading = false; }
    });
  }

  reload() {
    this.loading = true;
    this.service.get(0).subscribe({
      next: (it: Page<DocumentList>) => { this.pageContent = it; },
      complete: () => { this.loading = false; }
    });
  }

  private selecionaDocumentoDaRota() {
    if (!this.routeDocEntry || !this.service) return;

    // Sempre via getById (que resolve a Filial/BPLName). Usar o doc da lista aqui fazia a
    // filial "piscar" e sumir: selecionaDocumentoDaRota roda mais de uma vez e a listagem
    // nem sempre traz o nome da filial, sobrescrevendo o doc enriquecido.
    if (this.service.getById) {
      // Uma resposta posterior trocaria o documento por um novo, com linhas cruas, e o filho
      // (que só normaliza no ngOnInit) perderia quantidade/preço/total e o vendedor.
      const docEntry = this.routeDocEntry;
      if (this.docEntryEmCarga === docEntry || Number(this.selectedDocumentList?.DocEntry) === docEntry) return;
      this.docEntryEmCarga = docEntry;
      this.loading = true;
      this.service.getById(docEntry).subscribe({
        next: (item) => { this.selectedDocumentList = item; },
        complete: () => { this.loading = false; this.docEntryEmCarga = null; },
        error: () => { this.loading = false; this.docEntryEmCarga = null; }
      });
      return;
    }

    const documento = this.pageContent?.content?.find((item) => Number(item.DocEntry) === this.routeDocEntry);
    if (documento) {
      this.selectedDocumentList = documento;
    }
  }

  ngOnDestroy(): void {
    this.routeSubscription?.unsubscribe();
  }

}
