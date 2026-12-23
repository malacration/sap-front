import { Observable, timer } from 'rxjs';
import { exhaustMap, filter, take, timeout } from 'rxjs/operators';
import { OperacaoContrato } from './adiantamento-contrato.service';

/**
 * Consulta a operacao ate ela terminar (CONCLUIDO ou ERRO); desiste com erro depois de `limiteMs`.
 * exhaustMap: uma consulta lenta termina antes da proxima (switchMap a cancelava a cada intervalo).
 */
export function aguardarOperacao(
  consultar: () => Observable<OperacaoContrato | null>, intervaloMs = 2000, limiteMs = 180000,
): Observable<OperacaoContrato> {
  return timer(0, intervaloMs).pipe(
    exhaustMap(consultar),
    filter((op): op is OperacaoContrato => op?.situacao === 'CONCLUIDO' || op?.situacao === 'ERRO'),
    take(1),
    timeout(limiteMs),
  );
}

/**
 * Falha inesperada no servidor: a operacao pode ter gravado. A tela avisa para conferir, com texto proprio: o do servidor
 * traz o erro tecnico. Operacao guardada antes do codigo existir so se reconhece pelo texto.
 */
export function resultadoDesconhecido(op: Pick<OperacaoContrato, 'codigo' | 'mensagem'>): boolean {
  return op.codigo ? op.codigo === 'RESULTADO_DESCONHECIDO' : !!op.mensagem?.startsWith('Resultado desconhecido');
}
