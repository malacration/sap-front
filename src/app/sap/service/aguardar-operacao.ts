import { computed, signal } from '@angular/core';
import { defer, Observable, throwError, timer } from 'rxjs';
import { exhaustMap, filter, finalize, retry, take, timeout } from 'rxjs/operators';
import { OperacaoContrato } from './adiantamento-contrato.service';

/** O servidor respondeu antes do limite do proxy e continua lendo o SAP. */
export const emAndamento = (err: any): boolean => err?.error?.codigo === 'EM_ANDAMENTO';

const repetindo = signal(0);
/** Alguma leitura ja recebeu EM_ANDAMENTO e ainda repete: a area de carregamento explica a demora (app-sap-lento). */
export const sapLento = computed(() => repetindo() > 0);

/** O corpo de uma previa repetida: o formulario pode mudar entre uma tentativa e outra, e o pedido tem de ser o mesmo. */
export const copiaDoPedido = <T>(pedido: T): T => JSON.parse(JSON.stringify(pedido));

/** Repetir o mesmo pedido espera pela mesma leitura; so EM_ANDAMENTO repete, qualquer outro erro segue para a tela. */
export const aguardarPrevia = <T>(consulta: Observable<T>): Observable<T> => defer(() => {
  let contada = false;
  return consulta.pipe(
    retry({ count: 5, delay: (err, vez) => {
      if (!emAndamento(err)) return throwError(() => err);
      if (!contada) { contada = true; repetindo.update(n => n + 1); }
      // a maioria das leituras lentas passa pouco do limite: a primeira repeticao vem logo
      return timer(vez === 1 ? 500 : 2000);
    } }),
    // resposta, erro ou cancelamento
    finalize(() => { if (contada) repetindo.update(n => n - 1); }));
});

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
