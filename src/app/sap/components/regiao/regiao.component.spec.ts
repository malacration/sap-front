import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { LocalidadeService } from '../../../modulos/sap-shared/_services/localidade.service';
import { RegiaoService } from '../../../modulos/sap-shared/_services/regiao.service';
import { campoMoeda, estabilizar } from '../../../shared/components/currency/campo-moeda.testing';
import { CurrencyInputComponent } from '../../../shared/components/currency/currency-input.component';
import { AlertService } from '../../../shared/service/alert.service';
import { Regiao } from '../../model/regiao/regiao';
import { BranchService } from '../../service/branch.service';
import { RegiaoComponent } from './regiao.component';

describe('RegiaoComponent - campos de valor', () => {
  const montar = async (code: string | null) => {
    const faixa = { Code: 'N', LineId: 1, U_QtdeAte: 10, U_ValorKm: 4.5 };
    const regiao = Object.assign(new Regiao(), { Code: 'N', Name: 'Norte', U_CustoTransporte: 12.5, AR_REGIAO_FAIXACollection: [faixa] });
    const service = jasmine.createSpyObj('RegiaoService', { get: of(regiao), getPage: of({ content: [] }), criar: NEVER, update: NEVER, atualizaFaixa: NEVER });
    const alerta = jasmine.createSpyObj('AlertService', ['info', 'error']);
    TestBed.configureTestingModule({ declarations: [RegiaoComponent, CurrencyInputComponent], imports: [FormsModule], schemas: [NO_ERRORS_SCHEMA],
      providers: [{ provide: RegiaoService, useValue: service }, { provide: BranchService, useValue: { get: () => of([]) } }, { provide: AlertService, useValue: alerta },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap(code ? { code } : {})) } }, ...[LocalidadeService, Router].map(provide => ({ provide, useValue: {} }))] });
    const f = TestBed.createComponent(RegiaoComponent), c = f.componentInstance;
    c.modalEditarRegiao = { openModal: () => undefined } as any; await estabilizar(f);
    return { f, c, service, alerta, faixa };
  };

  it('nova região: salva o custo que aparece no campo', async () => {
    const { f, c, service } = await montar(null); c.abrirNovaRegiao(); await estabilizar(f);
    const campo = campoMoeda(f, '[name=novoCustoTransporte]');
    campo.digitar('1250'); campo.entrarESair(); expect(campo.texto()).toBe('R$ 12,50');
    c.salvarNovaRegiao(); expect(service.criar.calls.mostRecent().args[0].U_CustoTransporte).toBe(12.5);
    campo.digitar(''); expect(campo.texto()).toBe('0,00');
    c.salvarNovaRegiao(); expect(service.criar.calls.mostRecent().args[0].U_CustoTransporte).toBe(0);
  });

  it('editar região: passar pelo campo não muda o custo; esvaziar grava zero', async () => {
    const { f, c, service } = await montar('N'); c.abreModalEditarRegiao(); await estabilizar(f);
    const campo = campoMoeda(f, '[name=custoTransporteEditarRegiao]'), enviado = () => { c.salvarCadastroRegiao(); return service.update.calls.mostRecent().args[1].U_CustoTransporte; };
    campo.entrarESair(); expect(campo.texto()).toBe('R$ 12,50'); expect(enviado()).toBe(12.5);
    campo.digitar(''); expect(campo.texto()).toBe('0,00'); expect(enviado()).toBe(0);
  });

  it('editar faixa: passar pelo campo não muda o valor; esvaziar pede o valor e não grava', async () => {
    const { f, c, service, alerta, faixa } = await montar('N'); c.editaFaixa(faixa); await estabilizar(f);
    const campo = campoMoeda(f, 'app-currency-input:not([name])');
    campo.entrarESair(); expect(campo.texto()).toBe('R$ 4,50');
    c.salvarFaixa(); expect(service.atualizaFaixa).toHaveBeenCalledOnceWith('N', 1, 10, 4.5);
    campo.digitar(''); expect(campo.texto()).toBe('0,00');
    c.salvarFaixa(); expect(service.atualizaFaixa).toHaveBeenCalledTimes(1); expect(alerta.info).toHaveBeenCalledTimes(1);
  });
});
