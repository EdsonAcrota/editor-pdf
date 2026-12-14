# Pliego · Editor de PDF para Windows

Edita texto, organiza páginas, rellena formularios y convierte escaneos en texto editable. Pliego abre en el navegador y procesa el PDF en tu equipo. Incluye dos documentos de ejemplo y OCR en español e inglés.

![Pliego 3.1 con un documento abierto y la barra de herramientas visible](capturas/Herramientas.png)

## Cómo abrir Pliego en Windows

Instala **Python 3.12**, **Node.js 22.12 o posterior** y **Git**. Abre PowerShell y ejecuta:

```powershell
git clone https://github.com/jceronch1/editor-pdf.git
Set-Location editor-pdf
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe app.py --server --port 5191
```

Abre el [ejemplo Taller de arquitectura](http://127.0.0.1:5191/?ejemplo=estructura) en el navegador. Mantén PowerShell abierto mientras editas. Pulsa **Ctrl+C** en PowerShell para cerrar el servidor.

## Edita y guarda tu primer PDF

1. Pulsa **Abrir PDF** o arrastra el archivo a la ventana.
2. Haz clic en el texto que quieres cambiar. Usa **Propiedades** para ajustar la fuente, el tamaño o el color. Pulsa **Añadir texto** para insertar un cuadro nuevo.
3. Pulsa **Vista previa** para revisar la página y **Exportar PDF** para guardar una copia con los cambios. Si vas a seguir editando después, guarda un **proyecto editable** desde el menú de exportación.

### Usar herramientas en el mismo documento

Desde la barra puedes unir archivos, extraer o girar páginas, numerarlas, insertar una marca de agua, proteger y comprimir. Por ejemplo, para numerar las primeras tres páginas, pulsa **Numerar páginas**, escribe `1-3` en **Páginas** y pulsa **Aplicar al PDF**. Sigue trabajando en la misma pestaña y exporta al terminar. **Ctrl+Z** deshace la última operación.

### Editar un escaneo o una foto

1. Abre el PDF escaneado. Para trabajar con un JPG o PNG, crea primero una página e insértalo con **Imagen**.
2. Pulsa **OCR**, elige la página y el idioma, y selecciona **Reconocer texto**.
3. Corrige el texto detectado y comprueba el resultado en **Vista previa**. Para rótulos sobre una foto, prueba el fondo **Fotografía o textura**.

### Probar tablas y formularios

En el ejemplo **Taller de arquitectura**, ve a la página 2 y abre **Estructura → Tablas**. Completa la celda vacía de «Vistas interiores» con `400.000` y pulsa **Aplicar cambios**. En la página 3, **Estructura → Formularios** permite cambiar el responsable y la modalidad de la reunión. Los controles compatibles siguen siendo interactivos en el PDF exportado.

### Usar el asistente de IA

Abre **Asistente IA → Configurar IA**. Con Ollama abierto, selecciona uno de los modelos instalados **En este equipo**. También puedes elegir OpenAI, Claude, Gemini, DeepSeek u OpenRouter e introducir tu propia clave. Pliego muestra el texto seleccionado y pide confirmación antes de enviarlo a un proveedor en la nube.

## Pantallazos

| Tablas editables | Formularios interactivos |
| --- | --- |
| ![Edición de un importe en una tabla](capturas/Tabla.png) | ![Formulario con campos y opciones](capturas/Formulario.png) |

| OCR sobre una imagen insertada | Herramientas aplicadas al PDF |
| --- | --- |
| ![Texto reconocido y corregido](capturas/OCR-imagen.png) | ![Opciones para añadir una marca de agua](capturas/Aplicar.png) |

## Compilar el ejecutable

Después de preparar el proyecto, ejecuta estos comandos en PowerShell. El archivo generado queda en `dist/Pliego 3.1.exe`.

```powershell
.\.venv\Scripts\python.exe -m pip install pyinstaller==6.22.3
.\.venv\Scripts\python.exe build.py
```

El [manual completo](docs/MANUAL.md) cubre atajos, columnas, pruebas y configuración. También puedes consultar la [investigación técnica](INVESTIGACION.md) y los [créditos de las imágenes](assets/fotos/CREDITOS.md).

## Licencias

El repositorio conserva su [licencia MIT](LICENSE). PyMuPDF, el motor PDF, se ofrece bajo AGPL o licencia comercial. Si distribuyes un ejecutable que lo incorpora, revisa las condiciones aplicables. Los datos de OCR conservan su [licencia Apache 2.0](assets/ocr/LICENSE). [Licencia de PyMuPDF](https://pymupdf.readthedocs.io/en/latest/about.html)
