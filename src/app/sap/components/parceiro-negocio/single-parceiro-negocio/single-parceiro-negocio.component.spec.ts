import { of, Subject, throwError } from 'rxjs';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { ParceiroNegocioSingleComponent } from './single-parceiro-negocio.component';

describe('ParceiroNegocioSingleComponent - contratos de venda futura', () => {
  const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry });
  const montar = (service: any) => {
    const c = new ParceiroNegocioSingleComponent(null, null, null, null, service, null, null, null, null);
    c.selected = { CardCode: 'C1' } as any; return c;
  };
  it('lista que não carrega: guarda o motivo, para o indicador e tenta de novo', () => {
    const recusa = throwError(() => ({ status: 403, error: { mensagem: 'Sem acesso à filial.' } }));
    const c = montar({ getAll: jasmine.createSpy().and.returnValues(recusa, of({ content: [contrato(1)] })) });
    c.loadContratosVendaFutura(); expect(c.erroContratos).toBe('Sem acesso à filial.'); expect(c.contratosVendaFuturaLoading).toBeFalse();
    c.loadContratosVendaFutura(); expect(c.erroContratos).toBe(''); expect(c.contratosVendaFutura.length).toBe(1);
  });
  it('página seguinte que falha mantém as linhas e o link; sair cancela a leitura', () => {
    const lenta = new Subject<any>();
    const c = montar({ getAll: () => of({ content: [contrato(1)], nextLink: 'n' }), getNextLink: jasmine.createSpy().and.returnValues(throwError(() => ({ status: 504 })), lenta) });
    c.loadContratosVendaFutura(); c.carregarMaisContratosVendaFutura();
    expect(c.erroMaisContratos).toBe('Não foi possível carregar mais contratos.'); expect(c.erroContratos).toBe('');
    expect(c.contratosVendaFutura.length).toBe(1); expect(c.contratosVendaFuturaPage.nextLink).toBe('n');
    c.carregarMaisContratosVendaFutura(); expect(c.erroMaisContratos).toBe(''); expect(c.contratosVendaFuturaLoading).toBeTrue();
    c.ngOnDestroy(); expect(lenta.observed).toBeFalse();
  });
});
