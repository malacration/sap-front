import { Component, EventEmitter, Input, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { SearchComponent } from '../../../../shared/components/search/search.component';
import { BusinessPartnerDefinition } from '../../../../sap/model/business-partner/business-partner-definition';
import { BusinessPartnerService } from '../../_services/business-partners.service';
import { SearchService } from '../../../../sap/service/search.service';
import { BusinessPartner } from '../../../../sap/model/business-partner/business-partner';




@Component({
    selector: 'app-busines-partner-search',
    templateUrl: './busines-partner-search.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class BusinesPartnerSearchComponent {

  @ViewChild(SearchComponent) private searchComponent: SearchComponent<BusinessPartner>;
  limpar(): void { this.searchComponent?.clear(); }

  businessPartnerDefinition = new BusinessPartnerDefinition().getDefinition()

  @Input()
  initial : any

  // Opcional: outra busca no lugar do /business-partners/search (que recorta pela carteira do
  // vendedor). Sem ela, o comportamento e o de sempre.
  @Input()
  service : SearchService<BusinessPartner>

  @Output()
  selected = new EventEmitter();

  constructor(public bpService : BusinessPartnerService){

  }

  selectedFun($event){
    this.selected.emit($event)
  }

}
