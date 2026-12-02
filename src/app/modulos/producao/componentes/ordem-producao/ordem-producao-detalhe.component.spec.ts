import { fakeAsync, tick } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { OrdemProducao } from '../../_model/ordem-producao';
import { OrdemProducaoDetalheComponent } from './ordem-producao-detalhe.component';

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
    expect(componente.validade.erro).toBe('Data de validade inválida.')
    expect(service.atualizarLoteValidade).not.toHaveBeenCalled()
  }))

  it('sair da tela grava o que estava esperando a pausa', fakeAsync(() => {
    componente.lote.mudou('L1')
    componente.ngOnDestroy()

    expect(service.atualizarLoteValidade).toHaveBeenCalledOnceWith(39140, { U_lote_producao: 'L1' })
    tick(1000)
    expect(service.atualizarLoteValidade).toHaveBeenCalledTimes(1)
  }))
})
