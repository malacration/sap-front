import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AppRoutingModule } from './app-routing.module';
import { ConfigService } from './core/services/config.service';
import { flagsDaRota } from './core/route-flags';
import { podeSairGuard } from './shared/components/relatorio-colunas/pode-sair.guard';

describe('AppRoutingModule - contratos de venda futura', () => {
  it('todo papel que o backend aceita nos contratos chega à tela e ao grupo do menu, e a tela pergunta antes de perder um rascunho', () => {
    TestBed.configureTestingModule({ imports: [AppRoutingModule], providers: [{ provide: ConfigService, useValue: { disableTogglefeature: [] } }] });
    const venda = TestBed.inject(Router).config.find(r => r.path === 'venda');
    const contratos = venda.children.find(r => r.path === 'venda-futura');
    for (const rota of [venda, contratos])
      expect(flagsDaRota(rota, 'role')).toEqual(['vendedor', 'vendedor_admin', 'cobranca', 'vf_adiantamento', 'vf_devolucao_entrega']);
    expect(contratos.canDeactivate).toEqual([podeSairGuard]);
  });
});
