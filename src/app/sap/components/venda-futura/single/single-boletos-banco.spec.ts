import { CommonModule } from '@angular/common';
import { Component, EventEmitter, NO_ERRORS_SCHEMA, Output } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Observable, of, Subject, throwError } from 'rxjs';
import { UsuarioAtualService } from '../../../../modulos/sap-shared/_services/usuario-atual.service';
import { TabComponent } from '../../../../shared/components/tabs/tab/tab.component';
import { TabsComponent } from '../../../../shared/components/tabs/tabs.component';
import { AlertService } from '../../../../shared/service/alert.service';
import { AuthService } from '../../../../shared/service/auth.service';
import { VendaFutura } from '../../../model/venda/venda-futura';
import { AdiantamentoContratoService } from '../../../service/adiantamento-contrato.service';
import { BoletoBanco, BoletoVf, DownPaymentService } from '../../../service/DownPaymentService';
import { FutureDeliverySalesService } from '../../../service/FutureDeliverySales.service';
import { PixService } from '../../../service/pix.service';
import { VendaFuturaService } from '../../../service/venda-futura.service';
import { VendaFuturaSingleComponent } from './single.component';

@Component({ selector: 'app-venda-futura-troca', template: '', standalone: false })
class TrocaTesteComponent {
  @Output() eventoTrocou = new EventEmitter<void>();
}

describe('VendaFuturaSingleComponent - aba Boletos', () => {
  const contrato = (DocEntry: number) => Object.assign(new VendaFutura(), { DocEntry, U_status: 'aberto' });
  const boleto = (campos: Partial<BoletoBanco> = {}): BoletoBanco => ({
    id: 1, adiantamento: 20, adiantamentoNum: 100, parcela: 1, nossoNumero: '001031',
    vencimento: '2027-01-20', valor: 1250, status: 'Registrado', situacao: 'Aceito',
    ocorrencia: '2027-01-02', adiantamentoDesfeito: false, alerta: false, ...campos,
  });
  const adiantamento: BoletoVf = { DocEntry: 20, DocNum: '100', DocStatus: 'O', InstallmentId: 1,
    DocDueDate: '2027-01-20', DocTotal: '1250' };

  function montar(...respostas: Observable<BoletoBanco[]>[]) {
    const getBoletosBanco = jasmine.createSpy('getBoletosBanco').and.returnValues(...respostas);
    const getByContrato = jasmine.createSpy('getByContrato').and.returnValue(of([adiantamento]));
    const pdf = new Subject<Blob>();
    const boletoPdf = jasmine.createSpy('boletoPdf').and.returnValue(pdf);
    const alerta = jasmine.createSpyObj<AlertService>('AlertService', ['info', 'error', 'atencao']);
    TestBed.configureTestingModule({
      declarations: [VendaFuturaSingleComponent, TabsComponent, TabComponent, TrocaTesteComponent],
      imports: [CommonModule],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: AuthService, useValue: { hasRole: (papel: string) => papel === 'vendedor_viewer' } },
        { provide: DownPaymentService, useValue: { getBoletosBanco, getByContrato } },
        { provide: FutureDeliverySalesService, useValue: { getPedidosByContrato: () => of([]) } },
        { provide: VendaFuturaService, useValue: {
          get: (id: string) => of(contrato(Number(id))), getAllItens: () => of([]),
          getSaldo: () => of([{ item: 'P001', contratado: 1, entregue: 0, reservado: 0, aEntregar: 1 }]),
          getEntregas: () => of([]), boletoPdf,
        } },
        { provide: AlertService, useValue: alerta },
        ...[PixService, AdiantamentoContratoService, UsuarioAtualService].map(provide => ({ provide, useValue: {} })),
      ],
    });
    const fixture = TestBed.createComponent(VendaFuturaSingleComponent);
    const tela: HTMLElement = fixture.nativeElement;
    const abas = () => [...tela.querySelectorAll<HTMLElement>('[role="tab"]')];
    const abrir = (titulo: string) => {
      abas().find(aba => aba.textContent?.includes(titulo)).click();
      fixture.detectChanges();
    };
    fixture.componentRef.setInput('selected', contrato(700));
    fixture.detectChanges();
    return { fixture, tela, abas, abrir, getBoletosBanco, getByContrato, boletoPdf, pdf, alerta };
  }

  it('consulta junto com o contrato e exibe carregamento, erro, nova tentativa e vazio confirmado', () => {
    const primeira = new Subject<BoletoBanco[]>();
    const { fixture, tela, abas, abrir, getBoletosBanco, alerta } = montar(primeira, of([]), of([boleto()]));
    const titulos = abas().map(aba => aba.textContent.trim());
    expect(titulos[titulos.indexOf('Adiantamentos') + 1]).toBe('Boletos');
    expect(getBoletosBanco).toHaveBeenCalledOnceWith(700);
    expect(abas()[0].getAttribute('aria-selected')).toBe('true');
    expect(tela.querySelector('.boletos-banco')).toBeNull();
    abrir('Adiantamentos');
    expect(tela.querySelector('.boleto-card')).not.toBeNull();

    abrir('Boletos');
    expect(tela.querySelector('.boletos-banco [role="status"]').textContent).toContain('Carregando boletos');
    expect(tela.querySelector<HTMLButtonElement>('.atualizar-boletos-banco').disabled).toBeTrue();
    primeira.error({ status: 503 });
    fixture.detectChanges();
    const erro = tela.querySelector('.erro-boletos-banco');
    expect(erro.textContent).toContain('Não foi possível consultar');
    expect(tela.querySelector('.sem-boletos-banco')).toBeNull();
    expect(alerta.error).not.toHaveBeenCalled();
    expect(erro.querySelector('button').textContent).toContain('Tentar novamente');
    erro.querySelector('button').click();
    fixture.detectChanges();
    expect(tela.querySelector('.erro-boletos-banco')).toBeNull();
    expect(tela.querySelector('.sem-boletos-banco').textContent).toContain('A cobrança emite o boleto');

    tela.querySelector<HTMLButtonElement>('.atualizar-boletos-banco').click();
    fixture.detectChanges();
    expect(getBoletosBanco).toHaveBeenCalledTimes(3);
    expect(tela.querySelector('.sem-boletos-banco')).toBeNull();
    expect(tela.querySelector('.boleto-banco-card').textContent).toContain('001031');
    expect(tela.querySelector('.boletos-banco').textContent).not.toContain('Gerar boleto');
  });

  it('identifica os boletos em risco acima das abas e ordena e formata a lista', () => {
    const { tela, abrir, abas } = montar(of([
      boleto({ id: 3, nossoNumero: '001033', status: ' Cancelado ', adiantamentoDesfeito: true }),
      boleto(),
      boleto({ id: 2, nossoNumero: '001032', adiantamentoDesfeito: true, alerta: true }),
    ]));
    const aviso = tela.querySelector('.avisos-boletos-banco');
    expect(abas()[0].getAttribute('aria-selected')).toBe('true');
    expect(aviso.textContent).toContain('Boleto nº 001032');
    expect(aviso.textContent).toContain('Peça à cobrança para cancelar');
    expect(aviso.textContent).not.toContain('001033');

    abrir('Boletos');
    const cards = [...tela.querySelectorAll('.boleto-banco-card')];
    expect(cards.map(card => card.querySelector('h6').textContent.trim())).toEqual(['Boleto nº 001031', 'Boleto nº 001032', 'Boleto nº 001033']);
    expect(cards[0].textContent).toContain('20/01/2027');
    expect(cards[0].textContent).toContain('02/01/2027');
    expect(cards[0].querySelector('.boleto-banco-valor').textContent).toContain('1.250,00');
    expect(cards[1].classList.contains('boleto-banco-alerta')).toBeTrue();
    expect(cards[2].classList.contains('boleto-banco-cancelado')).toBeTrue();
    expect(cards[2].querySelector('.boleto-banco-status').textContent).toBe('Cancelado');
  });

  it('não acusa como ativo o boleto pago ou baixado, e o deixa entre os ativos e os cancelados', () => {
    const { tela, abrir } = montar(of([
      boleto({ id: 1, nossoNumero: 'C', status: 'Cancelado', adiantamentoDesfeito: true }),
      boleto({ id: 2, nossoNumero: 'B', status: 'Baixado', adiantamentoDesfeito: true, alerta: true }),
      boleto({ id: 3, nossoNumero: 'L', status: ' Liquidado no Cartão', adiantamentoDesfeito: true, alerta: true }),
      boleto({ id: 4, nossoNumero: 'R', status: 'Rejeitado', parcela: 2 }),
      boleto({ id: 5, nossoNumero: 'A', status: 'Aguardando Cancelamento', adiantamentoDesfeito: true, alerta: true }),
      boleto({ id: 6, nossoNumero: 'S', status: null, adiantamentoDesfeito: true, alerta: true }),
    ]));
    const avisados = [...tela.querySelectorAll('.avisos-boletos-banco li')].map(it => it.textContent.trim().slice(0, 11));
    expect(avisados).toEqual(['Boleto nº A', 'Boleto nº S']);
    abrir('Boletos');
    expect([...tela.querySelectorAll('.boleto-banco-card h6')].map(it => it.textContent.trim().slice(-1)).join('')).toBe('ASBLRC');
    expect(tela.querySelectorAll('.boleto-banco-alerta').length).toBe(2);
  });

  it('não oferece o PDF do boleto já baixado no banco de uma parcela ainda aberta', () => {
    const { tela, abrir } = montar(of([boleto({ status: 'Baixado' })]));
    abrir('Boletos');
    expect(tela.querySelector('.boleto-banco-card')).not.toBeNull();
    expect(tela.querySelector('.boletos-banco .boleto-pdf')).toBeNull();
  });

  it('oferece o PDF apenas para o boleto mais recente de uma parcela aberta e válida', () => {
    const { fixture, tela, abrir, boletoPdf, pdf } = montar(of([
      boleto(), boleto({ id: 2, nossoNumero: '001032' }),
      boleto({ id: 3, status: 'Cancelado' }),
      boleto({ id: 4, adiantamento: 24, adiantamentoDesfeito: true, alerta: true }),
      boleto({ id: 5, parcela: null }),
    ]));
    abrir('Boletos');
    const botoes = tela.querySelectorAll<HTMLButtonElement>('.boletos-banco .boleto-pdf');
    expect(botoes.length).toBe(1);
    expect(botoes[0].getAttribute('aria-label')).toBe('Fazer download do PDF do boleto nº 001032');
    botoes[0].click();
    expect(boletoPdf).toHaveBeenCalledOnceWith(700, 20, 1);
    expect(pdf.observed).toBeTrue();
    fixture.destroy();
    expect(pdf.observed).toBeFalse();
  });

  it('o botão do PDF é o mesmo nas duas abas: rótulo, ícone, estilo, descrição, espera e erro', () => {
    const { fixture, tela, abrir, boletoPdf, pdf, alerta } = montar(of([boleto()]));
    const botao = () => tela.querySelector<HTMLButtonElement>('.boleto-pdf');
    const visual = () => [botao().className, botao().title, botao().getAttribute('aria-label'), botao().textContent.trim(),
      botao().querySelector('i').className, botao().disabled, botao().getAttribute('aria-busy')];
    abrir('Adiantamentos');
    expect(tela.querySelectorAll('.boleto-card .boleto-pdf').length).toBe(1);
    const parado = visual();
    expect(parado.slice(1, 4)).toEqual(['Fazer download do PDF do boleto nº 001031', 'Fazer download do PDF do boleto nº 001031', 'Boleto em PDF']);
    expect(parado[4]).toContain('fa-file-pdf');
    botao().click(); fixture.detectChanges();
    const esperando = visual();
    expect(esperando[4]).toContain('fa-spin'); expect(esperando[5]).toBeTrue();
    abrir('Boletos');
    expect(tela.querySelectorAll('.boleto-banco-card .boleto-pdf').length).toBe(1);
    expect(visual()).toEqual(esperando);
    pdf.error({ status: 504 }); fixture.detectChanges();
    expect(visual()).toEqual(parado);
    expect(boletoPdf).toHaveBeenCalledOnceWith(700, 20, 1);
    expect(alerta.atencao).toHaveBeenCalledOnceWith('Não foi possível fazer o download do boleto em PDF. Tente de novo.');
  });

  it('sem o número do boleto, a descrição do PDF usa o adiantamento e a parcela', () => {
    const { tela, abrir } = montar(of([boleto({ nossoNumero: null })]));
    abrir('Adiantamentos');
    expect(tela.querySelector<HTMLButtonElement>('.boleto-pdf').title).toBe('Fazer download do PDF do boleto do adiantamento nº 100, parcela 1');
  });

  it('em Adiantamentos, o PDF só aparece com um boleto entregável da mesma parcela', () => {
    const casos: [string, Partial<BoletoBanco>, number][] = [['registrado', {}, 1], ['cancelado', { status: 'Cancelado' }, 0], ['liquidado', { status: 'Liquidado' }, 0],
      ['sem status', { status: null }, 0], ['outra parcela', { parcela: 2 }, 0], ['outro adiantamento', { adiantamento: 21 }, 0], ['desfeito', { adiantamentoDesfeito: true }, 0]];
    for (const [caso, campos, quantos] of casos) {
      TestBed.resetTestingModule();
      const { tela, abrir } = montar(of([boleto(campos)]));
      abrir('Adiantamentos');
      expect(tela.querySelector('.boleto-card')).withContext(caso).not.toBeNull();
      expect(tela.querySelectorAll('.boleto-pdf').length).withContext(caso).toBe(quantos);
    }
  });

  it('com a leitura dos boletos pendente ou com falha, Adiantamentos não mostra o PDF nem diz que não há boleto', () => {
    const releitura = new Subject<BoletoBanco[]>();
    const { fixture, tela, abrir, getBoletosBanco } = montar(of([boleto()]), releitura);
    abrir('Adiantamentos');
    expect(tela.querySelector('.boleto-pdf')).not.toBeNull();
    fixture.componentInstance.carregarBoletosBanco(); fixture.detectChanges();
    expect(tela.querySelector('.boleto-pdf')).toBeNull();
    releitura.error({ status: 503 }); fixture.detectChanges();
    expect(tela.querySelector('.boleto-pdf')).toBeNull();
    expect(tela.querySelector('.boleto-card').textContent).not.toMatch(/boleto/i);
    expect(getBoletosBanco).toHaveBeenCalledTimes(2);
    abrir('Boletos');
    expect(tela.querySelector('.erro-boletos-banco button').textContent).toContain('Tentar novamente');
  });

  it('cancela a consulta trocada, limpa o alerta anterior e cancela a leitura atual ao sair', () => {
    const antiga = new Subject<BoletoBanco[]>();
    const nova = new Subject<BoletoBanco[]>();
    const contratoAntigo = new Subject<VendaFutura>();
    const { fixture, tela, abrir, getBoletosBanco } = montar(of([boleto({ alerta: true })]), antiga, nova);
    spyOn(TestBed.inject(VendaFuturaService), 'get').and.returnValue(contratoAntigo);
    abrir('Boletos');
    tela.querySelector<HTMLButtonElement>('.atualizar-boletos-banco').click();
    expect(antiga.observed).toBeTrue();
    fixture.componentInstance.recarregar();
    expect(contratoAntigo.observed).toBeTrue();
    fixture.componentRef.setInput('selected', contrato(701));
    fixture.detectChanges();
    expect(getBoletosBanco).toHaveBeenCalledWith(701);
    expect(antiga.observed).toBeFalse();
    expect(contratoAntigo.observed).toBeFalse();
    antiga.next([boleto({ alerta: true })]);
    contratoAntigo.next(contrato(700));
    fixture.detectChanges();
    expect(fixture.componentInstance.selected.DocEntry).toBe(701);
    expect(tela.querySelector('.avisos-boletos-banco')).toBeNull();
    expect(tela.querySelector('.boleto-banco-card')).toBeNull();
    expect(nova.observed).toBeTrue();
    fixture.destroy();
    expect(nova.observed).toBeFalse();
  });

  it('deixa o 401 a cargo do interceptor sem renderizar uma lista vazia', () => {
    const { tela, abrir, alerta } = montar(throwError(() => ({ status: 401 })));
    abrir('Boletos');
    expect(tela.querySelector('.erro-boletos-banco')).toBeNull();
    expect(tela.querySelector('.sem-boletos-banco')).toBeNull();
    expect(alerta.error).not.toHaveBeenCalled();
  });

  it('relê os boletos após a troca e após a conclusão da geração de adiantamentos', () => {
    const { fixture, getBoletosBanco } = montar(of([]), of([]), of([]));
    fixture.debugElement.query(By.directive(TrocaTesteComponent)).componentInstance.eventoTrocou.emit();
    expect(getBoletosBanco).toHaveBeenCalledTimes(2);
    (fixture.componentInstance as any).concluirEmissao(700, []);
    expect(getBoletosBanco).toHaveBeenCalledTimes(3);
  });

  it('mantém a lista de adiantamentos com aviso se a releitura de fundo falhar', () => {
    const { fixture, tela, abrir, getByContrato } = montar(of([]), of([]));
    abrir('Adiantamentos');
    getByContrato.and.returnValue(throwError(() => ({ status: 504 })));
    (fixture.componentInstance as any).atualizarAdiantamentos(700, false);
    fixture.detectChanges();
    expect(tela.querySelector('.erro-adiantamentos').textContent).toContain('última consulta');
    expect(tela.querySelector('.boleto-card').textContent).toContain('#100');
    expect(tela.querySelector('.boleto-card .boleto-pdf')).toBeNull();
  });
});
