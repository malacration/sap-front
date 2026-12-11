/** Texto do backend por `erro` ({erro, mensagem}); o 409 tem tres sentidos. */
const POR_ERRO: Record<string, string> = {
  nome_em_uso: 'Já existe uma visualização sua com esse nome.',
  versao_conflitante: 'Alguém alterou esta visualização. Recarregue para ver a versão atual e refaça a alteração.',
  visao_inexistente: 'Esta visualização não existe mais: foi excluída ou deixou de ser pública. Atualize a lista.',
  padrao_alterado: 'A visualização padrão mudou em outra aba. Recarregue.',
  sem_permissao: 'Você não tem permissão para esta visualização.',
};

/** Mensagem em PT-BR para um erro HTTP das visualizacoes. */
export function mensagemErroVisao(e: any, padrao = 'Não foi possível concluir a operação.'): string {
  const porCodigo = POR_ERRO[e?.error?.erro];
  if (porCodigo) return porCodigo;
  switch (e?.status) {
    case 403:
      return POR_ERRO['sem_permissao'];
    case 404:
      return POR_ERRO['visao_inexistente'];
    case 409:
      // visao_desativada e afins: o backend explica; sem texto dele, o caso mais comum.
      return e?.error?.mensagem || POR_ERRO['versao_conflitante'];
    default:
      return e?.error?.mensagem || e?.error?.message || padrao;
  }
}

/** Nome de visualizacao: aparado, 1 a 60, sem controle nem caractere invisivel (o backend valida igual). */
export function validarNomeVisao(nome: string): string | null {
  if (!nome) return 'Dê um nome à visualização.';
  if (nome.length > 60) return 'O nome passa de 60 caracteres.';
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(nome)) return 'O nome não pode ter caracteres de controle ou invisíveis.';
  return null;
}
