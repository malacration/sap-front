import { NO_ERRORS_SCHEMA } from '@angular/core';
import { Location } from '@angular/common';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router } from '@angular/router';
import { BsDatepickerModule } from 'ngx-bootstrap/datepicker';
import { Subject, of } from 'rxjs';
import { CampoDataComponent, DataInvalida } from '../../../../shared/components/campo-data/campo-data.component';
import { OrdemProducaoService } from '../../_services/ordem-producao.service';
import { OrdemProducaoPdfService } from '../../_services/ordem-producao-pdf.service';
import { OrdemProducao } from '../../_model/ordem-producao';
import { OrdemProducaoDetalheComponent, validadeDoServidor, validadeInvalida } from './ordem-producao-detalhe.component';

describe('validade da ordem: servidor x digitado', () => {
  it('so o valor do servidor tem o formato do SAP normalizado', () => {
    expect(validadeDoServidor('2027-03-27T00:00:00Z')).toBe('2027-03-27')
    expect(validadeDoServidor('2027-03-27')).toBe('2027-03-27')
    expect(validadeDoServidor(null)).toBe('')
    expect(validadeDoServidor('2027-03-27Tlixo')).toBe('')
    expect(validadeDoServidor('2027-02-31')).toBe('')
    expect(validadeDoServidor('2027-03-27T99:99:99+99:99')).toBe('')
    expect(validadeDoServidor('2027-03-27T00:00:00+15:00')).toBe('')
  })

  it('valor do campo: so vazio ou AAAA-MM-DD exato e existente, nada e cortado para virar data', () => {
    expect(validadeInvalida(null)).toBeNull()
    expect(validadeInvalida('')).toBeNull()
    expect(validadeInvalida('2027-03-27')).toBeNull()
    expect(validadeInvalida('2028-02-29')).toBeNull()
    for (const invalido of ['2027-03-27Tgarbage', '2027-03-27T00:00:00Z', '2027-02-31', '2027-02-29', '2027-04-31',
      '0202-03-27', '3000-01-01', '31/02/2027', ' 2027-03-27'])
      expect(validadeInvalida(invalido)).withContext(invalido).toBe('Data de validade inválida. Use DD/MM/AAAA.')
    expect(validadeInvalida(new DataInvalida('2027-03-27'))).toBe('Data de validade inválida. Use DD/MM/AAAA.')
  })
})

describe('OrdemProducaoDetalheComponent (lote e validade)', () => {
  let service : any
  let pdf : any
  let respostas : Array<Subject<any>>
  let componente : OrdemProducaoDetalheComponent

  beforeEach(() => {
    respostas = []
    service = {
      detalhe: jasmine.createSpy('detalhe').and.returnValue(of(OrdemProducao.from({
        AbsoluteEntry: 39140, DocumentNumber: 14835, ItemNo: 'PDC*40', StartDate: '2026-11-27',
        U_lote_producao: 'VELHO', Produto: { ValidadeDias: 100 },
      }))),
      atualizarLoteValidade: jasmine.createSpy('atualizarLoteValidade').and.callFake(() => {
        const resposta = new Subject<any>()
        respostas.push(resposta)
        return resposta
      }),
    }
    pdf = jasmine.createSpyObj('pdf', ['ordemProducao', 'ordemEmbalagem', 'abrir'])
    const rota : any = { snapshot: { paramMap: { get: () => '39140' } } }
    componente = new OrdemProducaoDetalheComponent(rota, null, null, service, pdf)
    componente.ngOnInit()
  })

  it('digitar o lote salva so ele, depois da pausa', fakeAsync(() => {
    componente.lote.mudou('007654')
    tick(799)
    expect(service.atualizarLoteValidade).not.toHaveBeenCalled()

    tick(1)
    expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_lote_producao: '007654' })
    respostas[0].next(OrdemProducao.from({ U_lote_producao: '007654' }))
    respostas[0].complete()
    expect(componente.ordem.U_lote_producao).toBe('007654')
    expect(componente.lote.estado).toBe('salvo')
    tick(2500)
  }))

  it('limpar a validade manda null para o SAP', fakeAsync(() => {
    componente.validade.mudou('2027-03-27')
    componente.validade.sair()
    respostas[0].next(OrdemProducao.from({ U_validade_producao: '2027-03-27T00:00:00Z' }))
    respostas[0].complete()
    componente.validade.mudou(null)
    componente.validade.sair()

    expect(service.atualizarLoteValidade.calls.argsFor(1)).toEqual([39140, { U_validade_producao: null }])
    tick(2500)
  }))

  it('PDF clicado antes do autosave sai com o digitado e dispara a gravacao na hora', fakeAsync(() => {
    componente.lote.mudou('007654')
    componente.validade.mudou('2027-03-27')

    componente.pdfOrdemProducao()

    const impressa : OrdemProducao = pdf.ordemProducao.calls.mostRecent().args[0][0]
    expect(impressa.U_lote_producao).toBe('007654')
    expect(impressa.validade).toBe('27/03/2027')
    expect(service.atualizarLoteValidade.calls.allArgs()).toEqual([
      [39140, { U_lote_producao: '007654' }],
      [39140, { U_validade_producao: '2027-03-27' }],
    ])
    // a ordem da tela so muda quando o SAP confirmar
    expect(componente.ordem.U_lote_producao).toBe('VELHO')
    tick(1000)
    expect(service.atualizarLoteValidade).toHaveBeenCalledTimes(2)
  }))

  it('PDF com validade invalida digitada usa a gravada (ou a calculada)', fakeAsync(() => {
    componente.validade.mudou('0202-03-27')

    componente.pdfOrdemEmbalagem()

    const impressa : OrdemProducao = pdf.ordemEmbalagem.calls.mostRecent().args[0][0]
    expect(impressa.validade).toBe('07/03/2027')
    expect(componente.validade.erro).toBe('Data de validade inválida. Use DD/MM/AAAA.')
    expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
  }))

  for (const invalido of ['2027-03-27Tgarbage', '2027-02-31', new DataInvalida('31/02/2027'), new DataInvalida('2027-03-27')]) {
    it(`validade ${JSON.stringify(invalido)} nao vai para o SAP nem para o PDF`, fakeAsync(() => {
      componente.validade.mudou(invalido)
      tick(800)
      componente.validade.sair()
      componente.pdfOrdemProducao()

      expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
      expect(componente.validade.erro).toBe('Data de validade inválida. Use DD/MM/AAAA.')
      expect(componente.validade.valor).toBe(invalido)
      const impressa : OrdemProducao = pdf.ordemProducao.calls.mostRecent().args[0][0]
      expect(impressa.U_validade_producao).toBeNull()
      expect(impressa.validade).toBe('07/03/2027')
    }))
  }

  it('sair da tela grava o que estava esperando a pausa', fakeAsync(() => {
    componente.lote.mudou('L1')
    componente.ngOnDestroy()

    expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_lote_producao: 'L1' })
    tick(1000)
    expect(service.atualizarLoteValidade).toHaveBeenCalledTimes(1)
  }))
})

// Integracao com o campo de data de verdade (app-campo-data + bsDatepicker) e eventos nativos do navegador.
describe('OrdemProducaoDetalheComponent (validade digitada no campo de data)', () => {
  let respostas : Array<Subject<any>>
  let service : any

  beforeEach(async () => {
    respostas = []
    service = {
      detalhe: jasmine.createSpy('detalhe').and.returnValue(of(OrdemProducao.from({
        AbsoluteEntry: 39140, DocumentNumber: 14835, ItemNo: 'PDC*40', StartDate: '2026-11-27',
        U_validade_producao: '2027-03-27T00:00:00Z', Produto: { ValidadeDias: 100 }, ProductionOrderLines: [],
      }))),
      atualizarLoteValidade: jasmine.createSpy('atualizarLoteValidade').and.callFake(() => {
        const resposta = new Subject<any>()
        respostas.push(resposta)
        return resposta
      }),
    }
    await TestBed.configureTestingModule({
      declarations: [OrdemProducaoDetalheComponent, CampoDataComponent],
      imports: [FormsModule, NoopAnimationsModule, BsDatepickerModule],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '39140' } } } },
        { provide: Router, useValue: {} },
        { provide: Location, useValue: {} },
        { provide: OrdemProducaoService, useValue: service },
        { provide: OrdemProducaoPdfService, useValue: jasmine.createSpyObj('pdf', ['ordemProducao', 'ordemEmbalagem', 'abrir']) },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents()
  })

  function criar() {
    const fixture = TestBed.createComponent(OrdemProducaoDetalheComponent)
    fixture.detectChanges()
    tick()
    fixture.detectChanges()
    tick()
    const input = fixture.nativeElement.querySelector('#validadeProducao') as HTMLInputElement
    return { fixture, componente: fixture.componentInstance, input }
  }

  // Como o navegador: cada tecla dispara input; ao confirmar (Enter/sair) dispara change; ao sair, blur e focusout.
  function digitar(fixture : ComponentFixture<any>, input : HTMLInputElement, texto : string) {
    input.value = texto
    input.dispatchEvent(new Event('input', { bubbles: true }))
    fixture.detectChanges()
  }

  function sair(fixture : ComponentFixture<any>, input : HTMLInputElement) {
    input.dispatchEvent(new Event('change', { bubbles: true }))
    input.dispatchEvent(new FocusEvent('blur'))
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    fixture.detectChanges()
    tick()
    fixture.detectChanges()
  }

  function erroNaTela(fixture : ComponentFixture<any>) : string {
    return (fixture.nativeElement.querySelector('small.text-danger') as HTMLElement)?.textContent?.trim()
  }

  function pdfImpresso(fixture : ComponentFixture<any>, botao : 'pdfOrdemProducao' | 'pdfOrdemEmbalagem' = 'pdfOrdemProducao') : OrdemProducao {
    const pdf : any = TestBed.inject(OrdemProducaoPdfService)
    fixture.componentInstance[botao]()
    const metodo = botao == 'pdfOrdemProducao' ? pdf.ordemProducao : pdf.ordemEmbalagem
    return metodo.calls.mostRecent().args[0][0]
  }

  for (const texto of ['27/03/20', '27/03', '31/02/2027', '29/02/2027', '2/3/2027', 'amanha',
    '2027-03-27Tgarbage', '2027-03-27T00:00:00Z', '2027-02-31', '2027-03-28']) {
    it(`texto invalido ou pela metade ("${texto}") nao apaga a validade gravada: fica no campo com erro`, fakeAsync(() => {
      const { fixture, componente, input } = criar()
      expect(input.value).toBe('27/03/2027')

      digitar(fixture, input, texto)
      tick(800)
      fixture.detectChanges()
      sair(fixture, input)
      tick(1000)

      expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
      expect(input.value).toBe(texto)
      expect(componente.validade.estado).toBe('erro')
      expect(erroNaTela(fixture)).toBe('Data de validade inválida. Use DD/MM/AAAA.')
      expect(input.classList).toContain('is-invalid')
      expect(componente.ordem.U_validade_producao).toBe('2027-03-27T00:00:00Z')

      // o PDF sai com a validade gravada, nunca com o texto invalido (nem "consertado")
      const impressa = pdfImpresso(fixture)
      expect(impressa.U_validade_producao).toBe('2027-03-27T00:00:00Z')
      expect(impressa.validade).toBe('27/03/2027')
      expect(pdfImpresso(fixture, 'pdfOrdemEmbalagem').validade).toBe('27/03/2027')
      expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
      expect(input.value).toBe(texto)

      // corrigindo para uma data valida, grava (com a pausa, sem precisar sair do campo)
      digitar(fixture, input, '28/03/2027')
      tick(800)
      expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_validade_producao: '2027-03-28' })
      respostas[0].next(OrdemProducao.from({ U_validade_producao: '2027-03-28T00:00:00Z' }))
      respostas[0].complete()
      fixture.detectChanges()
      expect(erroNaTela(fixture)).toBeUndefined()
      expect(input.value).toBe('28/03/2027')
      tick(2500)
      fixture.destroy()
    }))
  }

  for (const corrompida of ['2027-03-27T99:99:99+99:99', '2027-03-27T24:00:00Z', '2027-03-27T23:60:00Z',
    '2027-03-27T00:00:00+15:00', '2027-03-27T00:00:00-03:60']) {
    it(`validade do servidor com hora ou fuso invalido ("${corrompida}") nao vira data gravada nem vai para o PDF`, fakeAsync(() => {
      service.detalhe.and.returnValue(of(OrdemProducao.from({
        AbsoluteEntry: 39140, DocumentNumber: 14835, ItemNo: 'PDC*40', StartDate: '2026-11-27',
        U_validade_producao: corrompida, Produto: { ValidadeDias: 100 }, ProductionOrderLines: [],
      })))
      const { fixture, componente, input } = criar()

      // o campo nao trata o valor corrompido como data gravada: fica vazio (sem erro, nada a gravar)
      expect(input.value).toBe('')
      expect(componente.validade.valor).toBe('')
      expect(erroNaTela(fixture)).toBeUndefined()

      // o PDF sai com a validade calculada, nunca com 27/03/2027
      const impressa = pdfImpresso(fixture)
      expect(impressa.validade).toBe('07/03/2027')
      expect(pdfImpresso(fixture, 'pdfOrdemEmbalagem').validade).toBe('07/03/2027')
      expect(componente.ordem.validade).toBe('07/03/2027')
      tick(1000)
      expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
      fixture.destroy()
    }))
  }

  it('data inexistente depois de uma gravada: o PDF usa a ultima valida que o SAP confirmou', fakeAsync(() => {
    const { fixture, input } = criar()
    digitar(fixture, input, '15/04/2027')
    tick(800)
    respostas[0].next(OrdemProducao.from({ U_validade_producao: '2027-04-15T00:00:00Z' }))
    respostas[0].complete()
    tick(2500)

    digitar(fixture, input, '2027-02-31')
    sair(fixture, input)
    tick(1000)

    expect(service.atualizarLoteValidade).toHaveBeenCalledTimes(1)
    expect(pdfImpresso(fixture).validade).toBe('15/04/2027')
    expect(service.atualizarLoteValidade).toHaveBeenCalledTimes(1)
    fixture.destroy()
  }))

  it('sem validade gravada e texto inexistente digitado: o PDF usa a calculada', fakeAsync(() => {
    service.detalhe.and.returnValue(of(OrdemProducao.from({
      AbsoluteEntry: 39140, DocumentNumber: 14835, ItemNo: 'PDC*40', StartDate: '2026-11-27',
      U_validade_producao: null, Produto: { ValidadeDias: 100 }, ProductionOrderLines: [],
    })))
    const { fixture, input } = criar()
    for (const texto of ['31/02/2027', '2027-03-27Tgarbage']) {
      digitar(fixture, input, texto)
      tick(800)
      sair(fixture, input)
      const impressa = pdfImpresso(fixture)
      expect(impressa.U_validade_producao).toBeNull()
      expect(impressa.validade).toBe('07/03/2027')
    }
    tick(1000)
    expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
    fixture.destroy()
  }))

  it('data valida digitada grava depois da pausa, sem esperar o change', fakeAsync(() => {
    const { fixture, input } = criar()
    digitar(fixture, input, '15/04/2027')
    tick(799)
    expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
    tick(1)
    expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_validade_producao: '2027-04-15' })
    respostas[0].next(OrdemProducao.from({ U_validade_producao: '2027-04-15' }))
    respostas[0].complete()

    // o change/blur depois nao grava de novo
    sair(fixture, input)
    tick(1000)
    expect(service.atualizarLoteValidade).toHaveBeenCalledTimes(1)
    expect(input.value).toBe('15/04/2027')
    tick(2500)
    fixture.destroy()
  }))

  it('apagar o texto e sair limpa de proposito: manda null', fakeAsync(() => {
    const { fixture, input } = criar()
    digitar(fixture, input, '')
    sair(fixture, input)

    expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_validade_producao: null })
    respostas[0].next(OrdemProducao.from({ U_validade_producao: null }))
    respostas[0].complete()
    tick(2500)
    fixture.destroy()
  }))

  it('botao limpar do campo manda null', fakeAsync(() => {
    const { fixture, input } = criar()
    const limpar = fixture.nativeElement.querySelector('button[aria-label="Limpar data"]') as HTMLButtonElement
    limpar.click()
    fixture.detectChanges()
    tick(800)

    expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_validade_producao: null })
    expect(input.value).toBe('')
    respostas[0].next(OrdemProducao.from({ U_validade_producao: null }))
    respostas[0].complete()
    tick(2500)
    fixture.destroy()
  }))

  it('texto invalido e a tela fechada: nada vai para o SAP', fakeAsync(() => {
    const { fixture, input } = criar()
    digitar(fixture, input, '27/03/20')
    fixture.destroy()
    tick(1000)
    expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
  }))
})
