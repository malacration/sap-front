import { Subject, of, throwError } from 'rxjs';
import { SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CommonModule, registerLocaleData } from '@angular/common';
import localePt from '@angular/common/locales/pt';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { PdfService } from '../../../service/pdf.service';
import { AlertService } from '../../../../shared/service/alert.service';
import { GerarPdfComponent } from './gerar-pdf.component';

/** Minuta do contrato: forma e parcelamento vem do pedido de origem via /contrato-venda-futura/{id}/negociacao. */
describe('GerarPdfComponent - dados da negociacao', () => {

  let pedidos: Array<number>;
  let resposta: (docEntry: number) => any;
  let component: GerarPdfComponent;
  let baixados: Array<string>;
  let erros: Array<string>;
  let paginaUnica: Array<boolean>;
  let confirmacoes: Array<string>;
  let confirma: boolean;

  beforeEach(() => {
    pedidos = [];
    resposta = () => of(null);
    baixados = [];
    paginaUnica = [];
    const pdfService = { baixarPdfPaginado: (elemento, nome, umaPagina) => { baixados.push(nome); paginaUnica.push(umaPagina); return Promise.resolve(); } } as any;
    erros = [];
    confirmacoes = [];
    confirma = true;
    const alert = {
      error: (msg) => { erros.push(msg); return Promise.resolve(); },
      confirm: (msg) => { confirmacoes.push(msg); return Promise.resolve({ isConfirmed: confirma }); },
    } as any;
    component = new GerarPdfComponent({ negociacao: (docEntry) => { pedidos.push(docEntry); return resposta(docEntry); } } as any, pdfService, alert);
  });

  function abre(docEntry: number) {
    component.vendaFutura = { DocEntry: docEntry } as any;
    component.ngOnChanges({ vendaFutura: new SimpleChange(null, component.vendaFutura, false) });
  }

  it('busca a negociacao do contrato aberto', () => {
    resposta = () => of({ formaPagamento: 'BOLETO', quantidadeParcelas: 3, condicaoPagamento: '30/60/90' });

    abre(7);

    expect(pedidos).toEqual([7]);
    expect(component.formaPagamentoTexto).toBe('BOLETO');
    expect(component.parcelamentoTexto).toBe('3 parcelas (30/60/90)');
  });

  it('negociacao que nao veio pode ser pedida de novo; outra busca ou sair cancela a anterior', () => {
    resposta = () => throwError(() => ({ status: 409, error: { codigo: 'EM_ANDAMENTO' } }));
    abre(7); expect(component.erroNegociacao).toBeTrue();
    const lenta = new Subject<any>(); resposta = () => lenta; component.carregaNegociacao(); expect(component.erroNegociacao).toBeFalse(); expect(component.carregandoNegociacao).toBeTrue();
    const outra = new Subject<any>(); resposta = () => outra; abre(8); expect([lenta.observed, outra.observed]).toEqual([false, true]);
    component.ngOnDestroy(); expect(outra.observed).toBeFalse();
  });

  it('a vista mostra 1 parcela', () => {
    resposta = () => of({ formaPagamento: 'DEPOSITO', quantidadeParcelas: 1, condicaoPagamento: 'À vista' });

    abre(7);

    expect(component.parcelamentoTexto).toBe('1 parcela (À vista)');
  });

  it('sem dados mostra "Não informada/o" em vez de vazio', () => {
    resposta = () => of({ formaPagamento: null, quantidadeParcelas: null, condicaoPagamento: null });

    abre(7);

    expect(component.formaPagamentoTexto).toBe('Não informada');
    expect(component.parcelamentoTexto).toBe('Não informado');
  });

  it('erro na busca nao trava a minuta', () => {
    resposta = () => throwError(() => new Error('403'));

    abre(7);

    expect(component.erroNegociacao).toBeTrue();
    expect(component.carregandoNegociacao).toBeFalse();
    //falha sai como linha em branco, para nao parecer que o pedido nao tem o dado
    expect(component.formaPagamentoTexto).toBe(GerarPdfComponent.BRANCO);
    expect(component.parcelamentoTexto).toBe(GerarPdfComponent.BRANCO);
  });

  it('resposta atrasada de outro contrato e descartada', () => {
    const respostas = { 1: new Subject<any>(), 2: new Subject<any>() };
    resposta = (docEntry) => respostas[docEntry].asObservable();

    abre(1);
    abre(2);
    respostas[1].next({ formaPagamento: 'DO CONTRATO 1', quantidadeParcelas: 9 });

    expect(component.negociacao).toBeNull();
    expect(component.formaPagamentoTexto).toBe('carregando...');

    respostas[2].next({ formaPagamento: 'BOLETO', quantidadeParcelas: 2 });
    expect(component.formaPagamentoTexto).toBe('BOLETO');
  });

  it('sem contrato nao consulta', () => {
    component.ngOnChanges({ vendaFutura: new SimpleChange(null, undefined, true) });
    expect(pedidos).toEqual([]);
  });

  describe('download', () => {

    it('baixa com o numero do contrato e o nome do cliente', async () => {
      abre(1234);
      component.vendaFutura.U_cardName = 'CLIENTE DE TESTE';
      component.pdfContent = { nativeElement: document.createElement('div') } as any;

      await component.baixarPdf();

      expect(baixados).toEqual(['Minuta de contrato 1234 - CLIENTE DE TESTE.pdf']);
      expect(paginaUnica).toEqual([true]);
      expect(component.gerandoPdf).toBeFalse();
    });

    it('tira do nome os caracteres que o sistema de arquivos recusa', () => {
      abre(7);
      component.vendaFutura.U_cardName = 'AGRO S/A: FAZENDA "BOA" <VISTA>';

      expect(component.nomeArquivo).toBe('Minuta de contrato 7 - AGRO S A FAZENDA BOA VISTA.pdf');
    });

    it('clique duplo nao gera dois arquivos', async () => {
      abre(7);
      component.vendaFutura.U_cardName = 'X';
      component.pdfContent = { nativeElement: document.createElement('div') } as any;

      await Promise.all([component.baixarPdf(), component.baixarPdf()]);

      expect(baixados.length).toBe(1);
    });
  });

  describe('falhas aparecem na tela', () => {

    it('erro ao gerar mostra alerta e libera o botao', async () => {
      component = new GerarPdfComponent({ negociacao: () => of(null) } as any,
        { baixarPdfPaginado: () => Promise.reject(new Error('canvas quebrou')) } as any,
        { error: (msg) => { erros.push(msg); return Promise.resolve(); } } as any);
      component.vendaFutura = { DocEntry: 1, U_cardName: 'X' } as any;
      component.pdfContent = { nativeElement: document.createElement('div') } as any;

      await component.baixarPdf();

      expect(erros).toEqual(['Não foi possível gerar o PDF: canvas quebrou']);
      expect(component.gerandoPdf).toBeFalse();
    });

    it('sem a minuta montada avisa em vez de nao fazer nada', async () => {
      component.pdfContent = undefined;

      await component.baixarPdf();

      expect(erros.length).toBe(1);
      expect(baixados).toEqual([]);
    });
  });

  describe('dados do cliente na minuta', () => {
    // dados inventados: nunca copiar os de um cliente
    const entrega = { logradouro: 'RUA EXEMPLO', numero: '100', bairro: 'BAIRRO EXEMPLO', cidade: 'CIDADE EXEMPLO', estado: 'RO' };
    const cliente = { codigo: 'CLI0001', nome: 'CLIENTE DE TESTE', cpfCnpj: '123.456.789-09', enderecoEntrega: entrega };

    /** Texto das linhas do cliente na minuta montada: os quatro campos do endereco e o documento. */
    function minuta(dados: any): string[] {
      registerLocaleData(localePt, 'pt-BR');
      TestBed.resetTestingModule().configureTestingModule({ declarations: [GerarPdfComponent], imports: [CommonModule],
        providers: [{ provide: VendaFuturaService, useValue: { negociacao: () => of(dados) } }, { provide: PdfService, useValue: {} }, { provide: AlertService, useValue: {} }] });
      const f = TestBed.createComponent(GerarPdfComponent);
      f.componentRef.setInput('vendaFutura', Object.assign(new VendaFutura(), { DocEntry: 1, U_cardName: 'CLIENTE DE TESTE', AR_CF_LINHACollection: [] })); f.detectChanges();
      component = f.componentInstance;
      return [...f.nativeElement.querySelectorAll('.preenchido'), f.nativeElement.querySelector('.footer-left p')].map(e => e.textContent.trim());
    }
    const branco = (textos: string[]) => textos.map(t => /^(CNPJ\/CPF: )?_+$/.test(t));

    it('preenche endereco de entrega e documento com o que veio na negociacao', () => {
      expect(minuta({ formaPagamento: 'BOLETO', cliente })).toEqual(['RUA EXEMPLO', '100', 'BAIRRO EXEMPLO', 'CIDADE EXEMPLO/RO', 'CNPJ/CPF: 123.456.789-09']);
      expect(component.erroCliente).toBeFalse();
    });

    it('cada dado que falta no cadastro vira linha em branco, sem aviso de erro', () => {
      expect(branco(minuta({ cliente: { ...cliente, cpfCnpj: null, enderecoEntrega: null } }))).toEqual([true, true, true, true, true]);
      expect(component.erroCliente).toBeFalse();
      const semNumero = minuta({ cliente: { ...cliente, enderecoEntrega: { ...entrega, numero: null, bairro: null, estado: null } } });
      expect(branco(semNumero)).toEqual([false, true, true, false, false]); expect(semNumero[3]).toBe('CIDADE EXEMPLO');
    });

    it('cadastro que nao pode ser lido avisa e deixa em branco, mas o pagamento continua valendo', () => {
      expect(branco(minuta({ formaPagamento: 'BOLETO', quantidadeParcelas: 1, cliente: null }))).toEqual([true, true, true, true, true]);
      expect([component.erroCliente, component.erroNegociacao]).toEqual([true, false]);
      expect(component.formaPagamentoTexto).toBe('BOLETO');
    });

    it('sem acesso ao contrato mostra o motivo do servidor; outra falha pode ser tentada de novo', () => {
      resposta = () => throwError(() => ({ status: 403, error: { mensagem: 'Contrato de outro vendedor.' } })); abre(7);
      expect([component.motivoErro, component.semAcesso, component.erroCliente]).toEqual(['Contrato de outro vendedor.', true, false]);
      resposta = () => throwError(() => ({ status: 403, error: null })); abre(7);
      expect(component.motivoErro).toBe('Você não tem acesso aos dados deste contrato.');
      resposta = () => throwError(() => ({ status: 500 })); abre(8);
      expect([component.motivoErro, component.semAcesso]).toEqual(['Não foi possível carregar os dados do contrato.', false]);
      resposta = () => of({ cliente }); component.carregaNegociacao();
      expect([component.motivoErro, component.erroNegociacao]).toEqual(['', false]);
    });
  });

  describe('achados do review da minuta', () => {

    function contrato(docEntry: number, cardCode: string) {
      component.vendaFutura = { DocEntry: docEntry, U_cardCode: cardCode, U_cardName: 'X' } as any;
      component.ngOnChanges({ vendaFutura: new SimpleChange(null, component.vendaFutura, false) });
      component.pdfContent = { nativeElement: document.createElement('div') } as any;
    }

    it('trocar de contrato limpa o cliente anterior, mesmo se o novo nao chegar', () => {
      resposta = () => of({ cliente: { cpfCnpj: '111.111.111-11' } });
      contrato(1, 'CLI1');
      expect(component.negociacao.cliente.cpfCnpj).toBe('111.111.111-11');

      resposta = () => throwError(() => new Error('404'));
      contrato(2, 'CLI2');

      expect(component.negociacao).toBeNull();
      expect(component.carregandoNegociacao).toBeFalse();
    });

    it('nao baixa enquanto carrega os dados', async () => {
      resposta = () => new Subject<any>().asObservable();
      contrato(1, 'CLI1');
      expect(component.carregandoNegociacao).toBeTrue();

      await component.baixarPdf();

      expect(baixados).toEqual([]);
      expect(erros).toEqual(['Aguarde carregar os dados do contrato antes de baixar a minuta.']);
    });

    it('com falha na negociacao pergunta antes e so baixa se confirmar', async () => {
      resposta = () => throwError(() => new Error('500'));
      contrato(1, 'CLI1');

      confirma = false;
      await component.baixarPdf();
      expect(confirmacoes).toEqual(['Não foi possível carregar os dados do contrato.\n' + GerarPdfComponent.AVISO_SEM_NEGOCIACAO]);
      expect(baixados).toEqual([]);

      confirma = true;
      await component.baixarPdf();
      expect(baixados.length).toBe(1);
    });

    it('trocar de contrato com a confirmacao aberta nao baixa', async () => {
      resposta = () => throwError(() => new Error('500'));
      contrato(1, 'CLI1');
      let responde: (r: any) => void;
      (component as any).alert.confirm = () => new Promise(r => responde = r);

      const download = component.baixarPdf();
      resposta = () => new Subject<any>().asObservable();
      contrato(2, 'CLI2');
      responde({ isConfirmed: true });
      await download;

      expect(baixados).toEqual([]);
    });
  });
});
