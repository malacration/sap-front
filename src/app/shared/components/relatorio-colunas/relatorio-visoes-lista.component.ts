import { Observable, lastValueFrom } from 'rxjs';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnDestroy, OnInit, Output } from '@angular/core';
import { AlertService } from '../../service/alert.service';
import { mensagemErroVisao, validarNomeVisao } from './erros-visao';
import { aparar } from './formula';
import { LayoutRelatorio, VisaoDetalhe, VisaoRelatorio, VisaoResumo } from './relatorio-colunas.model';
import { RelatorioVisoesService } from './relatorio-visoes.service';

type SubAba = 'minhas' | 'publicas';

/**
 * Aba "Visualizações" do modal de colunas: minhas e publicas dos outros, com busca e as acoes de cada uma.
 * Quem muda o que a tela mostra (usar, previa, excluir a atual) avisa pelos outputs; esta lista nunca grava layout.
 */
@Component({
  selector: 'app-relatorio-visoes-lista',
  templateUrl: './relatorio-visoes-lista.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class RelatorioVisoesListaComponent implements OnInit, OnDestroy {
  @Input() relatorioId = '';
  /** Code da visualizacao que a tela mostra agora (padrao ou previa), para marcar na lista. */
  @Input() atualCode: string | null = null;
  /** Layout do editor para "Nova visualização" (null: o editor tem erro, nao da para criar). */
  @Input() layoutNova: LayoutRelatorio | null = null;
  /**
   * Chamada antes de trocar o que a tela mostra: o modal pergunta se pode descartar alteracoes nao salvas.
   * false = o usuario quer continuar editando.
   */
  @Input() liberar: () => Promise<boolean> = () => Promise.resolve(true);

  /** Antes de EXCLUIR `v`: se o editor tem alteracoes dessa visualizacao, o modal pergunta (false = continuar editando). */
  @Input() liberarExclusao: (v: VisaoResumo) => Promise<boolean> = () => Promise.resolve(true);

  /** Quem grava a padrao (o relatorio serializa as escritas); por padrao, o servico direto. */
  @Input() definirPadrao: (code: string | null) => Observable<VisaoRelatorio> = (code) => this.servico.definirPadrao(this.relatorioId, code);
  /** Outra escrita da padrao em andamento: "Usar como padrao" fica desabilitado. */
  @Input() padraoEmUso: () => boolean = () => false;

  /** O editor (Salvar/trocar de visualizacao) esta em andamento: nenhuma acao daqui comeca por cima dele. */
  @Input() editorOcupado: () => boolean = () => false;

  /** Virou a minha padrao (vinculada a original): o corpo completo do PUT /padrao. */
  @Output() usar = new EventEmitter<VisaoRelatorio>();
  /** Uma acao comecou/terminou: o modal bloqueia o editor enquanto ela dura. */
  @Output() ocupadoMudou = new EventEmitter<boolean>();
  /** Aplicada so na tela, sem gravar. */
  @Output() previsualizar = new EventEmitter<VisaoDetalhe>();
  /** Editar as colunas da visualizacao: o detalhe (layout + versao) vai para o editor; so ele grava, com a versao daqui. */
  @Output() editar = new EventEmitter<VisaoDetalhe>();
  /** Renomeada/visibilidade alterada: a resposta do PUT (visao + layout atual) para o modal decidir o que adotar. */
  @Output() atualizada = new EventEmitter<VisaoDetalhe>();
  /** Excluida: se era a atual ou a padrao, o modal fecha e a tela recarrega. */
  @Output() excluida = new EventEmitter<VisaoResumo>();

  aba: SubAba = 'minhas';
  busca = '';
  visoes: VisaoResumo[] = [];
  /** O backend cortou a lista de publicas. */
  truncada = false;
  carregando = false;
  /** Acao em andamento: bloqueia as demais. */
  ocupado = false;
  erro: string | null = null;
  info: string | null = null;

  /** Acao daqui em andamento ou o editor gravando: botoes desabilitados. */
  get travada(): boolean {
    return this.ocupado || this.editorOcupado();
  }

  constructor(private servico: RelatorioVisoesService, private alert: AlertService) {}

  /** O modal fechou/a tela saiu: respostas que chegam depois nao emitem nada. */
  private destruido = false;

  ngOnInit(): void {
    this.recarregar();
  }

  ngOnDestroy(): void {
    this.destruido = true;
  }

  recarregar(limparErro = true): void {
    this.carregando = true;
    if (limparErro) this.erro = null;
    this.servico.listar(this.relatorioId).subscribe({
      next: (lista) => {
        this.visoes = lista?.visoes ?? [];
        this.truncada = !!lista?.truncada;
        this.carregando = false;
      },
      error: (e) => {
        this.carregando = false;
        this.erro = mensagemErroVisao(e, 'Não foi possível carregar as visualizações.');
      },
    });
  }

  get minhas(): VisaoResumo[] {
    return this.filtrar(this.visoes.filter((it) => it.minha));
  }

  get publicas(): VisaoResumo[] {
    return this.filtrar(this.visoes.filter((it) => !it.minha && it.visibilidade == 'PUBLICA'));
  }

  get exibidas(): VisaoResumo[] {
    return this.aba == 'minhas' ? this.minhas : this.publicas;
  }

  private filtrar(lista: VisaoResumo[]): VisaoResumo[] {
    const termo = this.busca.trim().toLowerCase();
    return termo ? lista.filter((it) => `${it.nome} ${it.donoNome}`.toLowerCase().includes(termo)) : lista;
  }

  escolherAba(aba: SubAba): void {
    this.aba = aba;
  }

  /** Teclado das abas: setas, Home e End. */
  aoTeclarAba(evento: KeyboardEvent): void {
    const abas: SubAba[] = ['minhas', 'publicas'];
    const atual = abas.indexOf(this.aba);
    const destino = evento.key == 'ArrowRight' ? (atual + 1) % 2 : evento.key == 'ArrowLeft' ? (atual + 1) % 2 : evento.key == 'Home' ? 0 : evento.key == 'End' ? 1 : -1;
    if (destino < 0) return;
    evento.preventDefault();
    this.aba = abas[destino];
    setTimeout(() => (document.getElementById('visoes-aba-' + this.aba) as HTMLElement | null)?.focus());
  }

  // ---------- acoes ----------

  /** Pergunta em andamento (descartar alteracoes, confirmar exclusao): antes do bloqueio. */
  private perguntando = false;

  /**
   * Roda uma acao com o bloqueio e a mensagem de erro padrao. `antes` (descartar alteracoes, confirmar) roda ANTES de travar:
   * travado o modal recusa fechar, e a pergunta nao pode ser cancelada pelo proprio lock. false = o usuario desistiu.
   */
  private async executar(acao: () => Promise<void>, padrao: string, antes?: () => Promise<boolean>): Promise<void> {
    if (this.travada || this.perguntando) return;
    this.erro = null;
    this.info = null;
    if (antes) {
      this.perguntando = true;
      try {
        // Revalida depois da pergunta: o editor pode ter comecado a gravar enquanto ela estava aberta.
        if (!(await antes()) || this.destruido || this.editorOcupado()) return;
      } catch (e) {
        if (!this.destruido) this.erro = mensagemErroVisao(e, padrao);
        return;
      } finally {
        this.perguntando = false;
      }
    }
    this.ocupado = true;
    this.ocupadoMudou.emit(true);
    try {
      await acao();
    } catch (e) {
      if (this.destruido) return;
      this.erro = mensagemErroVisao(e, padrao);
      // 404/409: a lista estava velha.
      if ((e as any)?.status == 404 || (e as any)?.status == 409) this.recarregar(false);
    } finally {
      this.ocupado = false;
      if (!this.destruido) this.ocupadoMudou.emit(false);
    }
  }

  private pedirNome(titulo: string, valor = ''): Promise<string | null> {
    return this.alert
      .confirmWithInput(titulo, 'text', { inputLabel: 'Nome da visualização', inputValue: valor, confirmButtonText: 'Salvar' })
      .then((r) => {
        if (!r.isConfirmed) return null;
        const nome = aparar(String(r.value));
        const invalido = validarNomeVisao(nome);
        if (invalido) throw { status: 400, error: { mensagem: invalido } };
        return nome;
      });
  }

  /** Versao que a lista mostra (a que o usuario viu); sem ela, a atual do detalhe. */
  private async versaoDe(v: VisaoResumo): Promise<number> {
    return v.versao ?? (await this.promessa(this.servico.obter(this.relatorioId, v.code))).visao.versao ?? 0;
  }

  usarComoPadrao(v: VisaoResumo): Promise<void> {
    return this.executar(async () => {
      // O PUT /padrao responde o corpo do GET /minha: ja traz a visualizacao, o layout e (limpo) o aviso.
      let minha = await this.promessa(this.definirPadrao(v.code));
      if (this.destruido) return;
      if (!minha?.visao) {
        const detalhe = await this.promessa(this.servico.obter(this.relatorioId, v.code));
        minha = { ...minha, catalogo: detalhe.catalogo, layout: detalhe.layout, visao: detalhe.visao };
      }
      if (this.destruido) return;
      this.usar.emit(minha);
      this.recarregar();
    }, 'Não foi possível definir a visualização como padrão.', () => this.liberar());
  }

  pre(v: VisaoResumo): Promise<void> {
    return this.executar(async () => {
      const detalhe = await this.promessa(this.servico.obter(this.relatorioId, v.code));
      if (!this.destruido) this.previsualizar.emit(detalhe);
    }, 'Não foi possível abrir a visualização.', () => this.liberar());
  }

  editarVisao(v: VisaoResumo): Promise<void> {
    return this.executar(async () => {
      const detalhe = await this.promessa(this.servico.obter(this.relatorioId, v.code));
      if (!this.destruido) this.editar.emit(detalhe);
    }, 'Não foi possível abrir a visualização para edição.', () => this.liberar());
  }

  copiar(v: VisaoResumo): Promise<void> {
    return this.executar(async () => {
      const nome = await this.pedirNome('Nome da cópia', `${v.nome} (cópia)`);
      if (!nome) return;
      await this.promessa(this.servico.copiar(this.relatorioId, v.code, nome));
      if (this.destruido) return;
      this.aba = 'minhas';
      this.info = `Cópia "${nome}" criada em Minhas. Ela é só sua e não muda quando a original mudar.`;
      this.recarregar();
    }, 'Não foi possível copiar a visualização.');
  }

  renomear(v: VisaoResumo): Promise<void> {
    return this.executar(async () => {
      const nome = await this.pedirNome('Novo nome', v.nome);
      if (!nome || nome == v.nome) return;
      const salvo = await this.promessa(this.servico.atualizar(this.relatorioId, v.code, { versao: await this.versaoDe(v), nome }));
      if (this.destruido) return;
      this.atualizada.emit(salvo?.visao ? salvo : ({ catalogo: { id: '', campos: [] }, visao: { ...v, nome } } as VisaoDetalhe));
      this.recarregar();
    }, 'Não foi possível renomear a visualização.');
  }

  /** So o dono. Tornar privada tira dos outros usuarios que a usam como padrao (eles veem um aviso). */
  alternarVisibilidade(v: VisaoResumo): Promise<void> {
    return this.executar(async () => {
      const nova = v.visibilidade == 'PUBLICA' ? 'PRIVADA' : 'PUBLICA';
      if (nova == 'PRIVADA') {
        const r = await this.alert.confirm('Quem usa esta visualização como padrão volta ao padrão do sistema. Tornar privada?');
        if (!r.isConfirmed) return;
      }
      const salvo = await this.promessa(this.servico.atualizar(this.relatorioId, v.code, { versao: await this.versaoDe(v), visibilidade: nova }));
      if (this.destruido) return;
      this.atualizada.emit(salvo?.visao ? salvo : ({ catalogo: { id: '', campos: [] }, visao: { ...v, visibilidade: nova } } as VisaoDetalhe));
      this.recarregar();
    }, 'Não foi possível alterar a visibilidade.');
  }

  excluirVisao(v: VisaoResumo): Promise<void> {
    return this.executar(
      async () => {
        await this.promessa(this.servico.excluir(this.relatorioId, v.code));
        if (this.destruido) return;
        this.excluida.emit(v);
        this.recarregar();
      },
      'Não foi possível excluir a visualização.',
      async () => {
        const r = await this.alert.confirm(`Excluir a visualização "${v.nome}"? Não dá para desfazer.`);
        // Alteracoes nao salvas do editor nessa mesma visualizacao: pergunta ANTES do DELETE (e antes de travar).
        return !!r.isConfirmed && (await this.liberarExclusao(v));
      }
    );
  }

  /** Cria uma privada com as colunas que estao no editor agora. */
  nova(): Promise<void> {
    return this.executar(async () => {
      if (!this.layoutNova) return;
      const nome = await this.pedirNome('Nome da nova visualização');
      if (!nome) return;
      await this.promessa(this.servico.criar(this.relatorioId, { nome, visibilidade: 'PRIVADA', layout: this.layoutNova }));
      if (this.destruido) return;
      this.aba = 'minhas';
      this.info = `Visualização "${nome}" criada em Minhas, privada. Use "Usar como padrão" para aplicá-la.`;
      this.recarregar();
    }, 'Não foi possível criar a visualização.');
  }

  private promessa<T>(o: Observable<T>): Promise<T> {
    return lastValueFrom(o, { defaultValue: undefined as T });
  }

  trackPorCode(_: number, v: VisaoResumo): string {
    return v.code;
  }
}
