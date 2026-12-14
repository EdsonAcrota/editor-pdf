# Tablas editables en Pliego

## Cómo revisar una tabla

1. Abre **Tablas** en la página que contiene los datos. Si la página es una imagen, ejecuta el reconocimiento de texto y comprueba los resultados.
2. Verifica que el número de filas y columnas coincida con el original. En una tabla sin bordes, revisa dónde termina cada columna, sobre todo junto a importes alineados a la derecha.
3. Selecciona una celda para cambiar su contenido. Una celda vacía se puede rellenar. Si la cuadrícula propuesta no coincide con el original, puedes delimitar manualmente un área con filas y columnas uniformes.
4. Revisa el resultado antes de guardar. En un escaneo comprueba cada cifra contra la imagen. Una celda que aparece vacía puede contener un dato que el OCR omitió.

La edición modifica el texto dentro de los límites detectados. Los trazos originales conservan su posición. Una celda combinada ocupa varias posiciones, pero se edita como una sola. Las celdas bloqueadas requieren revisar los cuadros de texto de la página, ya que un mismo cuadro puede contener palabras de dos o más celdas.

## Cómo se reconoce la estructura

Pliego analiza cada página en el equipo y trabaja en puntos PDF desde la esquina superior izquierda de la vista. La detección usa PyMuPDF y Pillow. Las referencias internacionales de esta sección orientaron el diseño y no requieren enviar el documento a esos servicios.

| Origen | Criterio de detección | Referencias |
|---|---|---|
| Bordes vectoriales | Se leen rectas y rectángulos. Se unen trazos cercanos y se descartan los fondos de color sin borde, salvo tiras estrechas que representan líneas. Las intersecciones delimitan las celdas. | [Gráficos de PyMuPDF](https://pymupdf.readthedocs.io/en/latest/recipes-drawing-and-graphics.html) y [estrategias de detección](https://pymupdf.readthedocs.io/en/latest/classes/page/tables.html). |
| Celdas combinadas | La ausencia de una división interior permite reunir varias posiciones si forman un rectángulo. Se registran la fila y columna iniciales, el ancho y el alto de la combinación. | [Análisis de diseño de Microsoft Document Intelligence](https://learn.microsoft.com/azure/ai-services/document-intelligence/prebuilt/layout) y [extracción de tablas en pdfplumber](https://github.com/jsvine/pdfplumber#extracting-tables). |
| Columnas sin bordes | Se buscan huecos persistentes y repeticiones de los bordes izquierdo, central o derecho de cada columna. Se exigen al menos tres renglones. Si hay dos columnas se buscan cifras repetidas en la segunda para reducir confusiones con párrafos. | [Métodos Stream y Network de Camelot](https://camelot-py.readthedocs.io/en/latest/user/how-it-works.html). |
| Escaneos | Se buscan tramos oscuros rectos en la imagen. Una copia temporal sin los bordes de las cuadrículas cerradas facilita el trabajo de Tesseract. Las palabras reconocidas se ubican sobre el escaneo original. Si no hay cuadrícula, se comprueba la alineación del texto reconocido. | [Limitaciones de Tesseract en tablas](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html#tables-recognition) y [método Lattice de Camelot](https://camelot-py.readthedocs.io/en/latest/user/how-it-works.html). |

## Límites prácticos

- Se detectan estructuras de al menos dos filas y dos columnas. En tablas sin líneas, una columna o fila completamente vacía puede resultar invisible. Los bordes inferidos son aproximados.
- El método de cuadrículas necesita divisiones rectas y un perímetro cerrado. Los recuadros decorativos, planos y calendarios pueden parecer tablas. Los bordes inclinados, muy tenues, discontinuos o en perspectiva pueden pasar inadvertidos.
- En escaneos, los números manuscritos, marcas de agua y cifras que tocan las líneas requieren atención especial. La limpieza temporal de líneas puede afectar al reconocimiento de los caracteres pegados al borde.
- El detector conserva la geometría visual de las páginas giradas. Un texto inclinado o compartido entre celdas puede quedar protegido contra la edición por tabla. Si se reemplazan varios fragmentos de distinto estilo por un solo texto, revisa el formato de la celda.
- La estructura se estima por página. Una tabla que continúa en la página siguiente se examina por separado. El contenido de los importes es texto y no se recalculan sumas ni fórmulas.
- Por rendimiento se analizan hasta 20.000 cuadros de texto por página. Cada cuadrícula admite hasta 80 columnas y 4.096 posiciones antes de combinar celdas. Se devuelven hasta 64 tablas y 4.096 celdas por página en total. Los dibujos demasiado densos se omiten.

## Verificación reproducible

Desde la carpeta del proyecto, ejecuta `.\.venv\Scripts\python.exe -m unittest discover -s tests -p test_tables.py -v`. Las pruebas generan sus propios documentos en memoria. El presupuesto de prueba tiene cuatro filas y tres columnas, con once valores y una celda vacía. Se verifican la corrección de un importe, la escritura en la celda vacía, la reapertura del PDF y la lectura de la misma tabla como imagen mediante Tesseract. También se prueban combinaciones, giros de página, importes alineados a la derecha, columnas sin bordes y páginas que deben quedar libres de detecciones.
