import { fakeAsync, tick } from '@angular/core/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { CampoAutosave, OpcoesAutosave } from './campo-autosave';

// Backend de mentira: cada chamada fica pendente ate o teste responder (ou falhar).
class Backend {
  chamadas : Array<{ valor : string, resposta : Subject<string> }> = []

  salvar = (valor : string) : Observable<string> => {
    const resposta = new Subject<string>()
    this.chamadas.push({ valor, resposta })
    return resposta
  }

  responder(i : number, gravado? : string) {
    const chamada = this.chamadas[i]
    chamada.resposta.next(gravado ?? chamada.valor)
    chamada.resposta.complete()
  }

  falhar(i : number, erro : any) {
    this.chamadas[i].resposta.error(erro)
  }

  get valores() : Array<string> {
    return this.chamadas.map(it => it.valor)
  }
}

describe('CampoAutosave', () => {
  let backend : Backend

  function campo(inicial = '', opcoes : Partial<OpcoesAutosave> = {}) {
    return new CampoAutosave(inicial, { salvar: backend.salvar, paraEnvio: it => (it ?? '').trim(), ...opcoes })
  }

  beforeEach(() => backend = new Backend())

  it('salva so depois da pausa na digitacao, com o ultimo valor', fakeAsync(() => {
    const lote = campo()
    lote.mudou('0')
    tick(500)
    lote.mudou('00')
    tick(500)
    lote.mudou('007654')
    tick(799)
    expect(backend.chamadas.length).toBe(0)

    tick(1)
    expect(backend.valores).toEqual(['007654'])
    expect(lote.salvando).toBeTrue()
    expect(lote.estado).toBe('salvando')

    backend.responder(0)
    expect(lote.salvando).toBeFalse()
    expect(lote.estado).toBe('salvo')
    tick(2500)
    expect(lote.estado).toBe('ocioso')
  }))

  it('ao sair do campo salva na hora, sem esperar a pausa', fakeAsync(() => {
    const lote = campo()
    lote.mudou('A1')
    lote.sair()

    expect(backend.valores).toEqual(['A1'])
    tick(1000)
    expect(backend.valores).toEqual(['A1'])
    backend.responder(0)
  }))

  it('valor igual ao ultimo salvo nao vai de novo (inclusive o inicial, e com espaco em volta)', fakeAsync(() => {
    const lote = campo('AVC1')
    lote.mudou(' AVC1 ')
    tick(800)
    lote.sair()
    expect(backend.chamadas.length).toBe(0)

    lote.mudou('AVC2')
    lote.sair()
    backend.responder(0)
    lote.sair()
    lote.mudou('AVC2')
    tick(800)
    expect(backend.valores).toEqual(['AVC2'])
  }))

  it('uma gravacao por vez: o digitado durante a requisicao vai depois dela, nunca em paralelo', fakeAsync(() => {
    const lote = campo()
    lote.mudou('A')
    lote.sair()
    lote.mudou('AB')
    lote.sair()
    lote.mudou('ABC')
    lote.sair()
    expect(backend.valores).toEqual(['A'])

    backend.responder(0)
    // a resposta velha nao apaga o que esta digitado
    expect(lote.valor).toBe('ABC')
    expect(backend.valores).toEqual(['A', 'ABC'])
    expect(lote.estado).toBe('salvando')

    backend.responder(1)
    expect(lote.estado).toBe('salvo')
    expect(lote.valor).toBe('ABC')
    tick(2500)
  }))

  it('resposta chegando enquanto ainda digita espera a pausa para gravar o novo valor', fakeAsync(() => {
    const lote = campo()
    lote.mudou('A')
    lote.sair()
    lote.mudou('AB')
    backend.responder(0)
    expect(backend.valores).toEqual(['A'])
    expect(lote.salvando).toBeFalse()

    tick(800)
    expect(backend.valores).toEqual(['A', 'AB'])
    backend.responder(1)
    tick(2500)
  }))

  it('erro mostra a mensagem do backend e mantem o valor digitado; sair de novo tenta de novo', fakeAsync(() => {
    const lote = campo('VELHO')
    lote.mudou('NOVO')
    lote.sair()
    backend.falhar(0, { status: 422, error: { mensagem: 'SAP: Document is already closed' } })

    expect(lote.estado).toBe('erro')
    expect(lote.erro).toBe('SAP: Document is already closed')
    expect(lote.valor).toBe('NOVO')
    expect(lote.salvando).toBeFalse()

    lote.sair()
    expect(backend.valores).toEqual(['NOVO', 'NOVO'])
    backend.responder(1)
    expect(lote.estado).toBe('salvo')
    expect(lote.erro).toBeNull()
    tick(2500)
  }))

  describe('erro de uma gravacao velha com valor mais novo na fila', () => {
    const erroSap = { status: 422, error: { mensagem: 'SAP: falhou' } }

    it('antes da espera do novo vencer: o novo sai quando a espera vencer', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.mudou('AB')
      tick(300)
      backend.falhar(0, erroSap)

      expect(lote.valor).toBe('AB')
      expect(lote.estado).toBe('erro')
      expect(lote.erro).toBe('SAP: falhou')
      expect(backend.valores).toEqual(['A'])

      tick(500)
      expect(backend.valores).toEqual(['A', 'AB'])
      backend.responder(1)
      expect(lote.estado).toBe('salvo')
      expect(lote.erro).toBeNull()
      tick(2500)
      expect(backend.valores).toEqual(['A', 'AB'])
    }))

    it('depois da espera do novo vencer: o novo sai assim que a velha falha', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.mudou('AB')
      tick(800)
      expect(backend.valores).toEqual(['A'])

      backend.falhar(0, erroSap)
      expect(backend.valores).toEqual(['A', 'AB'])
      expect(lote.estado).toBe('salvando')
      backend.responder(1)
      expect(lote.estado).toBe('salvo')
      tick(2500)
    }))

    it('saiu do campo durante a velha: o novo sai assim que a velha falha', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.mudou('AB')
      lote.sair()
      backend.falhar(0, erroSap)

      expect(backend.valores).toEqual(['A', 'AB'])
      backend.responder(1)
      tick(2500)
    }))

    it('saiu da tela durante a velha: o novo sai assim que a velha falha, sem deixar temporizador', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.mudou('AB')
      lote.destruir()
      expect(backend.valores).toEqual(['A'])

      backend.falhar(0, erroSap)
      expect(backend.valores).toEqual(['A', 'AB'])
      backend.responder(1)
      expect(lote.estado).toBe('salvo')
      // fakeAsync falha se sobrar temporizador (aviso de salvo) depois da tela fechada
    }))

    it('o valor que falhou nao e reenviado sozinho', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.sair()
      tick(800)
      backend.falhar(0, erroSap)
      tick(10000)
      expect(backend.valores).toEqual(['A'])
      expect(lote.estado).toBe('erro')
    }))

    it('o novo tambem falhando para ai', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.mudou('AB')
      lote.sair()
      backend.falhar(0, erroSap)
      backend.falhar(1, { status: 422, error: { mensagem: 'SAP: falhou de novo' } })
      tick(10000)
      expect(backend.valores).toEqual(['A', 'AB'])
      expect(lote.erro).toBe('SAP: falhou de novo')
      expect(lote.valor).toBe('AB')
    }))

    it('voltou a digitar depois de sair do campo: espera a pausa nova, nao manda o intermediario', fakeAsync(() => {
      const lote = campo()
      lote.mudou('A')
      lote.sair()
      lote.mudou('AB')
      lote.sair()
      lote.mudou('ABC')
      backend.falhar(0, erroSap)
      expect(backend.valores).toEqual(['A'])
      tick(800)
      expect(backend.valores).toEqual(['A', 'ABC'])
      backend.responder(1)
      tick(2500)
    }))
  })

  it('erro sem corpo vira mensagem generica pelo status', fakeAsync(() => {
    const lote = campo()
    lote.mudou('X')
    lote.sair()
    backend.falhar(0, { status: 0 })
    expect(lote.erro).toContain('Sem conexão')
  }))

  it('valor invalido nao vai para o backend e mostra o erro', fakeAsync(() => {
    const validade = campo('', { validar: valor => valor.startsWith('0') ? 'Data de validade inválida.' : null })
    validade.mudou('0202-03-27')
    tick(800)

    expect(backend.chamadas.length).toBe(0)
    expect(validade.erro).toBe('Data de validade inválida.')
    expect(validade.valor).toBe('0202-03-27')

    validade.mudou('2027-03-27')
    tick(800)
    expect(backend.valores).toEqual(['2027-03-27'])
    backend.responder(0)
    expect(validade.erro).toBeNull()
    tick(2500)
  }))

  it('o SAP gravando diferente (ex.: data com hora) vira o valor da tela e nao regrava a cada saida', fakeAsync(() => {
    const validade = new CampoAutosave('', { salvar: backend.salvar, doServidor: it => (it ?? '').substring(0, 10) })
    validade.mudou('2027-03-27')
    validade.sair()
    backend.responder(0, '2027-03-27T00:00:00Z')

    expect(validade.valor).toBe('2027-03-27')
    validade.sair()
    expect(backend.chamadas.length).toBe(1)
    tick(2500)
  }))

  it('o formato do servidor so e aceito do servidor: valor digitado e validado como esta, sem ser cortado', fakeAsync(() => {
    const validade = new CampoAutosave('2027-03-27T00:00:00Z', {
      salvar: backend.salvar,
      doServidor: it => /^(\d{4}-\d{2}-\d{2})(T00:00:00Z)?$/.exec(it ?? '')?.[1] ?? '',
      validar: it => !it || /^\d{4}-\d{2}-\d{2}$/.test(it) ? null : 'invalida',
    })
    expect(validade.valor).toBe('2027-03-27')

    validade.mudou('2027-03-28Tlixo')
    tick(800)
    validade.sair()
    expect(backend.chamadas.length).toBe(0)
    expect(validade.erro).toBe('invalida')
    expect(validade.valor).toBe('2027-03-28Tlixo')

    // o salvo continua o do servidor: voltar a ele nao grava, outra data valida grava
    validade.mudou('2027-03-27')
    validade.sair()
    expect(backend.chamadas.length).toBe(0)
    expect(validade.erro).toBeNull()
    validade.mudou('2027-03-28')
    validade.sair()
    expect(backend.valores).toEqual(['2027-03-28'])
    backend.responder(0, '2027-03-28T00:00:00Z')
    expect(validade.valor).toBe('2027-03-28')
    tick(2500)
  }))

  it('limpar o campo manda vazio', fakeAsync(() => {
    const lote = campo('AVC1')
    lote.mudou('')
    tick(800)
    expect(backend.valores).toEqual([''])
    backend.responder(0)
    tick(2500)
  }))

  it('ao destruir, o que estava esperando a pausa e gravado em vez de se perder', fakeAsync(() => {
    const lote = campo()
    lote.mudou('L9')
    lote.destruir()

    expect(backend.valores).toEqual(['L9'])
    tick(1000)
    expect(backend.valores).toEqual(['L9'])
    backend.responder(0)
    tick(2500)
  }))

  it('backend sincrono (of) nao trava nem regrava', fakeAsync(() => {
    let chamadas = 0
    const lote = new CampoAutosave('', { salvar: valor => { chamadas++; return of(valor) } })
    lote.mudou('S1')
    lote.sair()
    lote.sair()
    expect(chamadas).toBe(1)
    expect(lote.estado).toBe('salvo')
    tick(2500)
  }))

  it('erro sincrono (throwError) fica no campo', fakeAsync(() => {
    const lote = new CampoAutosave('', { salvar: () => throwError(() => ({ status: 400, error: { mensagem: 'Lote com mais de 20 caracteres.' } })) })
    lote.mudou('X')
    lote.sair()
    expect(lote.estado).toBe('erro')
    expect(lote.erro).toBe('Lote com mais de 20 caracteres.')
    expect(lote.salvando).toBeFalse()
  }))
})
