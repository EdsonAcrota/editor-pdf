# Pliego 4.1.2 · Editor de PDF para Windows

En lectura, Pliego reúne los fragmentos de una palabra cuando el PDF cambia de fuente dentro de ella. Esto permite seleccionar, traducir y anotar palabras con ligaduras como «fi» sin modificar el texto original. La prueba de regresión se ejecuta con `node tests/seleccion.mjs` tras compilar la interfaz.

### [Abrir Pliego Web en GitHub Pages](https://edsonacrota.github.io/editor-pdf/)

La versión web funciona sin instalar en navegadores modernos. Abre varios PDF locales, permite leer, medir, anotar, exportar Markdown y JSON, extraer, combinar, invertir y girar páginas, numerarlas y añadir encabezados y marcas de agua. Los PDF se procesan en el dispositivo. Las notas se guardan en el navegador. La traducción en línea requiere activación y envía a Google solo las selecciones que no resuelve el diccionario local.

En un PDF editable, abre **Sellos → Añadir foto del sello**. El navegador elimina el papel blanco, recorta la tinta y guarda un PNG transparente en la biblioteca local de ese navegador. Puedes descargar el PNG, renombrarlo o eliminarlo. Elige la posición, el ancho, la opacidad y los desplazamientos en milímetros. **Descargar PDF sellado** crea una copia de todas las páginas y coloca el sello en las indicadas. Un sello gráfico no es una firma digital.

Usa la versión de escritorio para editar texto existente, usar OCR, formularios y el asistente IA o crear copias editables de archivos firmados. En la web los documentos detectados como firmados o protegidos se abren en lectura. Las copias de páginas pueden perder formularios y marcadores.

Con Node.js 24 y las dependencias instaladas con `npm ci`, ejecuta `npm run build:pages`. Publica únicamente el contenido de `tmp/pages/editor-pdf/` en la raíz de la rama `gh-pages`. Para probarlo localmente ejecuta `python -m http.server 5291 --bind 127.0.0.1 --directory tmp/pages` y, en otra terminal, `node tests/pages.mjs`.

**PDF firmados** se abren en modo de solo lectura. **Descargar original** conserva los bytes del archivo recibido. **Editar una copia** crea otra pestaña con un PDF sin firma. Pliego detecta las firmas sin comprobar su validez criptográfica.

Este fork de [Pliego](https://github.com/jceronch1/editor-pdf) incorpora un administrador de sellos, marcas de agua con imágenes, encabezados e inversión del orden de las páginas. El PDF y las fotos se procesan en tu equipo.

![Lectura continua con varios archivos abiertos](capturas/Lectura.png)

### Leer, anotar y medir

- Selecciona varios archivos en **Abrir PDF** o arrástralos juntos para abrirlos en pestañas. Desplázate con la rueda o elige **Lectura → Mano**. La chincheta de **Páginas** permite fijar o soltar el panel.
- Haz doble clic en una palabra inglesa o selecciona una frase o un párrafo. La traducción aparece en el margen derecho o, en ventanas estrechas, debajo del visor. Puedes seguir leyendo sin cerrar la tarjeta. Los altavoces reproducen el original o la traducción.
- El diccionario [FreeDict + WikDict](public/assets/eng-es.txt) funciona en el equipo. Si no hay una entrada local, Pliego envía solo el texto seleccionado a Google Translate. Para leer documentos confidenciales, desactiva la traducción automática con el icono de idiomas antes de seleccionar texto.
- Abre **Herramientas** arriba a la derecha para acceder a edición, páginas, marcas y opciones del documento. En lectura, la barra vertical mantiene a mano la selección, el desplazamiento, la traducción, la medición y las notas.
- En Windows, **Guardar cambios** (Ctrl+S) incorpora los comentarios y resaltados al PDF. **Guardar como** (Ctrl+Mayús+S) crea una copia. Al guardar una nota se actualiza `nombre.notas.md` junto al PDF abierto desde el Explorador o el selector de Windows. Los PDF firmados se guardan en una copia sin firma.
- **Notas** abre una tarjeta flotante con búsqueda, colores y citas. Usa **Markdown** para descargar un archivo `*.notas.md` que tu IA pueda leer junto al PDF. **Vincular .md** mantiene ese archivo al día durante la lectura en navegadores compatibles. **Exportar JSON** crea una copia que puedes importar en Pliego.
- **Medir** abre una paleta flotante. Arrástrala por el título para despejar el plano. Marca dos puntos, escribe la distancia real, elige la unidad y pulsa **Fijar escala**. Marca otros dos puntos para medir.

### Preparar hojas y formularios

Usa **Dividir hojas → Izquierda y derecha → A4** para convertir dos A5 juntas en dos A4. Usa **Recortar** para dibujar el área que quieres conservar, o **Tamaño de página** para ajustar un documento combinado a A3, A4 o A5.

En **Estructura → Formularios → Detectar campos de esta página**, revisa las sugerencias y pulsa **Aplicar cambios** para generar campos interactivos.

## Cómo abrir Pliego en Windows

Abre `dist/Pliego-4.1.2-x64.msi` para instalar la aplicación en tu perfil. Windows crea accesos en el escritorio y en Inicio. En el Explorador, usa **Abrir con → Pliego** para PDF y proyectos. Para asociar el doble clic, selecciona Pliego como predeterminado en Windows. La instalación conserva tu lector predeterminado.

Pliego usa una ventana de aplicación de Edge o Chrome y un servidor local. **Inicio** reúne los archivos recientes abiertos con el selector de Windows o el Explorador y los borradores recuperables. Las notas, sellos y posiciones de lectura de escritorio se guardan en `%LOCALAPPDATA%\Pliego\Pliego.sqlite3`. Para trasladar datos desde versiones anteriores, importa los JSON de notas y los PNG de sellos desde la versión anterior.

### Ejecutar el servidor de desarrollo

Instala **Python 3.12**, **Node.js 22.12 o posterior** y **Git**. Abre PowerShell y ejecuta:

```powershell
git clone https://github.com/EdsonAcrota/editor-pdf.git
Set-Location editor-pdf
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
npm.cmd run build
.\.venv\Scripts\python.exe app.py --server --port 5193
```

Abre el [ejemplo Taller de arquitectura](http://127.0.0.1:5193/?ejemplo=estructura) en el navegador. Mantén PowerShell abierto mientras editas. Pulsa **Ctrl+C** en PowerShell para cerrar el servidor.

## Edita y guarda tu primer PDF

1. Pulsa **Abrir PDF** o arrastra el archivo a la ventana.
2. Haz clic en el texto que quieres cambiar. Usa **Propiedades** para ajustar la fuente, el tamaño o el color. Pulsa **Añadir texto** para insertar un cuadro nuevo.
3. Pulsa **Vista previa** para revisar la página y **Guardar como** para guardar una copia con los cambios. Si vas a seguir editando después, guarda un **proyecto editable** desde el menú de exportación.

### Sellar un documento

1. Pulsa **Sellos → Añadir foto del sello** y elige una foto del sello sobre papel blanco. Pliego elimina el fondo, recorta los márgenes y guarda el PNG transparente en la biblioteca local.
2. Elige las páginas. Por defecto se sella la actual. Escribe `1-3, 5` para seleccionar varias o deja el campo vacío para sellarlas todas.
3. Ajusta posición, ancho y opacidad en la vista previa. Pulsa **Aplicar al PDF** o **Descargar copia**.

Para reutilizar un sello en otro navegador, guárdalo con **Descargar PNG**. También puedes renombrarlo o quitarlo de la biblioteca. Para usarlo como marca de agua, elige **Marca de agua → Sello**.

**Invertir orden** cambia el orden de todas las hojas en un clic. Para numerarlas según el orden final, aplica después **Encabezado** con un texto como `Informe · {página} de {total}`.

### Mover, redimensionar o eliminar imágenes

Haz clic en una imagen incrustada y arrástrala para moverla. Usa las esquinas para cambiar su tamaño o abre **Posición y tamaño** para introducir medidas. Pulsa **Supr** o **Eliminar imagen** para quitarla. Si la imagen queda detrás del texto, pulsa **Esc** y elígela en **Propiedades**. En un escaneo de página completa, puedes editar la imagen de toda la página.

### Exportar a Word, Excel, PNG, JPG o TXT

Abre la flecha junto a **Guardar cambios** y elige el formato. **Todo el documento** está seleccionado de forma predeterminada. También puedes elegir **Página actual** o **Páginas específicas** y escribir un intervalo como `1-3, 5`.

| Formato | Resultado |
| --- | --- |
| Word | Texto y tablas editables, o una imagen por página para conservar el diseño. |
| Excel | Una hoja por página, con tablas detectadas, texto y una imagen de referencia. |
| PNG o JPG | Una imagen por página. Si seleccionas varias, se agrupan en un ZIP. |
| TXT | Texto UTF-8 organizado por páginas. |

Pliego intenta reconocer el texto de los escaneos durante la exportación en los formatos editables. Puedes revisar el resultado y elegir el modo de fondo en la herramienta **OCR**.

![Exportación a Word con el selector de páginas](capturas/Exportar.png)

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

Para crear el MSI utiliza Python 3.12 x64 con msilib. Después de preparar el proyecto, ejecuta estos comandos en PowerShell. El archivo generado queda en `dist/Pliego 4.1.2.exe`.

```powershell
.\.venv\Scripts\python.exe -m pip install pyinstaller==6.22.3
.\.venv\Scripts\python.exe build.py
.\.venv\Scripts\python.exe installer.py
```

El [manual completo](docs/MANUAL.md) cubre atajos, columnas, pruebas y configuración. También puedes consultar la [investigación técnica](INVESTIGACION.md) y los [créditos de las imágenes](assets/fotos/CREDITOS.md).

## Licencias

El repositorio conserva su [licencia MIT](LICENSE). PyMuPDF, el motor PDF, se ofrece bajo AGPL o licencia comercial. Si distribuyes un ejecutable que lo incorpora, revisa las condiciones aplicables. Los datos de OCR conservan su [licencia Apache 2.0](assets/ocr/LICENSE). [Licencia de PyMuPDF](https://pymupdf.readthedocs.io/en/latest/about.html)
