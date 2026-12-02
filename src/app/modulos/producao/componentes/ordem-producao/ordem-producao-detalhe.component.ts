import { Component, OnInit, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Column } from '../../../../shared/components/table/column.model';
import { map } from 'rxjs';
import { OrdemProducao, numeroBr } from '../../_model/ordem-producao';
import { CampoAutosave, OpcoesAutosave } from '../../_model/campo-autosave';
import { OrdemProducaoService } from '../../_services/ordem-producao.service';
import { OrdemProducaoPdfService } from '../../_services/ordem-producao-pdf.service';

// Mesmo tamanho do UDF U_lote_producao (ProducaoFieldsConfiguration no sap-rovema).
export const LOTE_TAMANHO_MAXIMO = 20

// O campo de data (modo estrito) entrega AAAA-MM-DD quando a data digitada e valida e o proprio texto
// quando nao e (pela metade, 31/02...): esse texto fica no campo com o erro e nunca vai para o SAP.
// Ano fora disso o backend recusa tambem.
export function validadeInvalida(valor : string) : string | null {
  if(!valor)
    return null
  const ano = Number(/^(\d{4})-\d{2}-\d{2}$/.exec(valor)?.[1])
  return ano >= 1900 && ano <= 2999 ? null : 'Data de validade inválida. Use DD/MM/AAAA.'
}

// O Service Layer pode devolver "2027-03-27T00:00:00Z"; a tela e o PATCH usam AAAA-MM-DD. Texto que nao
// e data fica como esta, para o erro mostrar o que foi digitado.
export function normalizarValidade(valor : string) : string {
  const texto = (valor ?? '').trim()
  return /^\d{4}-\d{2}-\d{2}T/.test(texto) ? texto.substring(0, 10) : texto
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
  lote : CampoAutosave
  validade : CampoAutosave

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
        this.lote = this.autosave(ordem.U_lote_producao, 'U_lote_producao', {
          normalizar: (valor : string) => (valor ?? '').trim(),
          validar: (valor : string) => valor.length > LOTE_TAMANHO_MAXIMO ? `Lote com mais de ${LOTE_TAMANHO_MAXIMO} caracteres.` : null,
        })
        this.validade = this.autosave(ordem.U_validade_producao, 'U_validade_producao', {
          normalizar: normalizarValidade,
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
    // Valor que o backend recusaria (lote longo, data pela metade) nao vai para o papel: fica o gravado.
    const lote = (this.lote.valor ?? '').trim()
    const validade = normalizarValidade(this.validade.valor) || null
    return this.ordem.comLoteValidade(
      lote.length > LOTE_TAMANHO_MAXIMO ? this.ordem.U_lote_producao : lote,
      validadeInvalida(validade) ? this.ordem.U_validade_producao : validade)
  }

  private autosave(inicial : string, campo : 'U_lote_producao' | 'U_validade_producao', opcoes : Partial<OpcoesAutosave>) : CampoAutosave {
    return new CampoAutosave(inicial, {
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
