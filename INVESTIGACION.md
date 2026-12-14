# Cómo editar texto en PDF con precisión

**Revisión internacional · 14 de diciembre de 2026**

La prueba más útil para un editor es corregir una frase, guardar una copia y volver a abrirla en otro visor. La frase nueva debe poder seleccionarse y buscarse, la anterior debe haber desaparecido de esa posición y los elementos de alrededor deben seguir en su sitio.

Se revisó la documentación oficial de ocho editores, con ejemplos de América del Norte ([Adobe, San José](https://www.adobe.com/about-adobe/contact/offices.html)), Europa ([Sejda, Ámsterdam](https://www.sejda.com/)), Asia ([Wondershare, Shenzhen](https://www.wondershare.com/about/our-story.html)) y Oceanía ([Nitro, Melbourne](https://www.gonitro.com/about)). La comparación recoge funciones documentadas por sus fabricantes. Para medir la velocidad o la precisión relativa habría que probar todas las versiones con los mismos archivos.

## Pliego 3 y los documentos de estructura compleja

Se examinaron las referencias por problema y se contrastó cada solución con documentos de prueba. Las pruebas de Pliego son locales. No se midió el rendimiento de las aplicaciones comerciales.

| Problema | Fuente técnica consultada | Decisión y comprobación |
|---|---|---|
| Una frase salta a la columna contigua al extraer texto | [Acrobat, orden de lectura](https://helpx.adobe.com/uk/acrobat/using/touch-reading-order-tool-pdfs.html) y [PyMuPDF, extracción por posición](https://pymupdf.readthedocs.io/en/latest/recipes-text.html) | Separar encabezados y pies aislados. Dividir el resto por los espacios entre regiones y permitir la corrección manual. En la muestra, ambos párrafos de la primera columna preceden a la segunda y el pie queda al final. La corrección se usa en la IA, los proyectos y la salida TXT. |
| El párrafo editado invade otro cuadro | [Foxit, vinculación de texto entre páginas](https://help.foxit.com/manuals/pdf-editor/mac/en-us/v13/Edit_PDF_Files.html) | Elegir los cuadros en orden, medir el texto con la fuente de cada destino y mostrar el excedente. Se comprobó una edición entre dos páginas y que el editor rechazara un párrafo demasiado largo. El enlace se aplica a la edición en curso. |
| Los datos de una tabla están separados o mezclados | [FineReader, edición de tablas](https://help.abbyy.com/en-us/finereader/15/user_guide/edittable/) y [PyMuPDF, estrategias de detección](https://pymupdf.readthedocs.io/en/latest/classes/page/tables.html) | Usar la geometría de los bordes cuando existe y la alineación del texto en tablas sin líneas. Se probaron cuadrículas rasterizadas, celdas combinadas, un importe corregido y otro nuevo. [Referencia de tablas y límites](docs/TABLAS.md). |
| Un campo que se ve bien deja de ser editable al guardar | [PDF Association, especificación 32000-2](https://pdf-issues.pdfa.org/32000-2-2020/clause12.html) y [PyMuPDF, controles de formulario](https://pymupdf.readthedocs.io/en/latest/widget.html) | Tratar los controles como campos separados del texto impreso. Se reabrieron formularios para verificar valores, apariencias y controles de solo lectura. [Pruebas y tipos de campos](docs/FORMULARIOS.md). |
| Un rectángulo de color tapa parte de una foto | [Tesseract, calidad del reconocimiento](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html) y [OpenCV, reconstrucción de regiones](https://docs.opencv.org/4.x/df/d3d/tutorial_py_inpainting.html) | Separar los trazos del rótulo, reconstruir la zona cubierta y guardar color y transparencia por separado. Se midió el error frente al fondo conocido de tres fotografías. [Resultados y limitaciones](docs/FOTOS.md). |

La muestra **Taller de arquitectura** incluye una memoria a dos columnas, un presupuesto, una hoja de revisión y una portada fotográfica rasterizada. Los recorridos de navegador [estructura](tests/estructura.mjs) y [taller](tests/taller.mjs) comprueban la edición individual y la conservación de los cambios al combinar funciones, guardar el proyecto y volver a abrir el PDF.

## Qué soluciones aportan los editores de referencia

| Editor y documentación oficial | Comportamiento documentado | Decisión recomendada para el editor local |
|---|---|---|
| Adobe Acrobat · [Texto y fuentes](https://helpx.adobe.com/uk/acrobat/desktop/edit-documents/edit-text-in-pdfs/modify-text.html) · [Cuadros](https://helpx.adobe.com/sg/acrobat/desktop/edit-documents/edit-text-in-pdfs/adjust-text-boxes.html) | Al variar el ancho, redistribuye las líneas y conserva el tamaño de letra. Si la fuente está incrustada pero falta en el equipo, limita los cambios a tamaño y color. | Separar el control de ancho del de tamaño. Mostrar qué fuente se usará al guardar. |
| Foxit PDF Editor para Mac · [Enlace de bloques](https://help.foxit.com/manuals/pdf-editor/mac/en-us/2026.2/Edit_PDF_Files.html) | Edita por objeto o por párrafo. Enlaza cajas entre columnas o páginas y advierte que el texto sobrante puede cubrir otros elementos. | Permitir que el usuario defina el orden de lectura y avisar antes de invadir otra caja. |
| Nitro PDF Pro · [Edición](https://www.gonitro.com/user-guide/pro/article/add-or-edit-text-in-a-pdf) · [OCR](https://www.gonitro.com/user-guide/pro/article/ocr-an-existing-pdf) | Distingue las anotaciones del contenido de página. Ofrece reconocimiento para buscar o para buscar y editar, por páginas seleccionadas. | Explicar qué se modificará y conservar el texto añadido como contenido seleccionable de la página. |
| Wondershare PDFelement · [Líneas y párrafos](https://pdf.wondershare.com/tech-spec.html) · [OCR por zona](https://pdf.wondershare.com/guide/ocr-pdf.html) | Ofrece dos niveles de edición. Permite reconocer una zona, elegir idiomas y acotar el intervalo de páginas. | En una factura, aislar la línea del importe. En una carta, poder ajustar el párrafo. |
| ABBYY FineReader PDF 16 · [Verificación](https://help.abbyy.com/en-us/finereader/16/user_guide/checkingtext/) · [Transferencia al editor OCR](https://help.abbyy.com/en-us/finereader/16/user_guide/sendpdf_to_ocr/) | Señala caracteres dudosos y permite compararlos con la imagen. Al transferir al editor de reconocimiento pueden perderse adjuntos, marcadores, comentarios y anotaciones. | Revisar sobre la imagen original, sobre todo nombres, cifras y fechas. Preservar el original y comprobar los objetos ajenos al cambio. |
| PDF-XChange Editor Plus 10 · [Selección y edición](https://help.pdf-xchange.com/pdfxp10/adding-and-editing-document-text_ed.html) | Distingue agregar y editar contenido. Permite seleccionar palabras, párrafos, áreas y grupos de bloques. | Dar acceso directo al texto bajo el puntero y delimitar visualmente la selección. |
| Master PDF Editor · [Preferencias de fuentes](https://code-industry.net/masterpdfeditor-help/preferences-editing/) | Permite sustituir una fuente por otra similar del equipo o exigir una coincidencia exacta. | Ofrecer control sobre las sustituciones y una vista previa con acentos y símbolos. |
| Sejda · [Editor web](https://www.sejda.com/en/pdf-editor) · [Escritorio](https://www.sejda.com/) | Permite editar con un clic y reemplazar todas las apariciones de una palabra. La versión de escritorio procesa los archivos localmente. | Mostrar las coincidencias por página, permitir omitir excepciones y deshacer el conjunto de cambios. |

## Qué se incorporó en Pliego 2

La segunda revisión se centró en el ciclo completo de trabajo, desde abrir un PDF hasta volver a leer la copia exportada. La columna de la derecha describe la implementación comprobable en Pliego.

| Fuente del fabricante | Función elegida para Pliego 2 |
|---|---|
| Nitro PDF Pro · [Numeración](https://www.gonitro.com/user-guide/pro/article/headers-and-footers) y [optimización](https://www.gonitro.com/user-guide/pro/article/optimize-a-pdf-file) | Numerar los pies de página de un intervalo, elegir posición y primer número, y obtener una copia comprimida. La reducción de imágenes se evita en documentos cifrados. |
| Adobe Acrobat · [Preguntas sobre el documento](https://helpx.adobe.com/acrobat/desktop/use-acrobat-ai/generative-ai-features/ai-get-answers.html) y [revisión de citas](https://helpx.adobe.com/uk/knowledge-base/web/user-guide-getting-started/ai-assistant-and-insights/chat-citations.html) | Las referencias que aporta el modelo se pueden abrir si coinciden con páginas consultadas. Se indica cuándo el contexto es parcial. Los enlaces se asocian a la hoja correspondiente aunque se cambie el orden. Falta verificar manualmente que cada cita respalde la respuesta. |
| Foxit · [Asistente de IA](https://www.foxit.com/ai/pdf-ai-assistant/) | Traducir, reescribir, resumir o corregir una selección. La persona puede revisar y modificar el resultado antes de sustituir el texto. Un control local compara las cifras antes y después, y un ajuste opcional calcula el tamaño de letra para el espacio disponible. |
| ABBYY FineReader · [Comprobación del reconocimiento](https://help.abbyy.com/en-us/finereader/16/user_guide/stepchecking/) | Revisar las líneas sobre el escaneo original y reconocer varias páginas en una sola operación. Pliego aún carece de indicadores de confianza por carácter. |
| Sejda · [Herramientas de escritorio](https://www.sejda.com/desktop) | Reunir organización, marcas de agua, protección y conversión a TXT en un panel local. Antes de ejecutar una herramienta se incorporan los cambios pendientes a una copia. |

### Cómo se conectan los modelos

- **Ollama** permite [enumerar modelos](https://docs.ollama.com/api/tags), [conversar](https://docs.ollama.com/api/chat) y [obtener representaciones vectoriales](https://docs.ollama.com/api/embed). Un modelo ofrecido mediante la API local también puede [ejecutarse en la nube](https://docs.ollama.com/cloud). Pliego separa ambos grupos y vuelve a comprobar el destino antes de enviar texto.
- **Búsqueda por significado** divide las páginas en pasajes y ordena los resultados según su similitud con la consulta. El cálculo usa un modelo local de Ollama. Solo después de elegir «Preguntar sobre estos resultados» y ejecutar la consulta interviene el modelo de conversación.
- **Conexiones remotas** utilizan [OpenAI Responses](https://developers.openai.com/api/reference/resources/responses/methods/create/), [Claude Messages](https://platform.claude.com/docs/en/api/messages/create), [Gemini](https://ai.google.dev/gemini-api/docs/text-generation), [DeepSeek](https://api-docs.deepseek.com/) y [OpenRouter](https://openrouter.ai/docs/quickstart). Los identificadores de modelo son editables. En Claude se admite una clave del espacio de trabajo. [Anthropic](https://platform.claude.com/docs/en/api/overview) documenta un encabezado adicional para claves de toda la organización que esta versión no incorpora.
- **Control de cambios** compara las líneas del PDF editado con otro PDF por número de página sin depender de IA. El usuario puede guardar el informe o consultar al asistente sobre esas diferencias. Insertar páginas al inicio puede producir muchas diferencias en páginas sucesivas.

### Alcance de la comprobación

Las pruebas de la aplicación local incluyeron consultas y correcciones con `qwen3.5:2b` y búsqueda con `embeddinggemma:latest`. La comprobación de servicios remotos utilizó respuestas simuladas y la cancelación previa al envío en la interfaz. No se midió la calidad ni la disponibilidad de los modelos de pago. En pruebas de edición y OCR se reabrieron los PDF exportados y se verificó texto, geometría, búsqueda y conservación del contenido vecino.

## Tres casos que requieren tratamientos distintos

La [guía técnica de pypdf](https://pypdf.readthedocs.io/en/stable/user/extract-text.html) explica por qué la posición de cada carácter puede estar definida con precisión aunque los límites del párrafo sean ambiguos. Incluso una página que permite copiar texto puede ser un escaneo con una capa invisible de reconocimiento óptico de caracteres (OCR).

1. **Texto digital.** Detectar posición, línea de base, tamaño y color. Sustituir únicamente el contenido seleccionado y comprobar el resultado en otro visor. Mantener las demás líneas intactas cuando la corrección sea puntual.
2. **Escaneo sin texto.** Reconocer las palabras en el idioma adecuado y revisar el resultado contra la imagen. Para cambiar lo que se ve también hay que reconstruir el fondo en la región afectada. Las marcas de agua, los sellos y las fotografías hacen esa operación más difícil.
3. **Escaneo con texto invisible.** Verificar tanto la imagen visible como la búsqueda y la copia. Cambiar solo la capa de búsqueda deja la impresión original en pantalla. Cambiar solo la imagen puede dejar el texto anterior al copiar.

## Prioridades y pruebas propuestas

| Prioridad | Prueba reproducible | Criterio de aceptación |
|---|---|---|
| Esencial | Sustituir «Mocoa 2025» por «Mocoa 2026» en una página con fondo de color y volver a abrir el PDF. | Se encuentra el año nuevo en esa posición. El fondo y el renglón vecino mantienen su aspecto. |
| Esencial | Añadir «¡Año, acción, pingüino y 25 €!» y cambiar fuente, tamaño y alineación. | Se ven todos los signos y se recupera la misma frase al copiarla. |
| Esencial | Ampliar un título junto a una segunda columna. | El editor muestra si se corta o se superpone, o permite corregir la caja antes de exportar. |
| Siguiente | Sustituir un término repetido en tres páginas, excluir una coincidencia y deshacer. | El conteo coincide con lo seleccionado y una sola acción restaura el estado anterior. |
| Siguiente | Corregir una línea en un escaneo y en otro con reconocimiento previo. | Lo visible, lo impreso y lo copiado coinciden. Los sellos y las zonas externas permanecen intactos. |
| Avanzada | Enlazar dos columnas, ampliar el primer párrafo y comparar el resultado con el original. | El texto fluye en el orden elegido y el usuario detecta cualquier desbordamiento antes de guardar. |

Estas pruebas son criterios de diseño propuestos. La verificación de las funciones implementadas corresponde a las pruebas de cada versión del programa.
