import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { of, throwError } from 'rxjs';
import { SCREEN_SHOWS_ERRORS } from '../../../interceptors/error.interceptor';
import { MapaRelacoesService } from '../../../modulos/sap-shared/_services/mapa-relacoes.service';
import { AlertService } from '../../../shared/service/alert.service';
import { MapaRelacoesComponent } from './mapa-relacoes.component';

describe('MapaRelacoesComponent - erro', () => {
  it('o motivo do servidor fica no lugar do mapa, sem alerta por cima; 401 é do interceptor; nova busca limpa', () => {
    const get = jasmine.createSpy('get'); const alerta = jasmine.createSpyObj('AlertService', ['error', 'info']);
    TestBed.configureTestingModule({ declarations: [MapaRelacoesComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA], providers: [
      { provide: MapaRelacoesService, useValue: new MapaRelacoesService({ getHost: () => '' } as any, { get } as any) },
      { provide: AlertService, useValue: alerta }, { provide: ActivatedRoute, useValue: {} }] });
    const f = TestBed.createComponent(MapaRelacoesComponent); const c = f.componentInstance;
    c.mostrarFormulario = false; c.tipoInicial = 'contrato'; c.docEntryInicial = 987654;
    const erro = (resposta: any) => {
      get.and.returnValue(resposta); c.buscar(); f.changeDetectorRef.markForCheck(); f.detectChanges();
      expect(c.loading).toBeFalse(); return f.nativeElement.querySelector('.erro-mapa')?.textContent;
    };
    get.and.returnValue(throwError(() => ({ status: 403, error: { mensagem: 'Você não tem permissão para ver o mapa deste documento.' } })));
    f.detectChanges();
    expect(f.nativeElement.querySelector('.erro-mapa').textContent).toBe('Você não tem permissão para ver o mapa deste documento.');
    expect(erro(throwError(() => ({ status: 500, message: 'Http failure response for /x: 500', error: { message: 'java.lang.X' } })))).toBe('Não foi possível montar o mapa de relações.');
    expect(erro(throwError(() => ({ status: 401 })))).toBeUndefined();
    expect(erro(of({}))).toBeUndefined(); expect(f.nativeElement.querySelector('app-mapa-relacoes-grafo')).not.toBeNull();
    expect(get.calls.allArgs().every(a => a[1].context.get(SCREEN_SHOWS_ERRORS))).toBeTrue(); expect(alerta.error).not.toHaveBeenCalled();
  });
});
