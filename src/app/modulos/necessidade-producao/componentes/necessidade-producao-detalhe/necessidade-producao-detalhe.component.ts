import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, ParamMap } from '@angular/router';
import {
  DETALHES_NECESSIDADE,
  DetalheNecessidade,
  NecessidadeProducaoDetalhe,
  NecessidadeProducaoDetalheFiltro,
} from '../../modelos/necessidade-producao.model';
import { NecessidadeProducaoService } from '../../service/necessidade-producao.service';

export const ROTA_DETALHE = '/producao/necessidade-producao/detalhe';

/** Query string da tela de detalhe: tudo que identifica a celula, para a aba nova abrir sozinha. */
export function queryParamsDetalhe(filtro: NecessidadeProducaoDetalheFiltro, itemName?: string): Record<string, any> {
  return {
    itemCode: filtro.itemCode,
    detalhe: filtro.detalhe,
    filiais: filtro.filiais,
    depositos: filtro.depositos,
    itemDe: filtro.itemDe,
    itemAte: filtro.itemAte,
    nome: itemName || undefined,
  };
}

export function filtroDetalhe(params: ParamMap): NecessidadeProducaoDetalheFiltro | null {
  const itemCode = params.get('itemCode');
  const detalhe = params.get('detalhe');
  if (!itemCode || !DETALHES_NECESSIDADE.includes(detalhe as DetalheNecessidade)) return null;
  const depositos = params.getAll('depositos');
  return {
    itemCode,
    detalhe: detalhe as DetalheNecessidade,
    filiais: params.getAll('filiais').map((it) => Number(it)).filter((it) => !isNaN(it)),
    ...(depositos.length ? { depositos } : {}),
    // Os dois limites ou nenhum: link com so um e descartado.
    ...(params.get('itemDe') && params.get('itemAte') ? { itemDe: params.get('itemDe')!, itemAte: params.get('itemAte')! } : {}),
  };
}

export function tituloDetalhe(detalhe: DetalheNecessidade): string {
  return TITULOS_DETALHE[detalhe];
}

const TITULOS_DETALHE: Record<DetalheNecessidade, string> = {
  PEDIDO: 'Pedidos em aberto',
  CONTRATO: 'Contratos de venda futura',
  SEM_PREVISAO: 'Simples faturamento sem previsão',
  EM_PRODUCAO: 'Em produção',
  EM_CARREGAMENTO: 'Em carregamento',
};

/** Documentos de uma celula da necessidade de producao em tela cheia, aberta em nova aba. */
@Component({
    selector: 'app-necessidade-producao-detalhe',
    templateUrl: './necessidade-producao-detalhe.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class NecessidadeProducaoDetalheComponent implements OnInit {
  filtro: NecessidadeProducaoDetalheFiltro | null = null;
  nome: string | null = null;
  detalhe: NecessidadeProducaoDetalhe | null = null;
  carregando = false;
  erro: string | null = null;

  constructor(private route: ActivatedRoute, private service: NecessidadeProducaoService) {}

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      this.filtro = filtroDetalhe(params);
      this.nome = params.get('nome');
      this.carregar();
    });
  }

  get titulo(): string {
    return this.filtro ? tituloDetalhe(this.filtro.detalhe) : 'Detalhe';
  }

  carregar(): void {
    this.detalhe = null;
    if (!this.filtro) {
      this.erro = 'Link incompleto: falta o produto ou a coluna do relatório.';
      return;
    }
    this.carregando = true;
    this.erro = null;
    this.service.getDetalhe(this.filtro).subscribe({
      next: (detalhe) => {
        this.detalhe = detalhe;
        this.carregando = false;
      },
      error: (e) => {
        this.carregando = false;
        this.erro = e?.error?.mensagem || e?.error?.message || 'Não foi possível carregar os documentos.';
      },
    });
  }
}
