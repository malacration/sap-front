import { OrdemProducao, dataDoServiceLayer, isoDataValida, somaDiasBr } from './ordem-producao';

describe('OrdemProducao', () => {

  it('validade = data de fabricacao + dias do cadastro, virando mes e ano', () => {
    expect(somaDiasBr('2026-10-27T00:00:00Z', 90)).toBe('25/01/2027')
    expect(somaDiasBr('2026-10-27', 365)).toBe('27/10/2027')
    expect(somaDiasBr('2026-10-27', null)).toBe('')
  })

  it('ordem de embalagem (PAC): sacos previstos, peso do saco, sacaria e tamanho', () => {
    const ordem = OrdemProducao.from({
      ItemNo: 'PAC0000167', ProductDescription: 'OX AVANCE 40KG', PlannedQuantity: 360, StartDate: '2026-10-27',
      Produto: { ValidadeDias: 90, PesoSaco: 40 },
      ProductionOrderLines: [
        { ItemNo: 'PDC0000066', ItemName: 'OX AVANCE', PlannedQuantity: 14400 },
        { ItemNo: 'EMB0000009', ItemName: 'SACARIA POWER 60x90', PlannedQuantity: 360 },
      ],
    })

    expect(ordem.produtoComCodigo).toBe('PAC0000167 - OX AVANCE 40KG')
    expect(ordem.ensacado).toBeTrue()
    expect(ordem.sacosPrevistos).toBe(360)
    expect(ordem.pesoSaco).toBe(40)
    expect(ordem.sacaria.ItemName).toBe('SACARIA POWER 60x90')
    expect(ordem.tamanhoSacaria).toBe('60x90')
    expect(ordem.validade).toBe('25/01/2027')
  })

  it('quantidades da listagem saem no formato brasileiro e zero fica em branco', () => {
    const ordem = OrdemProducao.from({ PlannedQuantity: 15167.5, CompletedQuantity: 69.899, RejectedQuantity: 0 })

    expect(ordem.planejado).toBe('15.167,5')
    expect(ordem.concluido).toBe('69,899')
    expect(ordem.rejeitado).toBe('')
  })

  it('ordem de producao a granel (PDC) nao inventa sacos nem peso do saco', () => {
    const ordem = OrdemProducao.from({ ItemNo: 'PDC0000002', PlannedQuantity: 3013.5, Produto: { PesoSaco: 1 } })

    expect(ordem.ensacado).toBeFalse()
    expect(ordem.sacosPrevistos).toBeNull()
    expect(ordem.pesoSaco).toBeNull()
    expect(ordem.tamanhoSacaria).toBe('')
  })

  it('validade digitada na ordem vale mais que a calculada; sem ela, cai na calculada', () => {
    const base = { StartDate: '2026-10-27T00:00:00Z', Produto: { ValidadeDias: 90 } }

    expect(OrdemProducao.from({ ...base, U_validade_producao: '2027-03-27T00:00:00Z' }).validade).toBe('27/03/2027')
    expect(OrdemProducao.from({ ...base, U_validade_producao: '2027-03-27' }).validade).toBe('27/03/2027')
    expect(OrdemProducao.from({ ...base, U_validade_producao: null }).validade).toBe('25/01/2027')
    expect(OrdemProducao.from({ ...base, U_validade_producao: '2027-03-27' }).validadeCalculada).toBe('25/01/2027')
  })

  it('data do Service Layer: so AAAA-MM-DD ou AAAA-MM-DDThh:mm:ss[Z], e que exista no calendario', () => {
    expect(dataDoServiceLayer('2027-03-27')).toBe('2027-03-27')
    expect(dataDoServiceLayer('2027-03-27T00:00:00Z')).toBe('2027-03-27')
    expect(dataDoServiceLayer('2027-03-27T00:00:00.000-03:00')).toBe('2027-03-27')
    expect(dataDoServiceLayer('2028-02-29')).toBe('2028-02-29')
    for (const invalida of ['2027-03-27Tgarbage', '2027-03-27T', '2027-03-27 lixo', '2027-02-31', '2027-02-29',
      '2027-13-01', '2027-00-10', '27/03/2027', '2027-3-27', '', null, undefined])
      expect(dataDoServiceLayer(invalida)).withContext(String(invalida)).toBeNull()

    // o timestamp inteiro e validado: hora 00-23, minuto/segundo 00-59, fuso Z ou +-hh:mm (hh 00-14, mm 00-59)
    for (const valida of ['2027-03-27T23:59:59Z', '2027-03-27T00:00:00', '2027-03-27T12:30:45.123456Z',
      '2027-03-27T00:00:00+14:00', '2027-03-27T00:00:00-14:59', '2027-03-27T00:00:00+00:00'])
      expect(dataDoServiceLayer(valida)).withContext(valida).toBe('2027-03-27')
    for (const invalida of ['2027-03-27T99:99:99+99:99', '2027-03-27T24:00:00Z', '2027-03-27T23:60:00Z',
      '2027-03-27T23:59:60Z', '2027-03-27T00:00:00+15:00', '2027-03-27T00:00:00-03:60', '2027-03-27T00:00:00+99:99',
      '2027-03-27T00:00:00-0300', '2027-03-27T00:00:00+03', '2027-03-27T00:00:00.Z', '2027-03-27T0:00:00Z',
      '2027-03-27T00:00Z', '2027-03-27T00:00:00z', '2027-03-27T00:00:00ZZ'])
      expect(dataDoServiceLayer(invalida)).withContext(invalida).toBeNull()

    expect(isoDataValida('2027-02-28')).toBeTrue()
    expect(isoDataValida('2027-02-31')).toBeFalse()
    expect(isoDataValida('2027-04-31')).toBeFalse()
    expect(isoDataValida('2027-03-27T00:00:00Z')).toBeFalse()
  })

  it('validade gravada que nao e data de verdade nao vai para o papel: cai na calculada', () => {
    const base = { StartDate: '2026-10-27T00:00:00Z', Produto: { ValidadeDias: 90 } }

    for (const invalida of ['2027-02-31', '2027-03-27Tgarbage', '31/02/2027', 'amanha', '2027-03-27T99:99:99+99:99',
      '2027-03-27T24:00:00Z', '2027-03-27T00:00:00+15:00'])
      expect(OrdemProducao.from({ ...base, U_validade_producao: invalida }).validade).withContext(invalida).toBe('25/01/2027')
  })

  it('copia com o lote e a validade digitados, sem mexer na original', () => {
    const ordem = OrdemProducao.from({ ItemNo: 'PDC*40', StartDate: '2026-11-27', U_lote_producao: 'VELHO',
      Produto: { ValidadeDias: 100 }, ProductionOrderLines: [{ ItemNo: 'INS*1', ItemType: 'pit_Item' }] })

    const copia = ordem.comLoteValidade('007654', '2027-03-27')

    expect(copia.U_lote_producao).toBe('007654')
    expect(copia.validade).toBe('27/03/2027')
    expect(copia.materiasPrimas.length).toBe(1)
    expect(copia.produto).toBe('PDC*40')
    expect(ordem.U_lote_producao).toBe('VELHO')
    // sem validade digitada volta a calculada (27/11/2026 + 100 dias)
    expect(ordem.comLoteValidade('', '').validade).toBe('07/03/2027')
    expect(ordem.comLoteValidade('', '').U_lote_producao).toBeNull()
  })
})
