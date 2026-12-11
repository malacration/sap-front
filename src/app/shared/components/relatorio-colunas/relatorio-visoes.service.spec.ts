import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ConfigService } from '../../../core/services/config.service';
import { mensagemErroVisao, validarNomeVisao } from './erros-visao';
import { LayoutRelatorio } from './relatorio-colunas.model';
import { RelatorioVisoesService } from './relatorio-visoes.service';

describe('RelatorioVisoesService', () => {
  const layout: LayoutRelatorio = { v: 1, colunas: [], calculadas: [] };
  const base = 'http://api/relatorios/necessidade-producao/visoes';
  let http: HttpTestingController;
  let service: RelatorioVisoesService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ConfigService, useValue: { getHost: () => 'http://api' } }],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(RelatorioVisoesService);
  });
  afterEach(() => http.verify());

  const esperar = (metodo: string, url: string) => {
    const req = http.expectOne(url);
    expect(req.request.method).toBe(metodo);
    return req;
  };

  it('minha e colunas pessoais', () => {
    service.get('necessidade-producao').subscribe();
    esperar('GET', base + '/minha').flush({});
    service.salvar('necessidade-producao', layout).subscribe();
    expect(esperar('PUT', base + '/minha').request.body).toEqual(layout);
  });

  it('lista e uma visualizacao (code escapado)', () => {
    let resultado: any;
    service.listar('necessidade-producao').subscribe((r) => (resultado = r));
    esperar('GET', base).flush([{ code: 'a' }]);
    expect(resultado).toEqual({ visoes: [{ code: 'a' } as any], truncada: false });

    service.listar('necessidade-producao').subscribe((r) => (resultado = r));
    esperar('GET', base).flush([], { headers: { 'X-Visoes-Truncada': 'true' } });
    expect(resultado).toEqual({ visoes: [], truncada: true });
    service.obter('necessidade-producao', 'a/b c').subscribe();
    esperar('GET', base + '/a%2Fb%20c').flush({});
  });

  it('criar, atualizar com versao, excluir, copiar e definir padrao', () => {
    service.criar('necessidade-producao', { nome: 'Minha', visibilidade: 'PRIVADA', layout }).subscribe();
    expect(esperar('POST', base).request.body).toEqual({ nome: 'Minha', visibilidade: 'PRIVADA', layout });

    service.atualizar('necessidade-producao', 'v1', { versao: 3, nome: 'Novo' }).subscribe();
    expect(esperar('PUT', base + '/v1').request.body).toEqual({ versao: 3, nome: 'Novo' });

    service.excluir('necessidade-producao', 'v1').subscribe();
    esperar('DELETE', base + '/v1');

    service.copiar('necessidade-producao', 'v1', 'Copia').subscribe();
    expect(esperar('POST', base + '/v1/copia').request.body).toEqual({ nome: 'Copia' });

    service.definirPadrao('necessidade-producao', 'v1').subscribe();
    expect(esperar('PUT', base + '/padrao').request.body).toEqual({ visao: 'v1' });
    service.definirPadrao('necessidade-producao', null).subscribe();
    expect(esperar('PUT', base + '/padrao').request.body).toEqual({ visao: null });
  });
});

describe('validarNomeVisao', () => {
  it('1 a 60, sem controle nem invisivel', () => {
    expect(validarNomeVisao('')).toBeTruthy();
    expect(validarNomeVisao('x'.repeat(60))).toBeNull();
    expect(validarNomeVisao('x'.repeat(61))).toBeTruthy();
    expect(validarNomeVisao('a\u200bb')).toBeTruthy();
    expect(validarNomeVisao('a\nb')).toBeTruthy();
    expect(validarNomeVisao('Saldo 😀')).toBeNull();
  });
});

describe('mensagemErroVisao', () => {
  it('403, 404 e 409 tem texto proprio em PT-BR; o resto usa a mensagem do backend', () => {
    expect(mensagemErroVisao({ status: 403 })).toContain('permissão');
    expect(mensagemErroVisao({ status: 404 })).toContain('não existe mais');
    expect(mensagemErroVisao({ status: 409 })).toContain('Alguém alterou');
    expect(mensagemErroVisao({ status: 409 })).toContain('Recarregue');
    expect(mensagemErroVisao({ status: 409, error: { erro: 'versao_conflitante' } })).toContain('Alguém alterou');
    expect(mensagemErroVisao({ status: 409, error: { erro: 'padrao_alterado' } })).toBe('A visualização padrão mudou em outra aba. Recarregue.');
    expect(mensagemErroVisao({ status: 409, error: { erro: 'nome_em_uso', mensagem: 'x' } })).toBe('Já existe uma visualização sua com esse nome.');
    expect(mensagemErroVisao({ status: 409, error: { erro: 'visao_desativada', mensagem: 'Visão desativada.' } })).toBe('Visão desativada.');
    expect(mensagemErroVisao({ status: 404, error: { erro: 'visao_inexistente' } })).toContain('não existe mais');
    expect(mensagemErroVisao({ status: 403, error: { erro: 'sem_permissao', mensagem: 'x' } })).toContain('permissão');
    expect(mensagemErroVisao({ status: 400, error: { mensagem: 'Nome já existe.' } })).toBe('Nome já existe.');
    expect(mensagemErroVisao({ status: 500 }, 'Falhou.')).toBe('Falhou.');
  });
});
