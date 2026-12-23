import { VendaFuturaStatementComponent } from './venda-futura-statement.component';
import { of, Subject, throwError } from 'rxjs';
import { VendaFutura } from '../../model/venda/venda-futura';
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

  describe('abrir contrato', () => {
    const montar = (service: any) => { const c: any = novo(); c.selected = null; c.erroAbertura = null; c.service = service; return c; };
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
    });
  });
});
