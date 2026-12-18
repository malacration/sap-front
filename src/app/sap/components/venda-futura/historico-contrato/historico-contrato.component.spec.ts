import { of, throwError } from 'rxjs';
import { HistoricoContratoComponent } from './historico-contrato.component';

describe('HistoricoContratoComponent', () => {

  const ref = { markForCheck: () => {} } as any;

  const eventos = [
    { tipo: 'CRIADO', descricao: 'Contrato criado', nome: 'Fulano', data: '2026-12-16', hora: '09:00:00',
      docTipo: 'ORDR', docEntry: 5, docNum: 105, valor: 1000 },
    { tipo: 'NOTA_EMITIDA', descricao: 'Nota de entrega emitida', nome: 'Beltrano', email: 'b@empresa.com.br',
      data: '2026-12-17', hora: '10:30:00', docTipo: 'OINV', docEntry: 9 },
  ];

  it('lista o historico do contrato, mais novo primeiro', () => {
    let pedido: number;
    const component = new HistoricoContratoComponent({ listar: (id: number) => { pedido = id; return of(eventos); } } as any, ref);
    component.idContrato = 658;
    component.ngOnChanges();
    expect(pedido).toEqual(658);
    expect(component.eventos.map(it => it.tipo)).toEqual(['NOTA_EMITIDA', 'CRIADO']);
    expect(component.quando(component.eventos[0])).toEqual('17/12/2026 10:30:00');
    expect(component.documento(component.eventos[1])).toEqual('Pedido nº 105');
    expect(component.documento(component.eventos[0])).toEqual('Nota (DocEntry 9)');
    expect(component.erro).toBeNull();
  });

  it('coluna Usuario so aparece quando o backend manda o login (admin)', () => {
    const component = new HistoricoContratoComponent({ listar: () => of(eventos) } as any, ref);
    component.idContrato = 658;
    component.ngOnChanges();
    expect(component.mostraUsuario).toBeFalse();
    const admin = new HistoricoContratoComponent({ listar: () => of([{ ...eventos[0], usuario: '12345678900' }]) } as any, ref);
    admin.idContrato = 658;
    admin.ngOnChanges();
    expect(admin.mostraUsuario).toBeTrue();
  });

  it('sem permissao mostra aviso proprio, outro erro mostra aviso generico', () => {
    const negado = new HistoricoContratoComponent({ listar: () => throwError(() => ({ status: 403 })) } as any, ref);
    negado.idContrato = 658;
    negado.ngOnChanges();
    expect(negado.erro).toContain('permissão');
    expect(negado.eventos).toEqual([]);
    const fora = new HistoricoContratoComponent({ listar: () => throwError(() => ({ status: 500 })) } as any, ref);
    fora.idContrato = 658;
    fora.ngOnChanges();
    expect(fora.erro).toContain('Não foi possível');
  });

  it('sem contrato nao consulta', () => {
    let chamou = false;
    const component = new HistoricoContratoComponent({ listar: () => { chamou = true; return of([]); } } as any, ref);
    component.ngOnChanges();
    expect(chamou).toBeFalse();
  });
});
