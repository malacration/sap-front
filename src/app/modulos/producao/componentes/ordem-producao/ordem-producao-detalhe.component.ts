import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Column } from '../../../../shared/components/table/column.model';
import { map } from 'rxjs';
import { OrdemProducao, dataDoServiceLayer, isoDataValida, numeroBr } from '../../_model/ordem-producao';
import { DataInvalida } from '../../../../shared/components/campo-data/campo-data.component';
import { CampoAutosave, OpcoesAutosave } from '../../_model/campo-autosave';
import { OrdemProducaoService } from '../../_services/ordem-producao.service';
import { OrdemProducaoPdfService } from '../../_services/ordem-producao-pdf.service';

// Mesmo tamanho do UDF U_lote_producao (ProducaoFieldsConfiguration no sap-rovema).
export const LOTE_TAMANHO_MAXIMO = 20

export function loteInvalido(valor : string) : string | null {
  return (valor ?? '').trim().length > LOTE_TAMANHO_MAXIMO ? `Lote com mais de ${LOTE_TAMANHO_MAXIMO} caracteres.` : null
}

/**
 * Valor do campo de validade (app-campo-data estrito): vazio (`null`/''), AAAA-MM-DD de uma data valida, ou
 * `DataInvalida` com o texto digitado (pela metade, 31/02/2027, 2027-03-27Tlixo...). Texto digitado nunca e
 * string aqui, entao nao se confunde com data valida.
 */
export type ValorValidade = string | DataInvalida | null

export const VALIDADE_INVALIDA = 'Data de validade inválida. Use DD/MM/AAAA.'

// So passa vazio (limpar) ou AAAA-MM-DD exato que exista no calendario, com ano 1900-2999 (o backend
// recusa o resto tambem). Nada e aparado nem cortado: o valor vai para o SAP do jeito que esta.
export function validadeInvalida(valor : ValorValidade) : string | null {
  if(valor == null || valor === '')
    return null
  if(typeof valor !== 'string' || !isoDataValida(valor))
    return VALIDADE_INVALIDA
  const ano = Number(valor.substring(0, 4))
  return ano >= 1900 && ano <= 2999 ? null : VALIDADE_INVALIDA
}

// Valor do Service Layer ("2027-03-27" ou "2027-03-27T00:00:00Z") -> valor do campo. So para o que vem do
// servidor; o que nao for data vira vazio (cai na validade calculada).
export function validadeDoServidor(valor : string) : ValorValidade {
  return dataDoServiceLayer(valor) ?? ''
}

@Component({
    selector: 'app-ordem-producao-detalhe',
    templateUrl: './ordem-producao-detalhe.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class OrdemProducaoDetalheComponent implements OnInit, OnDestroy {

  ordem : OrdemProducao
  linhas : Array<any> = []
  carregando = false
  numeroBr = numeroBr
  loteMaximo = LOTE_TAMANHO_MAXIMO
  // Lote e validade digitados: autosave por campo, cada um com o proprio indicador.
  lote : CampoAutosave<string>
  validade : CampoAutosave<ValorValidade>

  definition : Column[] = [
    new Column('Código', 'ItemNo'),
    new Column('Matéria-prima', 'ItemName').withWrap(),
    new Column('kg / batida', 'kgBatida'),
    new Column('Previsto (kg)', 'previsto'),
    new Column('Consumido (kg)', 'consumido'),
    new Column('Depósito', 'Warehouse'),
  ]

  constructor(
    private route : ActivatedRoute,
    private router : Router,
    private location : Location,
    private service : OrdemProducaoService,
    private pdf : OrdemProducaoPdfService) {}

  ngOnInit(): void {
    this.carregando = true
    this.service.detalhe(Number(this.route.snapshot.paramMap.get('id'))).subscribe({
      next: ordem => {
        this.ordem = ordem
        this.lote = this.autosave<string>(ordem.U_lote_producao, 'U_lote_producao', {
          doServidor: valor => valor ?? '',
          paraEnvio: valor => (valor ?? '').trim(),
          validar: valor => loteInvalido(valor),
        })
        this.validade = this.autosave<ValorValidade>(ordem.U_validade_producao, 'U_validade_producao', {
          doServidor: validadeDoServidor,
          // So chega aqui depois de validadeInvalida: vazio ou AAAA-MM-DD valido.
          paraEnvio: valor => (valor as string) ?? '',
          validar: validadeInvalida,
        })
        this.linhas = ordem.materiasPrimas.map(linha => ({
          ...linha,
          kgBatida: numeroBr(ordem.kgPorBatida(linha), 3),
          previsto: numeroBr(linha.PlannedQuantity, 3),
          consumido: numeroBr(linha.IssuedQuantity, 3),
        }))
        this.carregando = false
      },
      error: () => this.carregando = false
    })
  }

  // Volta pelo historico para a listagem reabrir com o filtro e a pagina que estavam na URL.
  // Aberto direto (link colado, nova aba) nao tem para onde voltar: vai para a listagem.
  voltar(evento : Event) {
    evento.preventDefault()
    if(window.history.length > 1)
      this.location.back()
    else
      this.router.navigate(['/producao/ordens'])
  }

  ngOnDestroy(): void {
    this.lote?.destruir()
    this.validade?.destruir()
  }

  // Sai na hora o que estiver esperando a pausa da digitacao.
  sairValidade(evento : FocusEvent) {
    // O foco foi para outro elemento do proprio campo (botao do calendario/limpar): ainda nao saiu.
    if((evento.currentTarget as HTMLElement)?.contains(evento.relatedTarget as Node))
      return
    this.validade.sair()
  }

  pdfOrdemProducao() {
    this.pdf.abrir(this.pdf.ordemProducao([this.ordemParaImpressao()]), `Ordem_Producao_${this.ordem.DocumentNumber}`)
  }

  pdfOrdemEmbalagem() {
    this.pdf.abrir(this.pdf.ordemEmbalagem([this.ordemParaImpressao()]), `Ordem_Embalagem_${this.ordem.DocumentNumber}`)
  }

  /**
   * O PDF sai com o que esta digitado, mesmo que o autosave ainda nao tenha terminado: o que estava
   * esperando a pausa vai para o SAP agora, e o PDF e montado na hora (window.open precisa ficar dentro
   * do clique, senao o navegador bloqueia o popup).
   */
  ordemParaImpressao() : OrdemProducao {
    this.lote.sair()
    this.validade.sair()
    // Valor invalido (lote longo, data pela metade ou inexistente) nao vai para o papel: fica o ultimo
    // confirmado pelo SAP (this.ordem so muda com a resposta dele) e, sem ele, a validade calculada.
    const lote = loteInvalido(this.lote.valor) ? this.ordem.U_lote_producao : (this.lote.valor ?? '').trim()
    const validade = validadeInvalida(this.validade.valor) ? this.ordem.U_validade_producao : (this.validade.valor as string) || null
    return this.ordem.comLoteValidade(lote, validade)
  }

  private autosave<T>(inicial : string, campo : 'U_lote_producao' | 'U_validade_producao',
                      opcoes : Omit<OpcoesAutosave<T>, 'salvar'>) : CampoAutosave<T> {
    return new CampoAutosave<T>(inicial, {
      ...opcoes,
      salvar: valor => this.service.atualizarLoteValidade(this.ordem.AbsoluteEntry, { [campo]: valor || null }).pipe(
        map(atualizada => {
          // Mantem a ordem da tela em dia com o SAP (cada campo atualiza so o seu).
          this.ordem[campo] = atualizada[campo]
          return atualizada[campo] ?? ''
        })),
    })
  }
}
