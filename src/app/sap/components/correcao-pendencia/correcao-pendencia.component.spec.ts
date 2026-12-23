import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { of, Subject, throwError } from 'rxjs';
import { CorrecaoPendenciaComponent } from './correcao-pendencia.component';
import { CorrecaoPendencia, CorrecaoPendenciaService, PreviaCorrecoes, SituacaoCorrecao } from '../../service/correcao-pendencia.service';
import { AlertService } from '../../../shared/service/alert.service';

describe('CorrecaoPendenciaComponent', () => {
  let service: jasmine.SpyObj<CorrecaoPendenciaService>;
  let alert: jasmine.SpyObj<AlertService>;
  let component: CorrecaoPendenciaComponent;
  const item = (id: string, situacao: SituacaoCorrecao = 'PRONTA'): CorrecaoPendencia => ({
    id, classe: 'X', titulo: 'Nota devolvida', contrato: 131, documento: 'NF ' + id, valor: 10, situacao,
    passos: ['Cancelar a apropriação', 'Lançar VFDV'], divergencias: [], observacao: null, aguarda: [] });
  const previa = (itens: CorrecaoPendencia[], extra = {}) => of({ habilitada: true, data: '2026-12-22', impedimento: null, itens, ...extra });
  const operacao = (situacao: string, extra = {}) => ({ id: 'x', tipo: 'CORRECAO_PENDENCIA', contrato: 131, situacao, usuario: 'u',
    mensagem: null, documentos: [], ...extra }) as any;

  beforeEach(() => {
    service = jasmine.createSpyObj('CorrecaoPendenciaService', ['previa', 'aplicar', 'aguardar']);
    alert = jasmine.createSpyObj('AlertService', ['confirm', 'fechar']);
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
    expect(component.resultados['A']).toEqual({ ok: true, incerto: false, mensagem: 'Correção aplicada.', avisos: [], documentos: ['Lançamento 99'] });
    expect(component.ocupado).toBeFalse();
  });

  it('cancelar a confirmação não envia nada', async () => {
    alert.confirm.and.resolveTo({ isConfirmed: false } as any);
    await component.verificar();
    await component.aplicar(component.previa.itens[0]);
    expect(service.aplicar).not.toHaveBeenCalled();
    expect(component.ocupado).toBeFalse();
  });

  it('sair da tela fecha o diálogo, e confirmar depois não envia', async () => {
    let responder: (r: any) => void;
    alert.confirm.and.returnValue(new Promise(r => responder = r));
    await component.verificar();
    const aplicacao = component.aplicar(component.previa.itens[0]);
    component.ngOnDestroy();
    expect(alert.fechar).toHaveBeenCalledTimes(1);
    responder!({ isConfirmed: true }); await aplicacao;
    expect(service.aplicar).not.toHaveBeenCalled(); expect(service.previa).toHaveBeenCalledTimes(1);
  });

  it('sair durante a gravação não consulta de novo', async () => {
    const resposta = new Subject<any>(); service.aplicar.and.returnValue(resposta);
    await component.verificar();
    const aplicacao = component.aplicar(component.previa.itens[0]);
    await new Promise(r => setTimeout(r));
    expect(service.aplicar).toHaveBeenCalledTimes(1);
    component.ngOnDestroy(); await aplicacao;
    expect(alert.fechar).not.toHaveBeenCalled(); expect(service.previa).toHaveBeenCalledTimes(1);
  });

  it('aceitar correção feita à mão na lista de baixo atualiza esta, só se ela já foi pedida', async () => {
    TestBed.configureTestingModule({
      declarations: [CorrecaoPendenciaComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: CorrecaoPendenciaService, useValue: service }, { provide: AlertService, useValue: alert }] });
    const fixture = TestBed.createComponent(CorrecaoPendenciaComponent);
    component = fixture.componentInstance; fixture.detectChanges();
    const aceitou = async () => {
      fixture.debugElement.query(By.css('app-contratos-excluidos')).triggerEventHandler('aceitou'); await fixture.whenStable(); };
    await aceitou(); expect(service.previa).not.toHaveBeenCalled();
    await component.verificar(); expect(component.pendentes).toBe(3);
    service.previa.and.returnValue(previa([item('A'), item('B', 'APLICADA'), item('C', 'INCOMPLETA'), item('D', 'APLICADA')]));
    await aceitou();
    expect(component.pendentes).toBe(2); expect(component.visiveis.map(i => i.id)).toEqual(['A', 'C']);
  });

  it('com uma consulta em andamento, vale a feita depois de aceitar, chegue em que ordem chegar', async () => {
    const [antes, depois] = [new Subject<PreviaCorrecoes>(), new Subject<PreviaCorrecoes>()];
    const lista = (it: CorrecaoPendencia) => ({ habilitada: true, data: '2026-12-22', impedimento: null, itens: [it] });
    service.previa.and.returnValues(antes, depois);
    const consulta = component.verificar(); const atualizacao = component.atualizarLista();
    depois.next(lista(item('B', 'APLICADA'))); await atualizacao;
    expect(component.carregando).toBeFalse();
    antes.next(lista(item('B', 'DIVERGENTE'))); await consulta;
    expect(component.previa.itens[0].situacao).toBe('APLICADA'); expect(component.carregando).toBeFalse();
  });

  it('erro da operação e resposta perdida não viram sucesso', async () => {
    await component.verificar();
    service.aguardar.and.returnValue(of(operacao('ERRO', { mensagem: 'O SAP mudou' })));
    await component.aplicar(component.previa.itens[0]);
    expect(component.resultados['A'].ok).toBeFalse();
    expect(component.resultados['A'].mensagem).toBe('O SAP mudou');
    expect(component.resultados['A'].incerto).toBeFalse();
    for (const extra of [{ codigo: 'RESULTADO_DESCONHECIDO', mensagem: 'Falhou (java.net.X)' }, { mensagem: 'Resultado desconhecido (java.net.X).' }]) {
      service.aguardar.and.returnValue(of(operacao('ERRO', extra)));
      await component.aplicar(component.previa.itens[0]);
      expect(component.resultados['A'].incerto).toBeTrue();
      expect(component.resultados['A'].mensagem).toBe('Não foi possível confirmar se a correção foi gravada. Confira a situação na lista antes de aplicar de novo.');
    }
    service.aplicar.and.returnValue(throwError(() => ({ status: 0 })));
    await component.aplicar(component.previa.itens[0]);
    expect(component.resultados['A'].mensagem).toContain('pode ter sido gravada'); expect(component.resultados['A'].incerto).toBeTrue();
  });

  it('só o 4xx do envio é recusa; 5xx com mensagem ou erro ao acompanhar é incerto', async () => {
    await component.verificar();
    const aplicar = async () => { await component.aplicar(component.previa.itens[0]); return component.resultados['A']; };
    for (const error of [{ mensagem: 'Contrato ocupado' }, { message: 'Contrato ocupado' }]) {
      service.aplicar.and.returnValue(throwError(() => ({ status: 409, error })));
      expect(await aplicar()).toEqual(jasmine.objectContaining({ incerto: false, mensagem: 'Contrato ocupado' }));
    }
    for (const status of [500, 502, 503]) {
      service.aplicar.and.returnValue(throwError(() => ({ status, error: { mensagem: 'Falhou (java.net.X)' } })));
      const r = await aplicar();
      expect(r.incerto).toBeTrue(); expect(r.mensagem).toContain('pode ter sido gravada');
    }
    service.aplicar.and.returnValue(of(operacao('EXECUTANDO')));
    service.aguardar.and.returnValue(throwError(() => ({ status: 404, error: { mensagem: 'Operação não encontrada' } })));
    const r = await aplicar();
    expect(r.incerto).toBeTrue(); expect(r.mensagem).toContain('pode ter sido gravada');
  });

  it('linha que depende de outra mostra o que aplicar antes e não tem botão', async () => {
    service.previa.and.returnValue(previa([item('A'), { ...item('B', 'AGUARDANDO'), aguarda: ['C3-61846', 'C2-65175'] }]));
    await TestBed.configureTestingModule({
      declarations: [CorrecaoPendenciaComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: CorrecaoPendenciaService, useValue: service }, { provide: AlertService, useValue: alert }],
    }).compileComponents();
    const fixture = TestBed.createComponent(CorrecaoPendenciaComponent);
    component = fixture.componentInstance;
    await component.verificar();
    fixture.detectChanges();
    const [pronta, aguardando] = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('tbody tr'));
    expect(pronta.querySelector('button')).not.toBeNull();
    expect(aguardando.querySelector('button')).toBeNull();
    expect(aguardando.textContent).toContain('Aguardando outras correções do contrato');
    expect(aguardando.textContent).toContain('Aplique antes: C3-61846, C2-65175');
    expect(component.quantidade('AGUARDANDO')).toBe(1);
    await component.aplicar(component.previa.itens[1]);
    expect(service.aplicar).not.toHaveBeenCalled();
  });

  it('abre nas pendentes, mantém à vista a que acabou de ser aplicada e deixa a resolvida por último em Todas', async () => {
    service.previa.and.returnValue(previa([item('D', 'APLICADA'), item('A'), item('B', 'DIVERGENTE')]));
    await component.verificar();
    expect(component.visiveis.map(i => i.id)).toEqual(['A', 'B']); expect(component.pendentes).toBe(2);
    service.previa.and.returnValue(previa([item('D', 'APLICADA'), item('A', 'APLICADA'), item('B', 'DIVERGENTE')]));
    await component.aplicar(component.previa.itens[1]);
    expect(component.visiveis.map(i => i.id)).toEqual(['B', 'A']); expect(component.resultados['A'].ok).toBeTrue();
    await component.verificar();
    expect(component.visiveis.map(i => i.id)).toEqual(['B']);
    component.situacao = '';
    expect(component.visiveis.map(i => i.id)).toEqual(['B', 'D', 'A']);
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
