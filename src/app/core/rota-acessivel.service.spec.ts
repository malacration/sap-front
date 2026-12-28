import { TestBed } from '@angular/core/testing';
import { Router, Routes } from '@angular/router';
import { NEVER } from 'rxjs';
import { AuthService } from '../shared/service/auth.service';
import { authGuard } from './auth.guard';
import { OfflineContextService } from './offline/offline-context.service';
import { PermissoesApiService } from './permissoes-api.service';
import { roleGuard } from './role.guard';
import { RotaAcessivelService } from './rota-acessivel.service';

describe('RotaAcessivelService', () => {
  const guards = [authGuard, roleGuard];
  const rotas = [
    { path: 'home', canActivate: [authGuard] },
    // sem roleGuard os papeis so decidem o menu: a rota abre
    { path: 'clientes', data: ['role:vendedor'], canActivate: [authGuard], children: [
      { path: 'parceiro-negocio/novo', data: ['role:cadastro'], canActivate: guards },
      { path: 'parceiro-negocio/:cardCode', data: ['role:vendedor', 'api:get:/business-partners/*'], canActivate: guards },
    ] },
    { path: 'financeiro', canActivate: [authGuard], children: [
      { path: 'devolucoes', data: ['role:admin', 'api:get:/credit-notes'], canActivate: guards },
    ] },
    { path: 'relatorios', data: ['role-not:business_partner'], canActivate: guards },
    { path: '**', data: ['role:admin'], canActivate: guards },
  ] as unknown as Routes;
  let papeis: string[];
  let ativo: boolean;
  let resposta: boolean | undefined;
  let service: RotaAcessivelService;

  beforeEach(() => {
    papeis = ['vendedor'];
    ativo = false;
    resposta = undefined;
    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { config: rotas } },
        { provide: AuthService, useValue: { getRoles: () => papeis } },
        { provide: OfflineContextService, useValue: { canEnterOfflineRoutes: false, snapshot: {} } },
        { provide: PermissoesApiService, useValue: { get ativo() { return ativo; }, permitido: () => resposta, changes$: NEVER } },
      ],
    });
    service = TestBed.inject(RotaAcessivelService);
  });

  it('usa o papel da rota de destino, com parametro e com query', () => {
    expect(service.podeAbrir('/clientes/parceiro-negocio/C0001')).toBeTrue();
    expect(service.podeAbrir('/clientes/parceiro-negocio/novo')).toBeFalse();
    expect(service.podeAbrir('/financeiro/devolucoes?id=9')).toBeFalse();
    papeis = ['cobranca'];
    expect(service.podeAbrir('/clientes/parceiro-negocio/C0001')).toBeFalse();
    papeis = ['admin'];
    expect(service.podeAbrir('/financeiro/devolucoes')).toBeTrue();
  });

  it('com o menu por permissao vale a resposta do backend; sem resposta, o papel', () => {
    ativo = true;
    expect(service.podeAbrir('/financeiro/devolucoes')).toBeFalse();
    resposta = true;
    expect(service.podeAbrir('/financeiro/devolucoes')).toBeTrue();
    resposta = false;
    expect(service.podeAbrir('/clientes/parceiro-negocio/C0001')).toBeFalse();
  });

  it('botao segue a mesma decisao: a resposta do backend; sem ela, o papel', () => {
    for (const papel of ['admin', 'atualizacao_cadastral']) {
      papeis = [papel];
      expect(service.podeFazer('gerarLinkCadastro')).withContext(papel).toBeTrue();
    }
    for (const papel of ['vendedor', 'vendedor_admin', 'cobranca']) {
      papeis = [papel];
      expect(service.podeFazer('gerarLinkCadastro')).withContext(papel).toBeFalse();
    }
    ativo = true; resposta = true;
    expect(service.podeFazer('gerarLinkCadastro')).toBeTrue();
    papeis = ['vendedor']; resposta = false;
    expect(service.podeFazer('gerarLinkCadastro')).toBeFalse();
  });

  it('role-not barra; rota sem roleGuard ou desconhecida nao e escondida', () => {
    papeis = ['business_partner'];
    expect(service.podeAbrir('/relatorios')).toBeFalse();
    expect(service.podeAbrir('/home')).toBeTrue();
    expect(service.podeAbrir('/clientes')).toBeTrue();
    expect(service.podeAbrir('/nao-existe')).toBeTrue();
    expect(service.podeAbrir('')).toBeTrue();
  });
});
