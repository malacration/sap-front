import { of, throwError } from 'rxjs';
import { CorrecaoPendenciaComponent } from './correcao-pendencia.component';
import { CorrecaoPendencia, CorrecaoPendenciaService, SituacaoCorrecao } from '../../service/correcao-pendencia.service';
import { AlertService } from '../../../shared/service/alert.service';

describe('CorrecaoPendenciaComponent', () => {
  let service: jasmine.SpyObj<CorrecaoPendenciaService>;
  let alert: jasmine.SpyObj<AlertService>;
  let component: CorrecaoPendenciaComponent;
  const item = (id: string, situacao: SituacaoCorrecao = 'PRONTA'): CorrecaoPendencia => ({
    id, classe: 'X', titulo: 'Nota devolvida', contrato: 131, documento: 'NF ' + id, valor: 10, situacao,
    passos: ['Cancelar a apropriação', 'Lançar VFDV'], divergencias: [], observacao: null });
  const previa = (itens: CorrecaoPendencia[], extra = {}) => of({ habilitada: true, data: '2026-12-22', impedimento: null, itens, ...extra });
  const operacao = (situacao: string, extra = {}) => ({ id: 'x', tipo: 'CORRECAO_PENDENCIA', contrato: 131, situacao, usuario: 'u',
    mensagem: null, documentos: [], ...extra }) as any;

  beforeEach(() => {
    service = jasmine.createSpyObj('CorrecaoPendenciaService', ['previa', 'aplicar', 'aguardar']);
    alert = jasmine.createSpyObj('AlertService', ['confirm']);
    component = new CorrecaoPendenciaComponent(service, alert);
    service.previa.and.returnValue(previa([item('A'), item('B', 'DIVERGENTE'), item('C', 'INCOMPLETA'), item('D', 'APLICADA')]));
    service.aplicar.and.returnValue(of(operacao('EXECUTANDO')));
    service.aguardar.and.returnValue(of(operacao('CONCLUIDO', { documentos: [{ tipo: 'LANCAMENTO', docEntry: 99, docNum: 99 }] })));
    alert.confirm.and.resolveTo({ isConfirmed: true } as any);
  });

  it('só libera correção pronta ou incompleta', async () => {
    await component.verificar();
    expect(component.previa.itens.map(i => component.podeAplicar(i))).toEqual([true, false, true, false]);
    await component.aplicar(component.previa.itens[1]);
    expect(service.aplicar).not.toHaveBeenCalled();
  });

  it('desligada ou com impedimento só mostra a lista', async () => {
    service.previa.and.returnValue(previa([item('A')], { habilitada: false }));
    await component.verificar();
    expect(component.podeAplicar(component.previa.itens[0])).toBeFalse();
    service.previa.and.returnValue(previa([item('A')], { impedimento: 'Período fechado' }));
    await component.verificar();
    expect(component.podeAplicar(component.previa.itens[0])).toBeFalse();
  });

  it('confirma com os passos, aplica uma, aguarda e consulta o SAP de novo', async () => {
    await component.verificar();
    await component.aplicar(component.previa.itens[0]);
    expect(alert.confirm.calls.mostRecent().args[0]).toContain('• Lançar VFDV');
    expect(service.aplicar).toHaveBeenCalledOnceWith('A');
    expect(service.aguardar).toHaveBeenCalledOnceWith('A');
    expect(service.previa).toHaveBeenCalledTimes(2);
    expect(component.resultados['A']).toEqual({ ok: true, mensagem: 'Correção aplicada.', avisos: [], documentos: ['Lançamento 99'] });
    expect(component.ocupado).toBeFalse();
  });

  it('cancelar a confirmação não envia nada', async () => {
    alert.confirm.and.resolveTo({ isConfirmed: false } as any);
    await component.verificar();
    await component.aplicar(component.previa.itens[0]);
    expect(service.aplicar).not.toHaveBeenCalled();
    expect(component.ocupado).toBeFalse();
  });

  it('erro da operação e resposta perdida não viram sucesso', async () => {
    await component.verificar();
    service.aguardar.and.returnValue(of(operacao('ERRO', { mensagem: 'O SAP mudou' })));
    await component.aplicar(component.previa.itens[0]);
    expect(component.resultados['A'].ok).toBeFalse();
    expect(component.resultados['A'].mensagem).toBe('O SAP mudou');
    service.aplicar.and.returnValue(throwError(() => ({ status: 0 })));
    await component.aplicar(component.previa.itens[0]);
    expect(component.resultados['A'].mensagem).toContain('pode ter sido gravada');
  });

  it('filtra por texto e situação', async () => {
    await component.verificar();
    component.situacao = 'DIVERGENTE';
    expect(component.visiveis.map(i => i.id)).toEqual(['B']);
    component.situacao = '';
    component.filtro = 'nf c';
    expect(component.visiveis.map(i => i.id)).toEqual(['C']);
  });
});
