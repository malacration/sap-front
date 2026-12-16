import { of, throwError, Subject } from 'rxjs';
import { ItensComponent } from './itens.component';
import { Item } from '../../../model/item';

/** Limite de desconto da comissao: falha fechada (antes o teto sumia quando a leitura falhava). */
describe('ItensComponent - limite de desconto da comissao', () => {

  function item(tabela = '3') {
    return Object.assign(new Item(), { ItemCode: 'A', PriceList: tabela, UnitPrice: 100 });
  }

  it('usa o teto da comissao da tabela', () => {
    const component = new ItensComponent({ getByIdTabela: () => of({ Code: '1', U_desconto: 12 }) } as any);
    const novo = item();
    component.addItem(novo);
    expect(component.descontoMaximoDoItem(novo)).toEqual(12);
    expect(component.limiteIndisponivel(novo)).toBeFalse();
  });

  it('erro ao ler a comissao bloqueia o desconto', () => {
    const component = new ItensComponent({ getByIdTabela: () => throwError(() => ({ status: 403 })) } as any);
    const novo = item();
    component.addItem(novo);
    expect(component.descontoMaximoDoItem(novo)).toEqual(0);
    expect(component.limiteIndisponivel(novo)).toBeTrue();
  });

  it('enquanto carrega o teto e zero', () => {
    const pendente = new Subject<any>();
    const component = new ItensComponent({ getByIdTabela: () => pendente } as any);
    const novo = item();
    component.addItem(novo);
    expect(component.carregandoLimite(novo)).toBeTrue();
    expect(component.descontoMaximoDoItem(novo)).toEqual(0);
    pendente.next({ Code: '1', U_desconto: 7 });
    expect(component.descontoMaximoDoItem(novo)).toEqual(7);
  });

  it('comissao sem teto vale zero', () => {
    const component = new ItensComponent({ getByIdTabela: () => of({ Code: '1' }) } as any);
    const novo = item();
    component.addItem(novo);
    expect(component.descontoMaximoDoItem(novo)).toEqual(0);
  });

  it('tentar de novo rele so as tabelas que falharam', () => {
    let chamadas = 0;
    let falhar = true;
    const component = new ItensComponent({ getByIdTabela: () => { chamadas++; return falhar ? throwError(() => ({})) : of({ Code: '1', U_desconto: 5 }); } } as any);
    const novo = item();
    component.addItem(novo);
    falhar = false;
    component.recarregarLimites();
    expect(chamadas).toEqual(2);
    expect(component.descontoMaximoDoItem(novo)).toEqual(5);
  });

  it('mudar o desconto aplica no item e avisa o pai (a previa da troca fica desatualizada)', () => {
    const component = new ItensComponent({ getByIdTabela: () => of({ Code: '1', U_desconto: 12 }) } as any);
    const novo = item();
    component.addItem(novo);
    const emitidos: any[] = [];
    component.changeItens.subscribe(it => emitidos.push(it));
    spyOn(novo, 'aplicaDesconto');

    component.descontoChange(novo, 5);

    expect(novo.aplicaDesconto).toHaveBeenCalledWith(5);
    expect(emitidos.length).toEqual(1);
  });
});
