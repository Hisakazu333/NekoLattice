# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Envía archivos, carpetas y texto entre Mac y PC con Windows. En la misma red local, los equipos se comunican directamente, sin cuenta ni almacenamiento en la nube.

[Descargar](https://github.com/Hisakazu333/NekoLattice/releases) · [Guía en inglés](docs/guides/transfer.en.md) · [Cómo contribuir](CONTRIBUTING.md)

## Instalación

Instala la [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1) en ambos equipos. Esta versión se llama **NekoDrop** y su interfaz está en chino simplificado.

| Equipo | Instalador |
| --- | --- |
| Mac con chip de Apple | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac con procesador Intel | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 u 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Descarga los instaladores solo desde las [publicaciones de este repositorio](https://github.com/Hisakazu333/NekoLattice/releases). Los de la v0.1.1 no están firmados. Compara su suma de verificación con la de `SHA256SUMS.txt` de esa versión.
> El sitio `neko-drop[.]com` suplanta al proyecto. No ejecutes archivos de ese sitio ni ignores las advertencias del sistema. Consulta el [aviso #270](https://github.com/Hisakazu333/NekoLattice/issues/270).

NekoDrop v0.1.1 no busca actualizaciones. Antes de pasar a NekoLattice, consulta la [guía para actualizar a la v0.2.0](docs/release-notes/v0.2.0.md#upgrading-from-nekodrop) (en inglés).

## Enviar un archivo

1. Conecta los dos equipos a la misma red local. En el de destino, activa la recepción y copia el código de conexión de la red local (局域网连接码) en Ajustes (设置). Compártelo en privado.
2. En el equipo de origen, elige **通过连接码发送** (enviar por código), pega el código y selecciona un archivo. En la v0.1.1, el dispositivo seleccionado tiene prioridad. Coloca el puntero sobre el botón de envío y continúa solo si aparece **通过连接码发送**.
3. En el equipo de destino, comprueba quién envía el archivo, su nombre y su tamaño. Pulsa **接收** (aceptar). La carpeta de destino se indica en Ajustes.

El código no empareja los equipos. Si ya están emparejados, puedes arrastrar el archivo al nombre del otro equipo en la barra lateral.

Para usar redes distintas, activa la recepción entre redes en el destino y utiliza el código correspondiente. El emisor de la v0.1.1 puede contactar con n0 aunque el receptor elija la conexión directa. Los servidores públicos de retransmisión solo reenvían datos cifrados, pero ven las direcciones IP y las horas de conexión.

## Versión de desarrollo

![Work Mac con Studio PC seleccionado para el envío](docs/assets/desktop/es.png)

En este ejemplo, Studio PC también ha compartido la carpeta `Design`. Para enviar archivos no hace falta compartir ninguna carpeta.

El [espacio de trabajo remoto](docs/dev/REMOTE_WORKSPACE.md) es experimental y solo funciona en la red local. El equipo que comparte la carpeta autoriza a cada dispositivo por separado. El permiso predeterminado es de solo lectura y caduca al salir de la aplicación en ese equipo. La terminal aislada requiere otra autorización.

Instala Rust estable, Node.js 22 LTS y los [requisitos de Tauri 2](https://v2.tauri.app/start/prerequisites/). Ejecuta estos comandos en la raíz del repositorio.

```sh
npm ci
npm run tauri dev
```

Al [informar de un problema](https://github.com/Hisakazu333/NekoLattice/issues/new/choose), incluye el sistema, la versión y los pasos para reproducirlo. Comunica las vulnerabilidades [en privado](SECURITY.md). Dirige las solicitudes de incorporación a `develop`.

[Documentación](docs/README.md) · [Funciones disponibles](docs/product/STATUS.md) · [Apache-2.0](LICENSE) · [Licencias de terceros](THIRD_PARTY_NOTICES.md)
