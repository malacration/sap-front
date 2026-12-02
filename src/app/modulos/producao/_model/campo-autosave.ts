import { Observable, Subscription } from "rxjs"

export type EstadoAutosave = 'ocioso' | 'salvando' | 'salvo' | 'erro'

export interface OpcoesAutosave {
  // Manda o valor para o backend e devolve o valor como ficou gravado.
  salvar : (valor : string) => Observable<string>
  // Mesmo formato que o backend grava (ex.: lote aparado), para comparar com o ultimo salvo.
  normalizar? : (valor : string) => string
  // Mensagem de erro se o valor nao pode ir para o backend; null se pode.
  validar? : (valor : string) => string | null
  // Pausa depois da ultima digitacao antes de salvar (ms).
  espera? : number
  // Quanto tempo o "salvo" fica na tela antes de voltar ao normal (ms).
  avisoSalvo? : number
}

/**
 * Autosave de um campo, sem botao e sem confirmacao: salva `espera` ms depois da ultima digitacao, ou na
 * hora ao sair do campo. Valor igual ao ultimo salvo nao vai de novo.
 *
 * No maximo uma requisicao por campo em andamento: o que for digitado enquanto ela roda espera a resposta
 * e vai em seguida. Assim duas gravacoes do mesmo campo nunca correm juntas no SAP (a mais velha nao
 * chega depois e sobrescreve a nova) e a resposta de uma gravacao velha nao mexe no que esta digitado -
 * `valor` e sempre o que o usuario digitou, inclusive depois de erro.
 *
 * Pedido de gravacao (saida do campo, espera vencida, saida da tela) que chega com a requisicao em
 * andamento fica guardado e e atendido quando ela termina - deu certo ou deu erro - se o valor mudou desde
 * o envio. O valor que falhou nao e reenviado sozinho: so quando o usuario mexe ou sai do campo de novo.
 */
export class CampoAutosave {

  valor : string
  estado : EstadoAutosave = 'ocioso'
  erro : string = null

  private salvo : string
  private emAndamento : Subscription = null
  // Alguem pediu para gravar enquanto a requisicao rodava: atende quando ela terminar.
  private pendente = false
  private destruido = false
  private temporizador : any = null
  private temporizadorAviso : any = null
  private readonly normalizar : (valor : string) => string
  private readonly espera : number
  private readonly avisoSalvo : number

  constructor(inicial : string, private opcoes : OpcoesAutosave) {
    this.normalizar = opcoes.normalizar ?? (it => it ?? '')
    this.espera = opcoes.espera ?? 800
    this.avisoSalvo = opcoes.avisoSalvo ?? 2500
    this.valor = inicial ?? ''
    this.salvo = this.normalizar(this.valor)
  }

  get salvando() : boolean {
    return this.emAndamento != null
  }

  /** Digitacao: (re)comeca a espera. */
  mudou(valor : string) {
    this.valor = valor ?? ''
    this.pararTemporizador()
    this.temporizador = setTimeout(() => {
      this.temporizador = null
      this.salvar()
    }, this.espera)
  }

  /** Saiu do campo: salva agora, sem esperar. */
  sair() {
    this.pararTemporizador()
    this.salvar()
  }

  /** Erro que o proprio campo detectou (ex.: data digitada pela metade). Mantem o valor digitado. */
  falhou(mensagem : string) {
    this.pararTemporizador()
    this.estado = 'erro'
    this.erro = mensagem
  }

  /**
   * Saiu da tela: para os temporizadores, mas o que foi digitado e nao salvou ainda vai agora em vez de
   * se perder (voltar logo depois de digitar o lote). A requisicao em andamento nao e cancelada: cancelar
   * no navegador nao desfaz no SAP, e a que viria depois dela (valor mais novo) ainda precisa sair na ordem.
   * Requisicao HTTP termina sozinha, entao nada fica inscrito.
   */
  destruir() {
    this.destruido = true
    clearTimeout(this.temporizadorAviso)
    this.sair()
  }

  private salvar() {
    // Uma por vez: quando a atual terminar, o pedido guardado sai com o valor mais novo.
    if(this.salvando) {
      this.pendente = true
      return
    }
    const enviado = this.normalizar(this.valor)
    if(enviado === this.salvo) {
      if(this.estado != 'salvo')
        this.estado = 'ocioso'
      this.erro = null
      return
    }
    const invalido = this.opcoes.validar?.(enviado)
    if(invalido) {
      this.falhou(invalido)
      return
    }
    clearTimeout(this.temporizadorAviso)
    this.estado = 'salvando'
    this.erro = null
    let gravado = enviado
    // Registrada antes do subscribe: resposta sincrona (teste) ja encontra a requisicao em andamento.
    const requisicao = new Subscription()
    this.emAndamento = requisicao
    requisicao.add(this.opcoes.salvar(enviado).subscribe({
      next: valor => gravado = this.normalizar(valor),
      error: erro => {
        const pendente = this.terminou()
        // Sem parar o temporizador: o que foi digitado depois ainda sai quando a espera vencer.
        this.estado = 'erro'
        this.erro = mensagemDeErro(erro)
        // O valor que falhou nao vai de novo sozinho; o mais novo, se ja foi pedido, vai agora.
        this.atenderPendente(pendente, enviado)
      },
      complete: () => {
        const pendente = this.terminou()
        this.salvo = gravado
        const digitouDurante = this.normalizar(this.valor) !== enviado
        // O SAP gravou diferente do enviado (ex.: aparou): sem digitacao nova, a tela mostra o gravado.
        // Sem isso o valor nunca bateria com o salvo e cada blur gravaria de novo.
        if(!digitouDurante)
          this.valor = gravado
        if(this.atenderPendente(pendente, enviado))
          return
        if(digitouDurante) {
          // Ainda digitando: a proxima gravacao sai quando a espera vencer.
          this.estado = 'ocioso'
          return
        }
        this.estado = 'salvo'
        if(this.destruido)
          return
        this.temporizadorAviso = setTimeout(() => {
          if(this.estado == 'salvo')
            this.estado = 'ocioso'
        }, this.avisoSalvo)
      },
    }))
  }

  /**
   * Pedido de gravacao que chegou durante a requisicao (saida do campo, espera vencida, saida da tela) sai
   * agora com o valor mais novo. Se o usuario voltou a digitar depois do pedido, quem manda e a espera nova.
   */
  private atenderPendente(pendente : boolean, enviado : string) : boolean {
    if(!pendente || this.temporizador != null || this.normalizar(this.valor) === enviado)
      return false
    this.salvar()
    return true
  }

  /** A requisicao acabou: libera o campo e devolve se havia pedido de gravacao esperando por ela. */
  private terminou() : boolean {
    this.emAndamento = null
    const pendente = this.pendente
    this.pendente = false
    return pendente
  }

  private pararTemporizador() {
    clearTimeout(this.temporizador)
    this.temporizador = null
  }
}

// Mensagem do backend ({ mensagem }) ou uma generica pelo status.
export function mensagemDeErro(erro : any) : string {
  const corpo = erro?.error
  if(typeof corpo?.mensagem === 'string' && corpo.mensagem.trim())
    return corpo.mensagem
  if(erro?.status === 0)
    return 'Sem conexão com o servidor. O valor não foi salvo.'
  if(erro?.status === 401)
    return 'Sessão expirada. Entre de novo para salvar.'
  if(erro?.status === 403)
    return 'Sem permissão para alterar a ordem de produção.'
  return 'Não foi possível salvar.'
}
