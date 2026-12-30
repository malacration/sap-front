import { Injectable } from '@angular/core';
import { Observable, lastValueFrom } from 'rxjs';
import Swal, { SweetAlertInput, SweetAlertOptions, SweetAlertResult } from 'sweetalert2';


@Injectable({
  providedIn: 'root'
})
export class AlertService {
    
    warning(): Promise<any> {
        return Swal.fire({
            title: 'Error!',
            text: 'Do you want to continue',
            icon: 'error',
            confirmButtonText: 'Ok'
          })
    }

    /** `focarCancelar`: o foco começa no botão de cancelar, então apertar Enter sem ler não confirma. */
    confirm(text : string = "Tem certeza que deseja continuar?", confirmar: string = "Confirmar", destrutiva = false, cancelar = 'Cancelar', focarCancelar = false): Promise<SweetAlertResult> {
        return Swal.fire({
            title: 'Atenção',
            text: text,
            icon: 'question',
            confirmButtonText: confirmar,
            cancelButtonText: cancelar,
            confirmButtonColor: destrutiva ? '#dc3545' : undefined,
            customClass: { htmlContainer: 'alert-preserve-lines' },
            showCancelButton : true,
            focusCancel: focarCancelar,
          })
    }

    /**
     * Confirmar (isConfirmed), negar (isDenied) ou, com `cancelar`, um terceiro botão "Cancelar". Esc e clicar fora
     * sempre fecham (dismiss). O foco começa no botão de negar, então apertar Enter sem ler escolhe a opção mais segura.
     */
    escolher(text: string, confirmar: string, negar: string, titulo: string = 'Atenção', cancelar: boolean = true): Promise<SweetAlertResult> {
        return Swal.fire({
            title: titulo,
            text,
            icon: 'warning',
            showDenyButton: true,
            showCancelButton: cancelar,
            confirmButtonText: confirmar,
            denyButtonText: negar,
            cancelButtonText: 'Cancelar',
            focusDeny: true,
            confirmButtonColor: '#dc3545',
            denyButtonColor: '#6c757d',
        })
    }

    confirmWithInput(
        text: string = 'Tem certeza? Informe um motivo:',
        input: SweetAlertInput = 'text',
        opts: Partial<SweetAlertOptions> = {},
        /** Confere a cada tecla: devolve o erro, ou null se o texto serve. Com erro, o botao de confirmar fica desligado. */
        validarAoDigitar?: (valor: string) => string | null
      ): Promise<SweetAlertResult<string>> {
        const {
          inputLabel,
          inputPlaceholder,
          inputValue,
          inputAttributes,
          ...rest
        } = opts ?? {};

        const mergedInputAttributes = {
          'aria-label': 'Campo de motivo',
          ...(inputAttributes ?? {})
        };

        return Swal.fire({
          title: 'Atenção',
          text,
          icon: 'question',
          input,                        // 'text' | 'textarea' | 'email' | 'number' | 'select' | 'radio' | 'password'
          inputLabel,
          inputPlaceholder: inputPlaceholder ?? 'Digite aqui...',
          inputValue: inputValue ?? '',
          inputAttributes: mergedInputAttributes,
          showCancelButton: true,
          confirmButtonText: 'Confirmar',
          cancelButtonText: 'Cancelar',
          reverseButtons: true,
          // Validação simples (obrigatório)
          preConfirm: (value) => {
            if (!value || String(value).trim() === '') {
              Swal.showValidationMessage('Este campo é obrigatório');
              return false as any;
            }
            return value as any; // value vai para result.value
          },
          ...(validarAoDigitar ? { didOpen: () => this.conferirAoDigitar(validarAoDigitar) } : {}),
          ...rest,
        } as SweetAlertOptions);
      }

    private conferirAoDigitar(validar: (valor: string) => string | null): void {
        const campo = Swal.getInput();
        const confirmar = Swal.getConfirmButton();
        if (!campo || !confirmar) return;
        const conferir = () => {
          const erro = validar(campo.value);
          confirmar.disabled = !!erro;
          // campo vazio ao abrir nao e erro de quem digitou: o botao desligado e o rotulo ja dizem a regra
          if (erro && campo.value) Swal.showValidationMessage(erro);
          else Swal.resetValidationMessage();
        };
        campo.addEventListener('input', conferir);
        conferir();
    }
      

    loading<T>(task: Promise<T> | Observable<T>) : Promise<T>{
        const swalInstance = Swal.fire({
            title: 'Carregando...',
            allowOutsideClick: false,
            allowEscapeKey: false,
            didOpen: () => {
                Swal.showLoading(null);
            }
        });

        const taskPromise = task instanceof Promise ? task : lastValueFrom(task);

        return taskPromise.finally(() => {
            if (Swal.isVisible() && Swal.getTitle()?.textContent == 'Carregando...') {
                Swal.close();
            }
        });
    }

    /** Fecha o diálogo aberto, como quem desiste. */
    fechar() : void { Swal.close(); }

    error(text : string, titulo : string = 'Erro!') : Promise<any> {
        return Swal.fire({
            title: titulo,
            text: text,
            icon: 'error',
            confirmButtonText: 'Ok',
            customClass: { htmlContainer: 'alert-preserve-lines' },
        })
    }

    /** Aviso ou recusa por regra de negocio; error() fica para falha. */
    atencao(text: string, titulo = 'Atenção'): Promise<any> {
        return Swal.fire({ title: titulo, text, icon: 'warning', confirmButtonText: 'Ok', customClass: { htmlContainer: 'alert-preserve-lines' } });
    }

    info(msg : string = 'Do you want to continue') : Promise<any>{
        return Swal.fire({
            title: 'Aviso',
            text: msg,
            icon: 'info',
            confirmButtonText: 'Ok',
            customClass: { htmlContainer: 'alert-preserve-lines' },
        })
    }
}
