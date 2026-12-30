import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AppRoutingModule } from './app-routing.module';
import { ConfigService } from './core/services/config.service';
import { flagsDaRota } from './core/route-flags';
import { AuthService } from './shared/service/auth.service';
import { OfflineContextService } from './core/offline/offline-context.service';
import { PermissoesApiService } from './core/permissoes-api.service';
import { RotaAcessivelService } from './core/rota-acessivel.service';
import { podeSairGuard } from './shared/components/relatorio-colunas/pode-sair.guard';

describe('AppRoutingModule - contratos de venda futura', () => {
  it('todo papel que o backend aceita nos contratos chega à tela e ao grupo do menu, e a tela pergunta antes de perder um rascunho', () => {
    TestBed.configureTestingModule({ imports: [AppRoutingModule], providers: [{ provide: ConfigService, useValue: { disableTogglefeature: [] } }] });
    const venda = TestBed.inject(Router).config.find(r => r.path === 'venda');
    const contratos = venda.children.find(r => r.path === 'venda-futura');
    for (const rota of [venda, contratos])
      expect(flagsDaRota(rota, 'role')).toEqual(['vendedor', 'vendedor_admin', 'vf_adiantamento', 'vf_devolucao_entrega', 'vendedor_viewer']);
    expect(contratos.canDeactivate).toEqual([podeSairGuard]);
  });

  it('os links do contrato só abrem para quem o guard da tela de destino deixa entrar', () => {
    let papel = '';
    TestBed.configureTestingModule({ imports: [AppRoutingModule], providers: [
      { provide: ConfigService, useValue: { disableTogglefeature: [] } },
      { provide: AuthService, useValue: { getRoles: () => [papel] } },
      { provide: OfflineContextService, useValue: { canEnterOfflineRoutes: false } },
      { provide: PermissoesApiService, useValue: { ativo: false } },
    ] });
    const rotas = TestBed.inject(RotaAcessivelService);
    papel = 'cobranca'; expect(rotas.podeAbrir('/venda/venda-futura')).toBeFalse();
    papel = 'vendedor_viewer'; expect(rotas.podeAbrir('/venda/venda-futura')).toBeTrue();
    const destinos = ['/venda/pedidos-venda', '/venda/cotacao', '/clientes/parceiro-negocio/C1', '/financeiro/notas-fiscais', '/financeiro/devolucoes'];
    const abre = (p: string) => { papel = p; return destinos.map(d => rotas.podeAbrir(d)); };
    expect(abre('admin')).toEqual([true, true, true, true, true]);
    expect(abre('vendedor')).toEqual([true, true, true, true, false]);
    expect(abre('vendedor_admin')).toEqual([true, true, true, true, false]);
    expect(abre('cobranca')).toEqual([false, false, true, true, false]);
    expect(abre('vf_adiantamento')).toEqual([false, false, false, false, false]);
    expect(abre('vf_devolucao_entrega')).toEqual([false, false, false, false, false]);
    expect(abre('vendedor_viewer')).toEqual([false, false, false, false, false]);
  });
});
