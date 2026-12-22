import { VendaFuturaStatementComponent } from './venda-futura-statement.component';
import { Page } from '../../model/page.model';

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

  it('identifica a coluna financeira como valor do contrato', () => {
    const c = new VendaFuturaStatementComponent(null as any, { getUser: () => '' } as any,
      null as any, null as any, null as any, null as any);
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
});
