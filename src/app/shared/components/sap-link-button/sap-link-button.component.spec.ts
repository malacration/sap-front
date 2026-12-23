import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';
import { RotaAcessivelService } from '../../../core/rota-acessivel.service';
import { SapLinkButtonComponent } from './sap-link-button.component';

describe('SapLinkButtonComponent', () => {
  let fixture: ComponentFixture<SapLinkButtonComponent>;
  let podeAbrir: jasmine.Spy;
  let mudou: Subject<void>;

  beforeEach(() => {
    podeAbrir = jasmine.createSpy('podeAbrir').and.returnValue(true);
    mudou = new Subject<void>();
    TestBed.configureTestingModule({
      declarations: [SapLinkButtonComponent],
      providers: [
        { provide: Router, useValue: { createUrlTree: (c: any[]) => c.join('/'), serializeUrl: (u: string) => u } },
        { provide: RotaAcessivelService, useValue: { podeAbrir, mudou$: mudou } },
      ],
    });
    fixture = TestBed.createComponent(SapLinkButtonComponent);
    fixture.componentRef.setInput('label', 123);
    fixture.componentRef.setInput('sapRouterLink', '/financeiro/devolucoes');
    spyOn(window, 'open');
  });

  const tela = () => fixture.nativeElement as HTMLElement;

  it('com acesso abre o documento em nova aba', () => {
    fixture.detectChanges();
    tela().querySelector<HTMLButtonElement>('.sap-link-button').click();
    expect(window.open).toHaveBeenCalledOnceWith('/financeiro/devolucoes' as any, '_blank', 'noopener');
  });

  it('sem acesso ao destino mostra o número com a explicação e só o copiar', () => {
    podeAbrir.and.returnValue(false);
    fixture.detectChanges();
    expect(tela().querySelector('.sap-link-button')).toBeNull();
    const texto = tela().querySelector('.sap-link-button__texto');
    expect(texto.textContent.trim()).toBe('123');
    expect(texto.getAttribute('title')).toContain('Seu perfil não tem acesso');
    expect(tela().querySelector<HTMLButtonElement>('.sap-link-button-copy').disabled).toBeFalse();
    fixture.componentInstance.abrir();
    expect(window.open).not.toHaveBeenCalled();
  });

  it('nome longo quebra a linha dentro do espaço que tem, com e sem acesso ao destino', () => {
    fixture.componentRef.setInput('label', 'COOPERATIVA AGROPECUARIA DE EXEMPLO COM UM NOME MUITO LONGO LTDA');
    fixture.componentRef.setInput('quebrarTexto', true);
    tela().style.display = 'block';
    tela().style.width = '200px';
    for (const acesso of [true, false]) {
      podeAbrir.and.returnValue(acesso);
      mudou.next();
      fixture.detectChanges();
      expect(!!tela().querySelector('.sap-link-button__texto')).toBe(!acesso);
      expect(tela().scrollWidth).withContext(`acesso: ${acesso}`).toBeLessThanOrEqual(200);
    }
  });

  it('confere de novo só quando o destino ou as permissões mudam', () => {
    fixture.detectChanges();
    fixture.componentRef.setInput('queryParams', { id: 1 });
    fixture.detectChanges();
    expect(podeAbrir).toHaveBeenCalledTimes(1);
    fixture.componentRef.setInput('sapRouterLink', '/venda/cotacao');
    fixture.detectChanges();
    expect(podeAbrir.calls.allArgs()).toEqual([['/financeiro/devolucoes'], ['/venda/cotacao']]);
    podeAbrir.and.returnValue(false);
    mudou.next();
    fixture.detectChanges();
    expect(tela().querySelector('.sap-link-button')).toBeNull();
  });

  it('somenteCopiar não consulta o acesso nem mostra a explicação', () => {
    fixture.componentRef.setInput('somenteCopiar', true);
    fixture.detectChanges();
    expect(podeAbrir).not.toHaveBeenCalled();
    expect(tela().querySelector('.sap-link-button__texto').hasAttribute('title')).toBeFalse();
  });
});
