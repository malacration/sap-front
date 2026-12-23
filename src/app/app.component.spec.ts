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

  it('apaga o que outro usuario guardou, ao abrir e a cada login', () => {
    const entrar = (jti: string) => localStorage.setItem('token', `x.${btoa(JSON.stringify({ jti }))}.y`);
    const [de1, de2] = ['1', '2'].map(it => chaveGuardada(it, 'retirada:5'));
    // a abertura para aqui: a limpeza nao espera o resto
    spyOn(TestBed.inject(OfflineContextService), 'initialize').and.returnValue(new Promise(() => undefined));
    try {
      localStorage.setItem(de1, 'v'); localStorage.setItem(de2, 'v'); entrar('1');
      const app = TestBed.createComponent(AppComponent).componentInstance; app.ngOnInit();
      expect(localStorage.getItem(de2)).toBeNull(); expect(localStorage.getItem(de1)).toBe('v');
      entrar('2'); (TestBed.inject(AuthService) as any).loginChange.next(); expect(localStorage.getItem(de1)).toBeNull();
    } finally { ['token', de1, de2].forEach(it => localStorage.removeItem(it)); }
  });
});
