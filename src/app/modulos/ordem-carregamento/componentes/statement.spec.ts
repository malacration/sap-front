import { NEVER, Subject, of, throwError } from 'rxjs';
import { OrdemCarregamentoStatementComponent } from './statement';

describe('OrdemCarregamentoStatementComponent - carga da ordem', () => {
  it('resposta atrasada da ordem anterior nao substitui a ordem da rota atual', () => {
    const respostas: Record<string, Subject<any>> = { A: new Subject(), B: new Subject() };
    const service = { get: (id: string) => respostas[id].asObservable() };
    const auth = { getUser: () => 'u' };
    const c = new OrdemCarregamentoStatementComponent(auth as any, null as any, null as any, null as any, null as any, service as any);

    (c as any).loadOrdemCarregamento('A');
    (c as any).loadOrdemCarregamento('B');
    respostas['B'].next({ DocEntry: 2 });
    respostas['A'].next({ DocEntry: 1 });

    expect(c.selected?.DocEntry).toBe(2);
    c.ngOnDestroy();
  });

  it('criar nova ordem ou voltar para a lista cancela o GET pendente', () => {
    const resp = new Subject<any>();
    const c = new OrdemCarregamentoStatementComponent({ getUser: () => 'u' } as any, null as any, null as any, null as any,
      { setParam: () => {} } as any, { get: () => resp.asObservable(), getAll: () => NEVER } as any);
    (c as any).router = { navigate: () => {} };

    (c as any).loadOrdemCarregamento('7');
    c.novo();
    resp.next({ DocEntry: 7 });
    expect(c.selected?.DocEntry).toBeUndefined();
    expect(c.selected).not.toBeNull();

    (c as any).loadOrdemCarregamento('7');
    c.handleFormBack();
    resp.next({ DocEntry: 7 });
    expect(c.selected).toBeNull();
    c.ngOnDestroy();
  });

  describe('troca de rota edit=A para edit=B', () => {
    function criar(get: () => any) {
      const ps = { hasParam: (_r: any, n: string) => n === 'edit' };
      const c = new OrdemCarregamentoStatementComponent({ getUser: () => 'u' } as any, null as any, null as any, null as any, ps as any, { get } as any);
      c.selected = { DocEntry: 1 } as any;
      return c;
    }

    it('esconde o form da ordem A enquanto B carrega e mostra B ao chegar', () => {
      const resp = new Subject<any>();
      const c = criar(() => resp.asObservable());
      expect(c.showEdit()).toBeTrue();
      (c as any).loadOrdemCarregamento('2');
      expect(c.showEdit()).toBeFalse();
      expect(c.carregandoOrdem).toBeTrue();
      resp.next({ DocEntry: 2 });
      expect(c.showEdit()).toBeTrue();
      expect(c.carregandoOrdem).toBeFalse();
      c.ngOnDestroy();
    });

    it('falha no GET de B nao deixa o form de A ativo e mostra erro', () => {
      const c = criar(() => throwError(() => new Error('x')));
      (c as any).loadOrdemCarregamento('2');
      expect(c.showEdit()).toBeFalse();
      expect(c.erroCarga).toBeTrue();
      expect(c.carregandoOrdem).toBeFalse();
      c.ngOnDestroy();
    });
  });

  describe('detalhe id=7 -> edit=7 (mesma ordem)', () => {
    function criar(get: () => any) {
      const ps = { hasParam: (_r: any, n: string) => n === 'edit' };
      const c = new OrdemCarregamentoStatementComponent({ getUser: () => 'u' } as any, null as any, null as any, null as any, ps as any, { get } as any);
      c.selected = { DocEntry: 7, velho: true } as any;
      return c;
    }

    it('nao mostra o form com o objeto velho ate a resposta chegar; depois usa o dado novo', () => {
      const resp = new Subject<any>();
      const c = criar(() => resp.asObservable());
      (c as any).loadOrdemCarregamento('7');
      expect(c.showEdit()).toBeFalse();
      resp.next({ DocEntry: 7, novo: true });
      expect(c.showEdit()).toBeTrue();
      expect((c.selected as any).novo).toBeTrue();
      c.ngOnDestroy();
    });

    it('erro no GET mantem o form escondido (salvar bloqueado) e mostra o erro', () => {
      const c = criar(() => throwError(() => new Error('x')));
      (c as any).loadOrdemCarregamento('7');
      expect(c.showEdit()).toBeFalse();
      expect(c.erroCarga).toBeTrue();
      c.ngOnDestroy();
    });
  });

  it('?id=1&edit=2 carrega a ordem 2 (edit tem precedencia)', () => {
    const get = jasmine.createSpy('get').and.returnValue(NEVER);
    const route = { queryParams: of({ id: '1', edit: '2' }) };
    const c = new OrdemCarregamentoStatementComponent({ getUser: () => 'u' } as any, route as any, null as any, null as any, null as any, { get } as any);
    c.ngOnInit();
    expect(get).toHaveBeenCalledOnceWith('2');
    c.ngOnDestroy();
  });
});

describe('OrdemCarregamentoStatementComponent - lista', () => {
  it('resposta atrasada de um filtro anterior nao desliga o overlay nem troca a lista', () => {
    const respostas = [new Subject<any>(), new Subject<any>()];
    let i = 0;
    const service = { getAll: () => respostas[i++].asObservable() };
    const c = new OrdemCarregamentoStatementComponent({ getUser: () => 'u' } as any, null as any, null as any, null as any, null as any, service as any);
    spyOn(c as any, 'getFilters').and.returnValue({});

    c.pageChange(0);
    c.pageChange(1);
    respostas[0].next({ content: ['velha'] });
    respostas[0].complete();
    expect(c.loading).toBeTrue();
    expect(c.pageContent.content).not.toEqual(['velha'] as any);

    respostas[1].next({ content: ['nova'] });
    respostas[1].complete();
    expect(c.loading).toBeFalse();
    expect(c.pageContent.content).toEqual(['nova'] as any);
    c.ngOnDestroy();
  });

  it('falha na ultima pagina pedida desliga o overlay', () => {
    const respostas = [new Subject<any>(), new Subject<any>()];
    let i = 0;
    const c = new OrdemCarregamentoStatementComponent({ getUser: () => 'u' } as any, null as any, null as any, null as any, null as any,
      { getAll: () => respostas[i++].asObservable() } as any);
    spyOn(c as any, 'getFilters').and.returnValue({});

    c.pageChange(0);
    c.pageChange(1);
    respostas[0].error(new Error('velha'));
    expect(c.loading).toBeTrue();
    respostas[1].error(new Error('ultima'));
    expect(c.loading).toBeFalse();
    c.ngOnDestroy();
  });
});
