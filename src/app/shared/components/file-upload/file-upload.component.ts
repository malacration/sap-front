
import { Component, Output, EventEmitter, ChangeDetectionStrategy } from '@angular/core';


@Component({
    selector: 'file-upload',
    templateUrl: "file-upload.component.html",
    styleUrls: ["file-upload.component.scss"],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class FileUploadComponent {

    
    files : Array<any> = [];
    currentFile : any

    nameSelectedFile: string = "Escolher arquivo";
    newName : string

    @Output()
    filesOutput = new EventEmitter<Array<any>>();

    /** Arquivo escolhido sem clicar em Confirmar: quem envia o formulario inclui, senao ele ficaria de fora sem aviso. */
    incluirEscolhido(){
        this.getNewFile();
    }

    getNewFile(){
        if(!this.currentFile) return;
        if(this.newName){
            var file = this.currentFile;
            var blob = file.slice(0, file.size,this.currentFile.type); 
            this.currentFile = new File([blob], this.newName,{type: this.currentFile.type});
        }
        this.newName = undefined;
        this.files.push(this.currentFile);
        this.nameSelectedFile = "Escolher arquivo"
        this.currentFile = null;
        this.filesOutput.emit(this.files)
    }

    selectFile(event) {
        // cancelar a escolha no navegador esvazia o campo
        this.currentFile = event.target.files[0] ?? null;
        this.nameSelectedFile = this.currentFile?.name ?? "Escolher arquivo"
    }

    removeFile(index){
        this.files.splice(index,1);
    }
}
