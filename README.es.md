# NekoLattice

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [Русский](README.ru.md) · [Español](README.es.md) · [Português (Brasil)](README.pt-BR.md)

Envía archivos, carpetas y texto entre Mac y PC con Windows. En la misma red local, los equipos se comunican directamente, sin cuenta ni almacenamiento en la nube.

[Descargar](https://github.com/Hisakazu333/NekoLattice/releases) · [Guía en inglés](docs/guides/transfer.en.md) · [Cómo contribuir](CONTRIBUTING.md)

## Instalación

Instala la aplicación en ambos equipos. Cuando se publicó la [v0.1.1](https://github.com/Hisakazu333/NekoLattice/releases/tag/v0.1.1), el proyecto aún se llamaba **NekoDrop**.

| Equipo | Instalador |
| --- | --- |
| Mac con chip de Apple | `NekoDrop_0.1.1_aarch64.dmg` |
| Mac con procesador Intel | `NekoDrop_0.1.1_x64.dmg` |
| Windows 10 u 11, x64 | `NekoDrop_0.1.1_x64-setup.exe` |

> [!CAUTION]
> Descarga los instaladores solo desde las [publicaciones de este repositorio](https://github.com/Hisakazu333/NekoLattice/releases). Los de la v0.1.1 no están firmados. Compara su suma de verificación con la de `SHA256SUMS.txt` de esa versión.
> El sitio `neko-drop[.]com` suplanta al proyecto. No ejecutes archivos de ese sitio ni ignores las advertencias del sistema. Consulta el [aviso #270](https://github.com/Hisakazu333/NekoLattice/issues/270).

## Enviar un archivo

1. Abre la aplicación y activa la recepción en ambos equipos. Comprueba la carpeta de destino en el que recibirá el archivo.
2. Selecciona el otro equipo y solicita el emparejamiento. Acepta solo si ambas pantallas muestran el mismo código.
3. Arrastra el archivo al nombre del otro equipo en la barra lateral. En el destino, comprueba el nombre y el tamaño del archivo y acepta la transferencia.

¿No aparece el otro equipo? Copia el código de conexión de sus ajustes y pégalo en el equipo que envía el archivo. Así puedes hacer un envío sin emparejarlos.

Si están en redes distintas, activa la recepción entre redes en el destino y comparte el código en privado. El servicio público de retransmisión de n0 solo reenvía datos cifrados, pero puede ver las direcciones IP y las horas de conexión.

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
