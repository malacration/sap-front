import { VendaFuturaStatementComponent } from './venda-futura-statement.component';
import { defer, Observable, of, Subject, throwError } from 'rxjs';
import { aguardarPrevia } from '../../service/aguardar-operacao';
import { VendaFutura } from '../../model/venda/venda-futura';
import { Page } from '../../model/page.model';
import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { GrupoAlternadoresComponent } from './grupo-alternadores.component';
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
import { FormsModule } from '@angular/forms';
import { semFiltros, StatusFiltro } from './filtros-contratos';
import { podeSairGuard } from '../../../shared/components/relatorio-colunas/pode-sair.guard';
import { UsuarioAtualService } from '../../../modulos/sap-shared/_services/usuario-atual.service';

describe('VendaFuturaStatementComponent - estados da listagem', () => {
  const novo = () => {
    const c = Object.create(VendaFuturaStatementComponent.prototype) as VendaFuturaStatementComponent;
    c.pageContent = new Page();
    c.loading = false;
    c.carregado = false;
    c.filtros = semFiltros();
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
    c.filtros.contrato = '627';
    expect(c.buscaPorId).toBe(true);
    (c.filtros as any).contrato = 627;
    expect(c.buscaPorId).toBe(true);
    (c.filtros as any).contrato = null;
    expect(c.buscaPorId).toBe(false);
  });

  it('ID apagado busca todos: o campo numérico vazio vale null, e não texto vazio', () => {
    const c = novo(); const getAll = jasmine.createSpy('getAll').and.returnValue(of(new Page()));
    (c as any).service = { getAll };
    for (const [digitado, enviado] of [[null, '-1'], ['', '-1'], [627, '627'], ['627', '627']]) {
      (c.filtros as any).contrato = digitado; c.loadInicial();
      expect(getAll.calls.mostRecent().args[1]).withContext(String(digitado)).toBe(enviado);
    }
  });

  it('identifica a coluna financeira como valor do contrato', () => {
    const c = new VendaFuturaStatementComponent(null as any, { getUser: () => '' } as any,
      null as any, null as any, null as any, null as any, null as any);
    expect(c.definition.some(col => col.label === 'Valor do contrato')).toBe(true);
    expect(c.definition.some(col => col.label === 'Valor dos produtos')).toBe(false);
  });

  it('valores alinhados à direita, com "Entregue" e "A entregar" já na abertura', () => {
    const c = new VendaFuturaStatementComponent(null as any, { getUser: () => '' } as any,
      null as any, null as any, null as any, null as any, null as any);
    expect(c.definition.filter(col => col.alignRight).map(col => col.label)).toEqual(['Valor do contrato', 'Entregue', 'A entregar']);
  });

  it('limpa os componentes visuais e recarrega sem recriar inscrição de rota', () => {
    const c: any = novo();
    c.filialSelect = { limpar: jasmine.createSpy('filial') }; c.parceiroSearch = { limpar: jasmine.createSpy('cliente') };
    c.filtrar = jasmine.createSpy('carregar'); c.ngOnInit = jasmine.createSpy('inicializar');
    c.limpar();
    expect(c.filialSelect.limpar).toHaveBeenCalled(); expect(c.parceiroSearch.limpar).toHaveBeenCalled();
    expect(c.filtrar).toHaveBeenCalled(); expect(c.filtros).toEqual(semFiltros()); expect(c.ngOnInit).not.toHaveBeenCalled();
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
    const montar = (papeis: string[], me: any, tabela: any[] = [], url: Record<string, string> = {}, service: any = {}) => {
      const get = jasmine.createSpy('me').and.returnValue(me);
      TestBed.configureTestingModule({ declarations: [VendaFuturaStatementComponent, BranchSelectComponent, ...tabela], schemas: [NO_ERRORS_SCHEMA], providers: [
        { provide: AuthService, useValue: { getUser: () => '', hasRole: (p: string) => papeis.includes(p) } },
        { provide: UsuarioAtualService, useValue: { get } },
        { provide: BranchService, useValue: { get: () => of([1, 2, 3].map(id => Object.assign(new Branch(), { Bplid: String(id), Bplname: `Filial ${id}` }))) } },
        { provide: VendaFuturaService, useValue: { getAll: () => of(new Page()), getVendedores: () => of([]), ...service } },
        { provide: ParameterService, useValue: { subscribeToParam: (): any[] => [], updateParams: jasmine.createSpy('url') } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(url) } } },
        ...[FutureDeliverySalesService, AlertService].map(provide => ({ provide, useValue: {} }))] });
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
      c.filtros.contrato = '2'; c.loadInicial(); ver();
      expect(c.pageContent.content.length).toBe(0); expect(tela.querySelector('app-table')).toBeNull(); expect(tela.querySelector('.card-footer button')).toBeNull();
      const erro = tela.querySelector<HTMLElement>('.erro-busca'); expect(erro.getAttribute('role')).toBe('alert'); expect(erro.previousElementSibling.tagName).toBe('HR');
      erro.querySelector('button').click(); ver();
      expect(service.getAll.calls.mostRecent().args[1]).toBe('2'); expect(c.pageContent.content.map(it => it.DocEntry)).toEqual([2]);
      expect(tela.querySelector('.erro-busca')).toBeNull(); expect(tela.querySelector('app-table')).not.toBeNull();
    });
    it('próxima página que não carrega: avisa na tela, mantém a lista e tenta de novo', () => {
      const { f } = montar(['admin'], of({})); const tela: HTMLElement = f.nativeElement; const c = f.componentInstance; const service: any = TestBed.inject(VendaFuturaService);
      const ver = () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); }; const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry });
      const falha = throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }));
      c.pageContent = Object.assign(new Page<any>(), { content: [contrato(1)], nextLink: 'n' });
      service.getNextLink = jasmine.createSpy().and.returnValues(falha, of(Object.assign(new Page<any>(), { content: [contrato(2)] })));
      c.changePageFunction('n'); ver(); expect(tela.querySelector('.erro-mais').textContent).toContain('mais contratos'); expect(c.pageContent.content.length).toBe(1);
      tela.querySelector<HTMLButtonElement>('.card-footer button').click(); ver(); expect(c.pageContent.content.length).toBe(2); expect(tela.querySelector('.erro-mais')).toBeNull();
    });
    it('mantém o indicador da lista enquanto a consulta repete em silêncio', fakeAsync(() => {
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
    it('sair da tela cancela a lista', () => {
      const { f } = montar(['admin'], of({})); const service: any = TestBed.inject(VendaFuturaService); const lista = new Subject<any>();
      service.getAll = () => lista; f.componentInstance.loadInicial();
      expect(lista.observed).toBeTrue(); f.destroy(); expect(lista.observed).toBeFalse();
    });
    it('sair da tela cancela a consulta', () => {
      const me = new Subject<any>(); const { f } = montar(['vendedor_admin'], me);
      expect(me.observed).toBeTrue(); f.destroy(); expect(me.observed).toBeFalse();
    });
  });

  describe('filtros', () => {
    const linha = (p: Partial<VendaFutura> = {}) => Object.assign(new VendaFutura(), { DocEntry: 1, U_cardName: 'Cliente Um', Bplname: 'Filial 2', SalesEmployeeName: 'Vendedor 5', Problemas: [] }, p);
    const montar = (url: Record<string, string> = {}, papeis = ['admin'], linhas = [linha()], service: any = {}) => {
      const getAll = jasmine.createSpy('getAll').and.callFake(() => of(Object.assign(new Page<any>(), { content: linhas, total: 45 })));
      const getVendedores = jasmine.createSpy('getVendedores').and.returnValue(of([{ codigo: -1, nome: 'Sem vendedor' }, { codigo: 5, nome: 'Vendedor 5' }]));
      const updateParams = jasmine.createSpy('url');
      TestBed.configureTestingModule({ imports: [FormsModule], declarations: [VendaFuturaStatementComponent, GrupoAlternadoresComponent, TableComponent, SafeHtmlDirective], schemas: [NO_ERRORS_SCHEMA], providers: [
        { provide: AuthService, useValue: { getUser: () => '', hasRole: (p: string) => papeis.includes(p) } },
        { provide: UsuarioAtualService, useValue: { get: () => of({ bussinesPlace: [2] }) } },
        { provide: VendaFuturaService, useValue: { getAll, getVendedores, ...service } },
        { provide: ParameterService, useValue: { subscribeToParam: (): any[] => [], updateParams } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(url) } } },
        ...[FutureDeliverySalesService, AlertService].map(provide => ({ provide, useValue: {} }))] });
      const f = TestBed.createComponent(VendaFuturaStatementComponent); f.detectChanges();
      const tela: HTMLElement = f.nativeElement; const c = f.componentInstance;
      const ver = async () => { f.changeDetectorRef.markForCheck(); f.detectChanges(); await f.whenStable(); f.detectChanges(); };
      const textos = (css: string) => [...tela.querySelectorAll(css)].map(it => it.textContent.replace(/\s+/g, ' ').trim());
      return { f, c, tela, ver, textos, getAll, getVendedores, updateParams, ultima: () => getAll.calls.mostRecent().args, naUrl: () => updateParams.calls.mostRecent().args[1] };
    };
    const naoAplicados = (t: ReturnType<typeof montar>) => t.textos('.nao-aplicados')[0];
    const SEM_URL: Record<string, null> = { status: null, contrato: null, filial: null, cliente: null, vendedor: null, filtros: null };

    it('marcar e filtrar: manda ao servidor, grava na URL e mostra o que está valendo', async () => {
      const t = montar(); await t.ver();
      expect(t.ultima()).toEqual(['-1', '-1', 'aberto', '-1', { vendedor: '', situacoes: [] }]); expect(naoAplicados(t)).toBe('');
      t.tela.querySelector<HTMLInputElement>('#situacao-tituloVencido').click(); t.tela.querySelector<HTMLInputElement>('#situacao-desbalanceado').click();
      t.tela.querySelector<HTMLInputElement>('#status-todos').click(); await t.ver();
      expect(t.getAll).toHaveBeenCalledTimes(1); expect(naoAplicados(t)).toBe('Há filtros não aplicados'); expect(t.tela.querySelector('button[type=submit]').classList).toContain('pendente');
      t.tela.querySelector<HTMLButtonElement>('button[type=submit]').click(); await t.ver();
      expect(t.ultima()).toEqual(['-1', '-1', 'todos', '-1', { vendedor: '', situacoes: ['desbalanceado', 'tituloVencido'] }]);
      expect(t.naUrl()).toEqual({ ...SEM_URL, status: 'todos', filtros: 'desbalanceado,tituloVencido' });
      expect(naoAplicados(t)).toBe(''); expect(t.tela.querySelector('button[type=submit]').classList).not.toContain('pendente');
      expect(t.textos('.contagem')).toEqual(['Mostrando 1 de 45 contratos']);
    });

    describe('botões de status', () => {
      const tocar = async (t: ReturnType<typeof montar>, ...ids: string[]) => { for (const id of ids) { t.tela.querySelector<HTMLButtonElement>(`#status-${id}`).click(); await t.ver(); } };
      const ligados = (t: ReturnType<typeof montar>) => [...t.tela.querySelectorAll('[id^=status-]')].filter(it => it.getAttribute('aria-pressed') === 'true').map(it => it.id.slice(7));
      const filtrar = async (t: ReturnType<typeof montar>) => { t.tela.querySelector<HTMLButtonElement>('button[type=submit]').click(); await t.ver(); };

      it('cada um liga e desliga sozinho, vários ao mesmo tempo, e só vale depois de "Filtrar"', async () => {
        const t = montar(); await t.ver(); expect(ligados(t)).toEqual(['aberto']);
        await tocar(t, 'cancelado', 'entregue'); expect(ligados(t)).toEqual(['aberto', 'entregue', 'cancelado']);
        await tocar(t, 'cancelado'); expect(ligados(t)).toEqual(['aberto', 'entregue']); expect(t.getAll).toHaveBeenCalledTimes(1);
        await filtrar(t); expect(t.ultima()[2]).toBe('aberto,entregue'); expect(t.naUrl()).toEqual({ ...SEM_URL, status: 'aberto,entregue' });
        t.c.limpar(); await t.ver(); expect(ligados(t)).toEqual(['aberto']); expect(t.naUrl()).toEqual(SEM_URL);
      });
      it('"Todos" liga os quatro, e fica ligado quando os quatro estão', async () => {
        const t = montar(); await t.ver(); const quatro = ['aberto', 'entregue', 'concluido', 'cancelado', 'todos'];
        await tocar(t, 'todos'); expect(ligados(t)).toEqual(quatro);
        await tocar(t, 'concluido'); expect(ligados(t)).toEqual(['aberto', 'entregue', 'cancelado']);
        await tocar(t, 'concluido'); expect(ligados(t)).toEqual(quatro); await filtrar(t); expect(t.ultima()[2]).toBe('todos');
      });
      it('nenhum ligado vale "Todos", e a tela mostra isso', async () => {
        const t = montar(); await t.ver(); await tocar(t, 'aberto'); expect(ligados(t)).toEqual(['todos']);
        await filtrar(t); expect(t.ultima()[2]).toBe('todos'); expect(t.naUrl()['status']).toBe('todos'); expect(naoAplicados(t)).toBe('');
        await tocar(t, 'todos'); expect(naoAplicados(t)).toBe(''); t.c.filtros.status = []; await t.ver();
        await tocar(t, 'entregue'); expect(ligados(t)).toEqual(['entregue']);
      });
      ([['aberto,entregue', ['aberto', 'entregue']], ['cancelado,x,aberto', ['aberto', 'cancelado']], ['concluido', ['concluido']], ['x', ['aberto']],
        ['todos', ['aberto', 'entregue', 'concluido', 'cancelado', 'todos']]] as const).forEach(([status, esperado]) => it(`a URL com status=${status}`, async () => {
        const t = montar({ status }); await t.ver(); expect(ligados(t)).toEqual([...esperado]);
      }));
      it('na busca por ID ficam desabilitados; "Mostrar só" não', async () => {
        const t = montar(); t.c.filtros.contrato = '7'; await t.ver();
        const desabilitados = (css: string) => [...t.tela.querySelectorAll(css)].map(it => it.matches(':disabled'));
        expect(desabilitados('[id^=status-]')).toEqual([true, true, true, true, true]); expect(desabilitados('[id^=situacao-]')).toEqual([false, false, false, false]);
      });
    });

    it('a URL traz os filtros de volta, com os nomes que a lista souber', async () => {
      const t = montar({ id: '9', status: 'entregue', filial: '2', cliente: 'C1', vendedor: '5', filtros: 'problema,inventado' }); await t.ver();
      expect(t.getAll).toHaveBeenCalledOnceWith('2', '-1', 'entregue', 'C1', { vendedor: '5', situacoes: ['problema'] });
      expect(t.c.filtros.filial).toBe('2'); expect(t.tela.querySelector('#situacao-problema').getAttribute('aria-pressed')).toBe('true'); expect(naoAplicados(t)).toBe('');
      expect(String(t.c.clienteInicial)).toBe('Cliente Um'); expect(t.c.clienteInicial.CardCode).toBe('C1'); expect(t.updateParams).not.toHaveBeenCalled();
      expect(t.tela.querySelector<HTMLSelectElement>('#filtroVendedor').value).toBe('5');
    });

    it('valor inválido na URL é ignorado', () => {
      const t = montar({ status: 'x', filial: 'abc', vendedor: '1 or 1', contrato: '-', filtros: 'x' });
      expect(t.ultima()).toEqual(['-1', '-1', 'aberto', '-1', { vendedor: '', situacoes: [] }]);
    });

    it('cada filtro sai no próprio campo, e "Limpar" volta ao padrão', async () => {
      const t = montar({ status: 'todos', filial: '2', cliente: 'C1', filtros: 'desbalanceado,problema' }); await t.ver();
      t.tela.querySelector<HTMLButtonElement>('#situacao-desbalanceado').click(); t.c.selectBranch(null); t.c.selectParceiro(undefined); await t.ver();
      expect(naoAplicados(t)).toBe('Há filtros não aplicados'); expect(t.c.clienteInicial).toBeNull();
      t.c.filtrar(); await t.ver(); expect(t.ultima()).toEqual(['-1', '-1', 'todos', '-1', { vendedor: '', situacoes: ['problema'] }]);
      t.c.limpar(); await t.ver(); expect(t.naUrl()).toEqual(SEM_URL); expect(naoAplicados(t)).toBe('');
    });

    it('com dois ou mais em "Mostrar só", a tela diz que o contrato precisa atender a todos', async () => {
      const t = montar(); await t.ver(); const titulo = () => t.textos('legend')[1];
      expect(titulo()).toBe('Mostrar só');
      t.c.alternarSituacao('desbalanceado'); await t.ver(); expect(titulo()).toBe('Mostrar só');
      t.c.alternarSituacao('tituloVencido'); await t.ver(); expect(titulo()).toBe('Mostrar só (só contratos que atendem a todos)'); expect(t.textos('legend')[0]).toBe('Status');
      t.c.alternarSituacao('desbalanceado'); await t.ver(); expect(titulo()).toBe('Mostrar só');
    });

    it('o foco do teclado em "Filtrar" e "Limpar" aparece, e por fora do anel de "não aplicados"', async () => {
      const t = montar(); await t.ver(); const [filtrar, limpar] = [...t.tela.querySelectorAll<HTMLButtonElement>('.acoes-filtro button')];
      const contorno = (b: HTMLButtonElement) => { b.focus({ focusVisible: true } as FocusOptions); const s = getComputedStyle(b); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset]; };
      expect(contorno(filtrar)).toEqual(['solid', '3px', 'rgb(13, 110, 253)', '2px']); expect(contorno(limpar)).toEqual(['solid', '3px', 'rgb(13, 110, 253)', '2px']);
      expect(getComputedStyle(filtrar).outlineStyle).toBe('none');
      t.c.alternarStatus('entregue'); await t.ver(); expect(getComputedStyle(filtrar).outlineStyle).toBe('none');
      expect(contorno(filtrar)).toEqual(['solid', '3px', 'rgb(13, 110, 253)', '5px']);
    });

    it('cliente da URL sem contrato na lista continua à vista pelo código', async () => {
      const t = montar({ cliente: 'C9' }, ['admin'], []); await t.ver(); expect(String(t.c.clienteInicial)).toBe('C9');
    });

    it('desfazer a mudança tira o aviso; com o ID, o status não conta', async () => {
      const t = montar({ filtros: 'desbalanceado,problema' }); await t.ver();
      const situacao = t.tela.querySelector<HTMLButtonElement>('#situacao-desbalanceado');
      situacao.click(); await t.ver(); expect(naoAplicados(t)).not.toBe(''); situacao.click(); await t.ver(); expect(naoAplicados(t)).toBe('');
      (t.c.filtros as any).contrato = 7; await t.ver(); expect(naoAplicados(t)).not.toBe('');
      t.c.filtrar(); await t.ver(); expect(naoAplicados(t)).toBe(''); t.c.alternarStatus('entregue'); await t.ver(); expect(naoAplicados(t)).toBe('');
      (t.c.filtros as any).contrato = null; await t.ver(); expect(naoAplicados(t)).not.toBe('');
    });

    it('vendedor da URL aparece no campo e pode sair, mesmo para quem não tem a lista', async () => {
      const t = montar({ vendedor: '9' }, ['vendedor']); await t.ver();
      expect(t.textos('#filtroVendedor option')).toEqual(['Todos', 'Vendedor 9']); expect(t.tela.querySelector<HTMLSelectElement>('#filtroVendedor').value).toBe('9');
      t.c.filtros.vendedor = ''; await t.ver(); t.c.filtrar(); await t.ver(); expect(t.ultima()[4].vendedor).toBe(''); expect(t.tela.querySelector('.filtro-vendedor')).toBeNull();
    });

    it('explica a combinação que nunca traz contrato', async () => {
      const t = montar({ status: 'cancelado', filtros: 'desbalanceado' }); await t.ver();
      expect(t.textos('.aviso-combinacao')[0]).toContain('Contrato cancelado nunca aparece em "Desbalanceados"');
      for (const [filtros, esperado] of [[['entregaPendente'], '"Com entrega pendente".'], [['tituloVencido'], '"Títulos vencidos".'],
        [['tituloVencido', 'problema', 'desbalanceado'], '"Desbalanceados" nem em "Títulos vencidos".']] as const) {
        t.c.filtros = { ...semFiltros(), status: ['cancelado'], situacoes: [...filtros] }; await t.ver(); expect(t.textos('.aviso-combinacao')[0]).toContain(`nunca aparece em ${esperado}`);
      }
      t.c.filtros.situacoes = ['problema']; await t.ver(); expect(t.textos('.aviso-combinacao')).toEqual([]);
      t.c.filtros.situacoes = ['desbalanceado'];
      // com o numero do contrato o status nao vale
      t.c.filtros.contrato = '7'; await t.ver(); expect(t.textos('.aviso-combinacao')).toEqual([]);
      for (const status of [[], ['aberto', 'cancelado'], ['aberto', 'entregue', 'concluido', 'cancelado']] as StatusFiltro[][]) {
        t.c.filtros = { ...semFiltros(), status, situacoes: ['desbalanceado'] }; await t.ver(); expect(t.textos('.aviso-combinacao')).toEqual([]);
      }
    });

    it('vendedor só aparece para quem vê mais que a própria carteira', () => {
      const t = montar({}, ['vendedor']); expect(t.getVendedores).not.toHaveBeenCalled(); expect(t.tela.querySelector('.filtro-vendedor')).toBeNull();
    });
    ['admin', 'vendedor_admin', 'vf_adiantamento', 'vf_devolucao_entrega', 'vendedor_viewer'].forEach(papel => it(`${papel} escolhe o vendedor`, async () => {
      const t = montar({}, [papel]); await t.ver(); expect(t.textos('#filtroVendedor option')).toEqual(['Todos', 'Sem vendedor', 'Vendedor 5']);
    }));
    it('vendedores que não carregam: avisa e tenta de novo, sem esconder a lista', async () => {
      const getVendedores = jasmine.createSpy().and.returnValues(throwError(() => ({ status: 503 })), of([{ codigo: 5, nome: 'Vendedor 5' }]));
      const t = montar({}, ['admin'], [linha()], { getVendedores }); await t.ver();
      expect(t.textos('.filtro-vendedor')[0]).toContain('Não foi possível carregar os vendedores'); expect(t.tela.querySelector('app-table')).not.toBeNull();
      t.tela.querySelector<HTMLButtonElement>('.filtro-vendedor button').click(); await t.ver(); expect(t.textos('#filtroVendedor option')).toEqual(['Todos', 'Vendedor 5']);
    });

    it('contrato cancelado: traço em "A entregar", com o motivo para o leitor de tela, e o entregue continua', async () => {
      const t = montar({}, ['admin'], [linha({ U_status: 'cancelado', U_valorProdutos: 100, Entregue: 30, AEntregar: null })]); await t.ver();
      const [, entregue, aEntregar] = [...t.tela.querySelectorAll('tbody td.text-right')];
      expect(entregue.textContent.replace(/\s+/g, ' ').trim()).toBe('R$ 30,00');
      expect(aEntregar.querySelector('[aria-hidden=true]').textContent).toBe('—'); expect(aEntregar.querySelector('.sr-only').textContent).toBe('Nada a entregar: contrato cancelado');
    });

    it('sair da tela cancela a consulta de vendedores', () => {
      const vendedores = new Subject<any>(); const t = montar({}, ['admin'], [linha()], { getVendedores: () => vendedores });
      expect(vendedores.observed).toBeTrue(); t.f.destroy(); expect(vendedores.observed).toBeFalse();
    });

    it('"Tentar novamente" leva para a URL o filtro mudado depois do erro', async () => {
      const t = montar(); t.getAll.and.returnValue(throwError(() => ({ status: 503 }))); t.c.loadInicial(); await t.ver();
      t.getAll.and.returnValue(of(new Page<any>())); t.c.alternarStatus('todos');
      t.tela.querySelector<HTMLButtonElement>('.erro-busca button').click(); await t.ver();
      expect(t.ultima()[2]).toBe('todos'); expect(t.naUrl()).toEqual({ ...SEM_URL, status: 'todos' });
    });

    it('a linha mostra valores, avisos e diz qual é cada problema, sem interpretar HTML', async () => {
      const t = montar({}, ['admin'], [
        linha({ U_status: 'aberto', U_valorProdutos: 100, Entregue: 0, AEntregar: 60.5, TituloVencido: true, Desbalanceado: true, Problemas: ['NF 1 <b>x</b>', 'NF 2', 'NF 3', 'NF 4'] }),
        linha({ U_status: 'entregue', Problemas: null }), linha({ U_status: 'concluido' })]); await t.ver();
      const [a, b, c] = [...t.tela.querySelectorAll('tbody tr')]; const texto = (e: Element) => e.textContent.replace(/\s+/g, ' ').trim();
      expect([...a.querySelectorAll('td.text-right')].map(texto)).toEqual(['R$ 100,00', 'R$ 0,00', 'R$ 60,50']);
      expect([...a.querySelectorAll('.badge')].map(texto)).toEqual(['Aberto']); expect(a.querySelector('.situacao-contrato').firstElementChild.className).toContain('status-contrato--aberto');
      expect([...a.querySelectorAll('.aviso')].map(texto)).toEqual(['Título vencido', 'Desbalanceado', '4 problemas']); expect([...a.querySelectorAll('.aviso--urgente')].map(texto)).toEqual(['Título vencido']);
      expect([...a.querySelectorAll('.aviso i')].map(it => it.className)).toEqual(['fas fa-calendar-times', 'fas fa-balance-scale', 'fas fa-exclamation-triangle']);
      expect(texto(a.querySelector('.problemas > li'))).toBe('NF 1 <b>x</b>');
      expect(a.querySelector('.situacao-contrato b')).toBeNull(); expect(texto(a)).toContain('NF 1 <b>x</b>');
      expect(a.querySelector('details').open).toBeFalse(); expect(texto(a.querySelector('summary'))).toBe('e mais 3'); expect(texto(a.querySelector('details'))).toContain('NF 4');
      expect(texto(b)).toContain('Problemas não conferidos agora'); expect([...b.querySelectorAll('.badge')].map(texto)).toEqual(['Entregue']); expect(b.querySelector('.problemas')).toBeNull();
      expect(texto(c.querySelector('.situacao-contrato'))).toBe('Concluído');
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
      const service = { getAll: () => of(new Page()), getVendedores: () => of([]), get: jasmine.createSpy('get').and.callFake(() => of(contrato)) };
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
