import { VendaFuturaStatementComponent } from './venda-futura-statement.component';
import { defer, Observable, of, Subject, throwError } from 'rxjs';
import { aguardarPrevia } from '../../service/aguardar-operacao';
import { VendaFutura } from '../../model/venda/venda-futura';
import { Page } from '../../model/page.model';
import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { VendaFuturaSingleComponent } from './single/single.component';
import { ActionComponent } from '../../../shared/components/action/action.component';
import { TableComponent } from '../../../shared/components/table/table.component';
import { SafeHtmlDirective } from '../../../shared/directives/safe-html/safe-html.directive';
import { Branch } from '../../model/branch';
import { BranchService } from '../../service/branch.service';
import { FutureDeliverySalesService } from '../../service/FutureDeliverySales.service';
import { VendaFuturaService } from '../../service/venda-futura.service';
import { AlertService } from '../../../shared/service/alert.service';
import { AuthService } from '../../../shared/service/auth.service';
import { ParameterService } from '../../../shared/service/parameter.service';
import { BranchSelectComponent } from '../../../modulos/sap-shared/componentes/branch/branch-select.component';
import { podeSairGuard } from '../../../shared/components/relatorio-colunas/pode-sair.guard';
import { UsuarioAtualService } from '../../../modulos/sap-shared/_services/usuario-atual.service';

describe('VendaFuturaStatementComponent - estados da listagem', () => {
  const novo = () => {
    const c = Object.create(VendaFuturaStatementComponent.prototype) as VendaFuturaStatementComponent;
    c.pageContent = new Page();
    c.loading = false;
    c.carregado = false;
    c.idContrato = '';
    return c;
  };

  it('nao mostra "nenhum contrato" antes da primeira busca nem durante o carregamento', () => {
    const c = novo();
    expect(c.semResultado).toBe(false);
    c.carregado = true;
    c.loading = true;
    expect(c.semResultado).toBe(false);
  });

  it('mostra "nenhum contrato" quando a busca terminou vazia', () => {
    const c = novo();
    c.carregado = true;
    c.pageContent.content = [];
    expect(c.semResultado).toBe(true);
    c.pageContent.content = [{} as any];
    expect(c.semResultado).toBe(false);
  });

  it('busca por ID ignora o status', () => {
    const c = novo();
    expect(c.buscaPorId).toBe(false);
    c.idContrato = '627';
    expect(c.buscaPorId).toBe(true);
    (c as any).idContrato = 627;
    expect(c.buscaPorId).toBe(true);
    (c as any).idContrato = null;
    expect(c.buscaPorId).toBe(false);
  });

  it('ID apagado busca todos: o campo numérico vazio vale null, e não texto vazio', () => {
    const c = novo(); const getAll = jasmine.createSpy('getAll').and.returnValue(of(new Page()));
    (c as any).service = { getAll };
    for (const [digitado, enviado] of [[null, '-1'], ['', '-1'], [627, '627'], ['627', '627']]) {
      (c as any).idContrato = digitado; c.loadInicial();
      expect(getAll.calls.mostRecent().args[1]).withContext(String(digitado)).toBe(enviado);
    }
  });

  it('identifica a coluna financeira como valor do contrato', () => {
    const c = new VendaFuturaStatementComponent(null as any, { getUser: () => '' } as any,
      null as any, null as any, null as any, null as any, null as any);
    expect(c.definition.some(col => col.label === 'Valor do contrato')).toBe(true);
    expect(c.definition.some(col => col.label === 'Valor dos produtos')).toBe(false);
  });

  it('limpa os componentes visuais e recarrega sem recriar inscrição de rota', () => {
    const c: any = novo();
    c.filialSelect = { limpar: jasmine.createSpy('filial') }; c.parceiroSearch = { limpar: jasmine.createSpy('cliente') };
    c.loadInicial = jasmine.createSpy('carregar'); c.ngOnInit = jasmine.createSpy('inicializar');
    c.limpar();
    expect(c.filialSelect.limpar).toHaveBeenCalled(); expect(c.parceiroSearch.limpar).toHaveBeenCalled();
    expect(c.loadInicial).toHaveBeenCalled(); expect(c.ngOnInit).not.toHaveBeenCalled();
  });

  it('busca que falhou nao vira "nenhum contrato"', () => {
    const c = novo();
    c.carregado = true;
    c.pageContent.content = [];
    c.erroBusca = true;
    expect(c.semResultado).toBe(false);
  });

  describe('tela', () => {
    /** Tela real com o seletor real; o /branch devolve as filiais 1, 2 e 3. */
    const montar = (papeis: string[], me: any, tabela: any[] = []) => {
      const get = jasmine.createSpy('me').and.returnValue(me);
      TestBed.configureTestingModule({ declarations: [VendaFuturaStatementComponent, BranchSelectComponent, ...tabela], schemas: [NO_ERRORS_SCHEMA], providers: [
        { provide: AuthService, useValue: { getUser: () => '', hasRole: (p: string) => papeis.includes(p) } },
        { provide: UsuarioAtualService, useValue: { get } },
        { provide: BranchService, useValue: { get: () => of([1, 2, 3].map(id => Object.assign(new Branch(), { Bplid: String(id), Bplname: `Filial ${id}` }))) } },
        { provide: VendaFuturaService, useValue: { getAll: () => of(new Page()) } },
        { provide: ParameterService, useValue: { subscribeToParam: () => [] } },
        ...[FutureDeliverySalesService, ActivatedRoute, AlertService].map(provide => ({ provide, useValue: {} }))] });
      const f = TestBed.createComponent(VendaFuturaStatementComponent); f.detectChanges();
      return { f, get, filiais: () => { f.detectChanges(); return f.componentInstance.filialSelect.branches.map(it => it.Bplid); } };
    };
    const aviso = (f: any): string | null => f.nativeElement.querySelector('.sem-filiais')?.textContent.trim() ?? null;
    it('vendedor_admin vê só as próprias, e nenhuma enquanto o /me não responde', () => {
      const me = new Subject<any>(); const { f, filiais, get } = montar(['vendedor_admin', 'vendedor'], me);
      expect(get).toHaveBeenCalledOnceWith(true); expect(filiais()).toEqual([]); expect(aviso(f)).toBeNull();
      me.next({ bussinesPlace: [1, 3] }); expect(filiais()).toEqual(['1', '3']); expect(aviso(f)).toBeNull();
    });
    const semFiliais: [string, any][] = [['o /me falha', throwError(() => ({ status: 500 }))], ['a lista vem vazia', of({ bussinesPlace: [] })], ['a lista não vem', of({})]];
    semFiliais.forEach(([caso, me]) => it(`${caso}: avisa e oferece todas, o backend limita o resultado`, () => {
      const { f, filiais } = montar(['vendedor_admin'], me);
      expect(filiais()).toEqual(['1', '2', '3']); expect(aviso(f)).toBe('Não foi possível carregar suas filiais.');
    }));
    it('login sem filial no SAP: mostra o que falta, com o texto do backend', () => {
      const { f } = montar(['vendedor_admin'], of({ bussinesPlace: [], avisoFilial: 'Seu login está sem filial: falta a filial no seu cadastro de colaborador no SAP.' }));
      f.detectChanges(); expect(aviso(f)).toContain('cadastro de colaborador no SAP');
    });
    [['admin'], ['admin', 'vendedor_admin'], ['vendedor']].forEach(papeis => it(`${papeis.join(' + ')}: tudo o que o /branch devolve, sem consultar o /me`, () => {
      const { f, filiais, get } = montar(papeis, of({ bussinesPlace: [] }));
      expect(filiais()).toEqual(['1', '2', '3']); expect(aviso(f)).toBeNull(); expect(get).not.toHaveBeenCalled();
    }));
    it('trocar o id na URL recria a tela do contrato; recarregar o mesmo contrato não', () => {
      const { f } = montar(['admin'], of({})); const c = f.componentInstance;
      const abrir = (id: number) => { c.selected = Object.assign(new VendaFutura(), { DocEntry: id }); f.detectChanges(); return f.nativeElement.querySelectorAll('app-venda-futura-single'); };
      const [primeira] = abrir(1);
      expect(abrir(1)[0]).toBe(primeira);
      const depois = abrir(2); expect(depois.length).toBe(1); expect(depois[0]).not.toBe(primeira); expect(depois[0].selected.DocEntry).toBe(2);
      c.selected = null; f.detectChanges(); expect(f.nativeElement.querySelector('app-venda-futura-single')).toBeNull();
    });
    it('lista que não carrega: avisa na tela e tenta de novo', () => {
      const { f } = montar(['admin'], of({})); const tela: HTMLElement = f.nativeElement; const busca = TestBed.inject(VendaFuturaService);
      const getAll = spyOn(busca, 'getAll').and.returnValue(throwError(() => ({ status: 504, error: null })));
      f.componentInstance.loadInicial(); f.changeDetectorRef.markForCheck(); f.detectChanges();
      expect(tela.querySelector('.erro-busca').textContent).toContain('Não foi possível buscar contratos com estes filtros. Tente novamente.'); expect(tela.querySelector('.sem-resultado')).toBeNull();
      getAll.and.returnValue(of(new Page<any>()));
      tela.querySelector<HTMLButtonElement>('.erro-busca button').click(); f.changeDetectorRef.markForCheck(); f.detectChanges();
      expect(getAll).toHaveBeenCalledTimes(2); expect(tela.querySelector('.erro-busca')).toBeNull();
    });
    it('busca nova que falha: some com as linhas e com o "Carregar Mais" dos filtros anteriores, e o erro vem no lugar da tabela', () => {
      const { f } = montar(['admin'], of({})); const tela: HTMLElement = f.nativeElement; const c = f.componentInstance; const service: any = TestBed.inject(VendaFuturaService);
      const ver = () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); }; const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry });
      c.pageContent = Object.assign(new Page<any>(), { content: [contrato(1)], nextLink: 'n' }); ver();
      expect(tela.querySelector('app-table')).not.toBeNull(); expect(tela.querySelector('.card-footer button')).not.toBeNull();
      spyOn(service, 'getAll').and.returnValues(throwError(() => ({ status: 503, error: null })), of(Object.assign(new Page<any>(), { content: [contrato(2)] })));
      c.idContrato = '2'; c.loadInicial(); ver();
      expect(c.pageContent.content.length).toBe(0); expect(tela.querySelector('app-table')).toBeNull(); expect(tela.querySelector('.card-footer button')).toBeNull();
      const erro = tela.querySelector<HTMLElement>('.erro-busca'); expect(erro.getAttribute('role')).toBe('alert'); expect(erro.previousElementSibling.tagName).toBe('HR');
      erro.querySelector('button').click(); ver();
      expect(service.getAll.calls.mostRecent().args[1]).toBe('2'); expect(c.pageContent.content.map(it => it.DocEntry)).toEqual([2]);
      expect(tela.querySelector('.erro-busca')).toBeNull(); expect(tela.querySelector('app-table')).not.toBeNull();
    });
    it('próxima página e valor entregue que não carregam: avisam na tela, mantêm a lista e tentam de novo', () => {
      const { f } = montar(['admin'], of({})); const tela: HTMLElement = f.nativeElement; const c = f.componentInstance; const service: any = TestBed.inject(VendaFuturaService);
      const ver = () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); }; const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry });
      const falha = throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }));
      c.pageContent = Object.assign(new Page<any>(), { content: [contrato(1)], nextLink: 'n' });
      service.getNextLink = jasmine.createSpy().and.returnValues(falha, of(Object.assign(new Page<any>(), { content: [contrato(2)] })));
      c.changePageFunction('n'); ver(); expect(tela.querySelector('.erro-mais').textContent).toContain('mais contratos'); expect(c.pageContent.content.length).toBe(1);
      tela.querySelector<HTMLButtonElement>('.card-footer button').click(); ver(); expect(c.pageContent.content.length).toBe(2); expect(tela.querySelector('.erro-mais')).toBeNull();
      service.getEntregas = jasmine.createSpy().and.returnValues(falha, of([]));
      c.carregaEntregas(c.pageContent.content[1]); ver(); expect(tela.querySelector('.erro-entregas').textContent).toContain('contrato 2'); expect(c.pageContent.content[1].entregaLoading).toBeFalse();
      tela.querySelector<HTMLButtonElement>('.erro-entregas button').click(); ver(); expect(tela.querySelector('.erro-entregas')).toBeNull(); expect(c.pageContent.content[1].entregas).toEqual([]);
    });
    it('mantém os indicadores da lista e da linha enquanto as consultas repetem em silêncio', fakeAsync(() => {
      const { f } = montar(['admin'], of({}), [TableComponent, SafeHtmlDirective, ActionComponent]);
      const c = f.componentInstance;
      const tela: HTMLElement = f.nativeElement;
      const service = TestBed.inject(VendaFuturaService);
      const ver = () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); };
      const leitura = <T>(fim: T) => {
        const primeira = new Subject<T>();
        const consulta = jasmine.createSpy<() => Observable<T>>('consulta').and.returnValues(primeira, of(fim));
        return {
          resposta: aguardarPrevia(defer(consulta)),
          consulta,
          emAndamento: () => primeira.error({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }),
        };
      };
      const contrato = Object.assign(new VendaFutura(), { DocEntry: 1 });
      const lista = leitura(Object.assign(new Page<VendaFutura>(), { content: [contrato] }));
      service.getAll = () => lista.resposta;
      c.loadInicial(); ver();
      expect(tela.querySelector('.overlay .fa-spin')).not.toBeNull();
      lista.emAndamento(); ver();
      expect(tela.querySelector('.overlay .fa-spin')).not.toBeNull();
      expect(tela.querySelector('.erro-busca')).toBeNull();
      tick(500); ver();
      expect(lista.consulta).toHaveBeenCalledTimes(2);
      expect(tela.querySelector('.overlay')).toBeNull();

      const entregas = leitura([]);
      service.getEntregas = () => entregas.resposta;
      c.carregaEntregas(contrato); ver();
      expect(tela.querySelector('tbody app-action .fa-spin')?.parentElement?.textContent).toContain('Carregando...');
      entregas.emAndamento(); ver();
      expect(tela.querySelector('tbody app-action .fa-spin')?.parentElement?.textContent).toContain('Carregando...');
      expect(tela.querySelector('.erro-entregas')).toBeNull();
      tick(500); ver();
      expect(entregas.consulta).toHaveBeenCalledTimes(2);
      expect(tela.querySelector('tbody app-action .fa-spin')).toBeNull();
    }));
    it('o carregamento cobre o cabeçalho fixo da tabela, sem passar por cima do menu', () => {
      const { f } = montar(['admin'], of({}), [TableComponent, SafeHtmlDirective]); const c = f.componentInstance; const tela: HTMLElement = f.nativeElement;
      const menu = document.createElement('div'); menu.className = 'main-sidebar'; menu.style.cssText = 'position:fixed;top:0;left:0;width:20px;height:100vh;margin:0 !important'; document.body.appendChild(menu);
      try {
        c.pageContent = Object.assign(new Page<any>(), { content: [Object.assign(new VendaFutura(), { DocEntry: 1 })] }); c.loading = true; f.changeDetectorRef.markForCheck(); f.detectChanges();
        const titulo = tela.querySelector('thead th'); titulo.scrollIntoView({ block: 'center' }); const { left, top, height } = titulo.getBoundingClientRect();
        expect(getComputedStyle(titulo).zIndex).toBe('1030');
        expect(document.elementFromPoint(left + 25, top + height / 2).closest('.overlay')).not.toBeNull(); expect(document.elementFromPoint(5, top + height / 2)).toBe(menu);
      } finally { menu.remove(); }
    });
    it('id inválido na URL: mostra o motivo, sem oferecer nova tentativa', () => {
      const { f } = montar(['admin'], of({})); const service: any = TestBed.inject(VendaFuturaService);
      const abrir = (status: number) => { service.get = () => throwError(() => ({ status, error: { mensagem: 'Motivo do servidor' } })); f.componentInstance.abrirContrato('abc'); f.changeDetectorRef.markForCheck(); f.detectChanges(); return f.nativeElement.querySelector('.erro-abertura'); };
      expect(abrir(400).textContent).toContain('Motivo do servidor'); expect(abrir(400).querySelector('button')).toBeNull(); expect(abrir(409).querySelector('button')).not.toBeNull();
    });
    it('sair da tela cancela a lista e o valor entregue', () => {
      const { f } = montar(['admin'], of({})); const service: any = TestBed.inject(VendaFuturaService); const lista = new Subject<any>(); const entregas = new Subject<any>();
      service.getAll = () => lista; service.getEntregas = () => entregas; f.componentInstance.loadInicial(); f.componentInstance.carregaEntregas(new VendaFutura());
      expect([lista.observed, entregas.observed]).toEqual([true, true]); f.destroy(); expect([lista.observed, entregas.observed]).toEqual([false, false]);
    });
    it('sair da tela cancela a consulta', () => {
      const me = new Subject<any>(); const { f } = montar(['vendedor_admin'], me);
      expect(me.observed).toBeTrue(); f.destroy(); expect(me.observed).toBeFalse();
    });
  });

  describe('abrir contrato', () => {
    const montar = (service: any) => { const c: any = novo(); c.selected = null; c.erroAbertura = null; c.service = service; return c; };
    it('recusa e contrato inexistente mostram o motivo sem oferecer tentar de novo; queda oferece', () => {
      for (const daLista of [true, false]) for (const [status, semRepetir] of [[403, true], [404, true], [400, true], [504, undefined]] as const) {
        const falha = () => throwError(() => ({ status, error: { mensagem: 'Motivo.' } }));
        const c = montar({ get: falha, getAllItens: falha }); c.pageContent = { content: daLista ? [Object.assign(new VendaFutura(), { DocEntry: 9 })] : [] };
        c.abrirContrato('9'); expect(c.erroAbertura.mensagem).toBe('Motivo.'); expect(c.erroAbertura.semRepetir).withContext(`${status} ${daLista}`).toBe(semRepetir);
      }
    });
    it('itens que não carregam: para o indicador, diz o que faltou e tenta de novo', () => {
      const contrato = Object.assign(new VendaFutura(), { DocEntry: 658 }); const itens = [{ LineId: 1 }] as any;
      const service = { getAllItens: jasmine.createSpy().and.returnValues(throwError(() => ({ status: 500 })), of(itens)) };
      const c = montar(service); c.pageContent.content = [contrato];
      c.abrirContrato('658');
      expect(c.selected).toBe(contrato); expect(contrato.itensLoading).toBeFalse(); expect(c.erroAbertura.mensagem).toContain('itens');
      c.abrirContrato(c.erroAbertura.id);
      expect(c.erroAbertura).toBeNull(); expect(contrato.AR_CF_LINHACollection.map(l => l.LineId)).toEqual([1]);
    });
    it('contrato fora da lista que não abre: erro com nova tentativa; voltar à lista apaga o erro', () => {
      const contrato = Object.assign(new VendaFutura(), { DocEntry: 9 });
      const c = montar({ get: jasmine.createSpy().and.returnValues(throwError(() => ({ status: 0 })), of(contrato), throwError(() => ({ status: 0 }))) });
      c.abrirContrato('9');
      expect(c.selected).toBeNull(); expect(c.abrindo).toBeFalse(); expect(c.erroAbertura).toEqual({ id: '9', mensagem: 'Não foi possível abrir o contrato 9.' });
      c.abrirContrato('9'); expect(c.selected).toBe(contrato); expect(c.erroAbertura).toBeNull();
      c.abrirContrato('9'); c.abrirContrato(null); expect(c.erroAbertura).toBeNull();
    });
    it('a resposta atrasada de outro contrato não abre por cima', () => {
      const respostas: Record<string, Subject<any>> = { 1: new Subject(), 2: new Subject() };
      const c = montar({ get: (id: string) => respostas[id] });
      c.abrirContrato('1'); c.abrirContrato('2'); expect(c.abrindo).toBeTrue();
      respostas[1].next({ DocEntry: 1 }); expect(c.selected).toBeNull();
      respostas[2].next({ DocEntry: 2 }); expect(c.selected.DocEntry).toBe(2);
      c.abrirContrato('2'); expect(c.selected.DocEntry).toBe(2);
      c.abrirContrato('1'); expect(c.selected).toBeNull(); expect(c.abrindo).toBeTrue();
    });
  });

  describe('voltar do navegador', () => {
    @Component({ selector: 'app-venda-futura-single', template: '', standalone: false, providers: [{ provide: VendaFuturaSingleComponent, useExisting: ContratoFalsoComponent }] })
    class ContratoFalsoComponent { static impede = false; static sair: (semSessao: boolean) => boolean | Promise<boolean> = () => true; podeSair(semSessao: boolean) { return ContratoFalsoComponent.sair(semSessao); } @Input() selected: any; get impedeVoltar() { return ContratoFalsoComponent.impede; } }
    @Component({ template: 'outra tela', standalone: false })
    class OutraTelaComponent {}
    const abrir = async () => {
      const contrato = Object.assign(new VendaFutura(), { DocEntry: 681 });
      const service = { getAll: () => of(new Page()), get: jasmine.createSpy('get').and.callFake(() => of(contrato)) };
      TestBed.configureTestingModule({ declarations: [VendaFuturaStatementComponent, ContratoFalsoComponent], schemas: [NO_ERRORS_SCHEMA], providers: [
        provideRouter([{ path: 'c', component: VendaFuturaStatementComponent, canDeactivate: [podeSairGuard] }, { path: 'home', component: OutraTelaComponent }, { path: 'login', component: OutraTelaComponent }]), { provide: VendaFuturaService, useValue: service },
        { provide: AuthService, useValue: { getUser: () => '', hasRole: () => false } },
        ...[FutureDeliverySalesService, AlertService, UsuarioAtualService].map(provide => ({ provide, useValue: {} }))] });
      const h = await RouterTestingHarness.create('/c?id=681'); const router = TestBed.inject(Router);
      const naTela = () => { h.detectChanges(); return h.routeNativeElement.querySelector('app-venda-futura-single'); };
      return { h, router, service, naTela };
    };
    it('sem o id na URL o contrato fecha', async () => {
      ContratoFalsoComponent.impede = false; const { h, naTela } = await abrir(); expect(naTela()).not.toBeNull();
      await h.navigateByUrl('/c'); expect(naTela()).toBeNull();
    });
    it('com um rascunho aberto o contrato fica, com o id de volta na URL e sem reler os itens', async () => {
      ContratoFalsoComponent.impede = true; const { h, router, service, naTela } = await abrir(); const antes = naTela();
      await h.navigateByUrl('/c'); await new Promise(r => setTimeout(r, 50));
      expect(router.url).toBe('/c?id=681'); expect(naTela()).toBe(antes); expect(service.get).toHaveBeenCalledTimes(1);
    });
    it('para outra página a resposta do contrato decide, e o segundo "voltar" pergunta de novo', async () => {
      ContratoFalsoComponent.impede = true; const { router, naTela } = await abrir(); const antes = naTela();
      const sair = ContratoFalsoComponent.sair = jasmine.createSpy('podeSair').and.resolveTo(false);
      for (let vez = 1; vez <= 2; vez++) {
        expect(await router.navigateByUrl('/home')).toBeFalse();
        expect(router.url).toBe('/c?id=681'); expect(naTela()).toBe(antes); expect(sair).toHaveBeenCalledTimes(vez);
      }
      sair.and.resolveTo(true);
      expect(await router.navigateByUrl('/home')).toBeTrue(); expect(router.url).toBe('/home');
    });
    it('só a ida ao login avisa o contrato que não há sessão', async () => {
      const { router } = await abrir(); const sair = ContratoFalsoComponent.sair = jasmine.createSpy('podeSair').and.callFake((semSessao: boolean) => semSessao);
      expect(await router.navigateByUrl('/home')).toBeFalse(); expect(await router.navigate(['/login'])).toBeTrue();
      expect(sair.calls.allArgs()).toEqual([[false], [true]]); expect(router.url).toBe('/login');
    });
    it('na lista, sem contrato aberto, sai sem perguntar', async () => {
      const { h, router, naTela } = await abrir(); ContratoFalsoComponent.impede = false; await h.navigateByUrl('/c'); expect(naTela()).toBeNull();
      const sair = ContratoFalsoComponent.sair = jasmine.createSpy('podeSair').and.returnValue(false);
      expect(await router.navigateByUrl('/home')).toBeTrue(); expect(sair).not.toHaveBeenCalled();
    });
  });
});
