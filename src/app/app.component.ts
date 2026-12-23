import { Component, HostBinding, Renderer2, ChangeDetectionStrategy } from '@angular/core';
import { ToggleSidebarMenu } from './store/ui/actions';
import { Store } from '@ngrx/store';
import { AppState } from './store/state';
import { UiState } from './store/ui/state';
import { Observable, Subscribable, Subscription, delay, of } from 'rxjs';
import { Title } from '@angular/platform-browser';
import { ConfigService } from './core/services/config.service';
import { WsService } from './shared/WsService';
import { NavigationEnd, Router } from '@angular/router';
import { OfflineContextService } from './core/offline/offline-context.service';
import { OfflineCatalogService } from './core/offline/offline-catalog.service';
import { OfflineQueueService } from './core/offline/offline-queue.service';
import { AuthService } from './shared/service/auth.service';
import { apagarGuardadosDeOutros } from './core/guardados-por-usuario';

@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AppComponent {

  @HostBinding('class') class = 'wrapper';
  public ui: Observable<UiState>;

  public itens : Array<string> = ["item1","item2"]
  homologacao : boolean = false
  isPublicRoute = false;

  constructor(private renderer: Renderer2,
    private titleService : Title,
    private config : ConfigService,
    private wsService: WsService,
    private router: Router,
    public offlineContext: OfflineContextService,
    private offlineCatalog: OfflineCatalogService,
    private offlineQueue: OfflineQueueService,
    private authService: AuthService,
    private store: Store<AppState>) {}

  async ngOnInit() {
    // no Keycloak o login recarrega a pagina; no login interno so ha o loginChange
    apagarGuardadosDeOutros()
    this.authService.loginChange$.subscribe(() => apagarGuardadosDeOutros())

    this.changeColors()

    this.titleService.setTitle(this.config.title)

    this.checkPublicRoute();
    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.checkPublicRoute();
      }
    });

    await this.offlineContext.initialize();
    await this.offlineQueue.initialize();
    if (this.offlineContext.backendOnline && this.authService.isLoggedIn()) {
      await this.offlineContext.restoreOnlineSession();
      this.offlineCatalog.ensureCatalog();
    }
    this.authService.loginChange$.subscribe(async () => {
      if(this.authService.isLoggedIn() && this.offlineContext.backendOnline){
        await this.offlineContext.restoreOnlineSession()
        this.offlineCatalog.ensureCatalog()
        this.offlineQueue.synchronize()
      }
    })
    let backendWasOnline = this.offlineContext.backendOnline
    this.offlineContext.state$.subscribe(state => {
      if(state.backendOnline && !backendWasOnline){
        //Conectar aqui tambem, e nao so no boot: subindo com o backend fora do ar, o socket
        //nunca era conectado. Este era o unico ponto do projeto que chamava connect(), entao as
        //telas que dependem dele (calculadora de preco, home) ficavam esperando para sempre -
        //o subscribe do WsService fica em polling de 50ms aguardando a conexao - e so um reload
        //da aplicacao inteira resolvia. connect() e idempotente, entao chamar de novo nao cria
        //uma segunda conexao.
        this.wsService.connect(this.config.getWebSocket())
        if(this.authService.isLoggedIn()){
          this.offlineCatalog.ensureCatalog()
          this.offlineQueue.synchronize()
        }
      }
      backendWasOnline = state.backendOnline
    })

    if (this.offlineContext.backendOnline)
      this.wsService.connect(this.config.getWebSocket());
    // login, logout e troca de usuario: a sessao do websocket e autenticada no CONNECT
    this.authService.loginChange$.subscribe(() => {
      if (this.offlineContext.backendOnline)
        this.wsService.reconnect(this.config.getWebSocket())
      else
        this.wsService.disconnect()
    })
    
    this.ui = this.store.select('ui');
    this.renderer.removeClass(
        document.querySelector('body'),
        'login-page'
    );
    this.renderer.removeClass(
        document.querySelector('body'),
        'register-page'
    );
    this.renderer.addClass(
        document.querySelector('body'),
        'layout-fixed'
    );
    if(this.config.hmg)
        this.homologacao = this.config.hmg

    this.ui.subscribe(
        ({menuSidebarCollapsed, controlSidebarCollapsed, darkMode}) => {
            if (menuSidebarCollapsed) {
                this.renderer.removeClass(
                    document.querySelector('body'),
                    'sidebar-open'
                );
                this.renderer.addClass(
                    document.querySelector('body'),
                    'sidebar-collapse'
                );
            } else {
                this.renderer.removeClass(
                    document.querySelector('body'),
                    'sidebar-collapse'
                );
                this.renderer.addClass(
                    document.querySelector('body'),
                    'sidebar-open'
                );
            }

            if (controlSidebarCollapsed) {
                this.renderer.removeClass(
                    document.querySelector('body'),
                    'control-sidebar-slide-open'
                );
            } else {
                this.renderer.addClass(
                    document.querySelector('body'),
                    'control-sidebar-slide-open'
                );
            }

            if (darkMode) {
                this.renderer.addClass(
                    document.querySelector('body'),
                    'dark-mode'
                );
            } else {
                this.renderer.removeClass(
                    document.querySelector('body'),
                    'dark-mode'
                );
            }
        }
    );
  }

    changeColors() {
        const primary = this.config.primaryColor;
        const darkerPrimary = this.adjustColor(primary, -10);
        const textColorPrimary = this.colorContrast(primary);
        const textColorPrimaryDark = this.colorContrast(darkerPrimary);
        document.documentElement.style.setProperty('--bs-primary', primary);
        document.documentElement.style.setProperty('--bs-primary-dark', darkerPrimary);
        document.documentElement.style.setProperty('--bs-primary-text', textColorPrimary);
        document.documentElement.style.setProperty('--bs-primary-dark-text', textColorPrimaryDark);
        

        const success =  this.config.successColor;
        const darkerSuccess = this.adjustColor(success, -10);
        const textColorSuccess = this.colorContrast(success);
        document.documentElement.style.setProperty('--bs-success', success);
        document.documentElement.style.setProperty('--bs-success-dark', darkerSuccess);
        document.documentElement.style.setProperty('--bs-success-text', textColorSuccess);
    }


  adjustColor(color: string, amount: number): string {
    return '#' + color.replace(/^#/, '').replace(/../g, (color) =>
      ('0' + Math.min(255, Math.max(0, parseInt(color, 16) + amount)).toString(16)).substr(-2)
    );
  }


    luminance(r: number, g: number, b: number): number {
        const a = [r, g, b].map(v => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722;
    }
  
    contrast(l1: number, l2: number): number {
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
  
  colorContrast(hexcolor: string): string {
    if (hexcolor.startsWith('#')) {
      hexcolor = hexcolor.slice(1);
    }  
  
    const r = parseInt(hexcolor.substr(0, 2), 16);
    const g = parseInt(hexcolor.substr(2, 2), 16);
    const b = parseInt(hexcolor.substr(4, 2), 16);
  
    const bgLuminance = this.luminance(r, g, b);
  
    const whiteLuminance = this.luminance(255, 255, 255);
    const blackLuminance = this.luminance(0, 0, 0);
  
    let blackPenality = 3.5
    const contrastWithWhite = this.contrast(bgLuminance, whiteLuminance);
    const contrastWithBlack = this.contrast(bgLuminance, blackLuminance)- blackPenality;

    return contrastWithWhite > contrastWithBlack ? '#ffffff' : '#000000';
  }  

  onToggleMenuSidebar() {
      this.store.dispatch(new ToggleSidebarMenu());
  }

  private checkPublicRoute(): void {
    this.isPublicRoute = this.router.url.startsWith('/pix-link');
  }
}
