# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Envie arquivos, pastas e texto entre Macs e PCs com Windows. Na mesma rede local, os computadores trocam arquivos diretamente, sem criar conta nem enviar dados para a nuvem.

[Baixar](https://github.com/Hisakazu333/NekoLattice/releases) · [Guia em inglês](docs/guides/transfer.en.md) · [Como contribuir](CONTRIBUTING.md)

## Instalação

Instale a [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) nos dois computadores. Essa versão se chama **NekoDrop** e a interface está em chinês simplificado.

| Computador | Instalador |
| --- | --- |
| Mac com chip da Apple | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac com processador Intel | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 ou 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Baixe os arquivos apenas na [página de versões deste repositório](https://github.com/Hisakazu333/NekoLattice/releases). Os instaladores da v0.1.1 não têm assinatura digital. Confira o hash no arquivo `SHA256SUMS.txt` da mesma versão.
> O site `neko-drop[.]com` se passa pelo projeto. Não execute arquivos de lá nem ignore os alertas do sistema. Veja o [aviso #270](https://github.com/Hisakazu333/NekoLattice/issues/270).

O NekoDrop v0.1.1 não verifica se há atualizações. Antes de migrar para o NekoLattice, leia as [instruções de atualização para a v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (em inglês).

## Envie um arquivo

1. Conecte os dois computadores à mesma rede local. No destino, ative o recebimento e copie o código de conexão da rede local (局域网连接码) em Configurações (设置). Compartilhe o código em particular.
2. Na origem, escolha **通过连接码发送** (enviar por código), cole o código e selecione um arquivo. Na v0.1.1, o dispositivo selecionado tem prioridade. Passe o mouse sobre o botão de envio e só clique se a dica mostrar **通过连接码发送**.
3. No destino, confira o remetente, o nome e o tamanho do arquivo. Clique em **接收** (aceitar). A pasta de destino aparece em Configurações.

O código não faz o pareamento. Se os computadores já estiverem pareados, arraste o arquivo para o nome do outro computador na barra lateral.

Se as redes forem diferentes, ative o recebimento entre redes no destino e use o código correspondente. Mesmo que o destinatário escolha a conexão direta, o remetente com a v0.1.1 pode se conectar à n0. Os relays públicos encaminham apenas dados criptografados, mas veem endereços IP e horários de conexão.

## Versão em desenvolvimento

![Work Mac com o Studio PC selecionado para receber arquivos](docs/assets/desktop/pt-BR.png)

Neste exemplo, o Studio PC também compartilhou a pasta `Design`. Para enviar arquivos, você não precisa compartilhar uma pasta.

O [espaço de trabalho remoto](docs/dev/REMOTE_WORKSPACE.md) é experimental e funciona apenas na rede local. Quem compartilha escolhe a pasta e autoriza cada dispositivo. Por padrão, o acesso é somente para leitura e termina quando o aplicativo é encerrado no computador que compartilha a pasta. O terminal isolado exige autorização à parte.

Instale o Rust estável, o Node.js 22 LTS e os [pré-requisitos do Tauri 2](https://v2.tauri.app/start/prerequisites/). Na raiz do repositório, execute os comandos abaixo.

```sh
npm ci
npm run tauri dev
```

Ao [relatar um problema](https://github.com/Hisakazu333/NekoLattice/issues/new/choose), informe o sistema, a versão do aplicativo e como reproduzir o erro. Comunique vulnerabilidades [em particular](SECURITY.md). Abra pull requests para `develop`.

[Documentação](docs/README.md) · [Recursos disponíveis](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [Licenças de terceiros](THIRD_PARTY_NOTICES.md)
