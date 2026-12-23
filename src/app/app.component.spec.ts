import { TestBed, waitForAsync } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { AppComponent } from './app.component';
import { BrowserDynamicTestingModule } from '@angular/platform-browser-dynamic/testing';
import { CoreModule } from './core/core.module';
import { StoreModule } from '@ngrx/store';
import { AppModule } from './app.module';
import { OfflineContextService } from './core/offline/offline-context.service';
import { PermissoesApiService } from './core/permissoes-api.service';
import { of } from 'rxjs';
import { AuthService } from './shared/service/auth.service';
import { chaveGuardada } from './core/guardados-por-usuario';

describe('AppComponent', () => {
  beforeEach(waitForAsync(() => {
    TestBed.configureTestingModule({
      declarations: [AppComponent],
      imports: [AppModule]
    })
      .overrideProvider(OfflineContextService, { useValue: {
        initialize: () => Promise.resolve(), backendOnline: false, state$: of({ backendOnline: false })
      } })
      .overrideProvider(PermissoesApiService, { useValue: { iniciar: () => {} } })
      .compileComponents();
  }));

  it('should create the app', waitForAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.debugElement.componentInstance;
    expect(app).toBeTruthy();
  }));

  it('ao abrir apaga os pedidos guardados que venceram; outro login nao apaga os que valem', () => {
    const [vencido, valido] = ['1', '2'].map(it => chaveGuardada(it, 'retirada:5'));
    // a abertura para aqui: a limpeza nao espera o resto
    spyOn(TestBed.inject(OfflineContextService), 'initialize').and.returnValue(new Promise(() => undefined));
    try {
      localStorage.setItem(vencido, JSON.stringify({ em: 1 })); localStorage.setItem(valido, JSON.stringify({ em: Date.now() }));
      localStorage.setItem('token', `x.${btoa(JSON.stringify({ jti: '1' }))}.y`);
      TestBed.createComponent(AppComponent).componentInstance.ngOnInit(); (TestBed.inject(AuthService) as any).loginChange.next();
      expect(localStorage.getItem(vencido)).toBeNull(); expect(localStorage.getItem(valido)).not.toBeNull();
    } finally { ['token', vencido, valido].forEach(it => localStorage.removeItem(it)); }
  });
});
