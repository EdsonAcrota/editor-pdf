# Reconocer y editar rótulos sobre fotografías

## Prueba en el editor

1. Abre **Ejemplo de estructura** desde el menú del archivo y ve a la página 4. El título y el fondo forman una sola imagen.
2. Pulsa **OCR**, selecciona la página actual y elige **Detección automática** en **Fondo del escaneo**. En esta página debe aparecer el cuadro «Casa del Valle».
3. Comprueba la transcripción y edita el cuadro. Ajusta la fuente, el cuerpo o el color si la reproducción difiere de la imagen.
4. Inspecciona la zona a gran aumento en **Vista previa** y abre la copia exportada. Revisa los bordes de las letras, las texturas y el texto que queda al copiarlo.
5. Para comparar los métodos, deshaz los cambios y el reconocimiento antes de volver a ejecutar OCR. Elige **Fotografía o textura** si el contraste varía dentro del rótulo, o **Papel o degradado** para texto pequeño sobre papel.

![Vista previa de la portada con el título editado](../capturas/Fotografia.png)

## Qué hace el motor

El proceso usa los archivos del equipo y los modelos de español e inglés incluidos. En modo automático se examina la variación de luminosidad del fondo. Cuando se reconoce una cuadrícula en el escaneo se prioriza la lectura de celdas.

Para los rótulos fotográficos se buscan colores repetidos en trazos de alto contraste. Se agrupan formas de altura y alineación parecidas, se separan del fondo y se pasan a Tesseract como letras oscuras sobre una superficie clara con márgenes. Esto sigue las recomendaciones de [Tesseract sobre contraste, limpieza y bordes](https://tesseract-ocr.github.io/tessdoc/ImproveQuality.html). En la lectura convencional de apoyo sobre fotos se filtran varios tipos de ruido, entre ellos fragmentos aislados de hasta tres letras menores de 7 puntos. Este filtro puede omitir abreviaturas reales. Para recuperarlas, prueba el modo de papel.

Al editar un rótulo detectado se crea una máscara que cubre los trazos y su borde suavizado. El [algoritmo de Telea descrito por OpenCV](https://docs.opencv.org/4.x/df/d3d/tutorial_py_inpainting.html) estima colores a partir del entorno. La aplicación usa [cv.inpaint](https://docs.opencv.org/4.x/d7/d8b/group__photo__inpaint.html) con radio de 3 píxeles y superpone una corrección con transparencia fuera de la máscara. Para las líneas de papel se conserva el método de interpolación de bordes.

## Qué se midió

La [prueba reproducible](../tests/test_photo.py) superpone un título azul oscuro de 36 puntos a tres [fotos del proyecto](../assets/fotos/CREDITOS.md), rasteriza el resultado, reconoce el texto y aplica la reconstrucción. El PDF se guarda, se vuelve a abrir y se renderiza a 216 ppp. Se usa el mismo rectángulo de 750 × 135 píxeles para comparar la imagen inicial rotulada y la corregida contra la foto limpia. La medida es la media de las diferencias absolutas por canal RGB, en una escala de 0 a 255. Un valor menor indica mayor parecido con el fondo conocido.

| Foto | Rotación PDF | Con rótulo | Tras la reconstrucción |
|---|---:|---:|---:|
| Sala | 0° | 26,44 | 5,07 |
| Villa | 90° | 28,73 | 3,88 |
| Cocina | 180° | 43,54 | 4,42 |
| Villa con rótulo blanco | 270° | 22,29 | 3,59 |

El último caso fuerza el modo de fotografía. En cada caso se comprueba que las bandas exteriores de control permanezcan idénticas. Son ensayos con texto añadido a fotos reales y un fondo limpio conocido. No miden la precisión general del OCR ni garantizan el mismo resultado con otros escáneres.

Para evitar que el remuestreo dibuje un contorno oscuro al reducir la página, el PDF conserva el color de la foto más allá de las letras y aplica por separado una máscara suavizada. Una prueba adicional busca contornos en el cielo de la cuarta página de ejemplo después de retirar el texto y abrir la copia a escalas de 100 %, 200 % y 350 %.

La máscara usa `DeviceGray`, como especifica la [documentación de Adobe sobre transparencias](https://opensource.adobe.com/dc-acrobat-sdk-docs/library/pdfmark/pdfmark_Basic.html#soft-mask-images). Así el segundo visor probado, Poppler, también muestra el fondo reconstruido. Tras ejecutar las pruebas de navegador del manual, `python tests/verificar.py --taller` comprueba la máscara y genera una copia visual de la página 4 en `tmp/qa-taller/otro-visor.png`. Puedes contrastarla con la [página exportada vista en MuPDF](../capturas/DetalleFoto.png).

Ejecuta las pruebas de fotografía desde la raíz del proyecto con PowerShell.

```powershell
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -s tests -p test_photo.py -v
```

## Límites

Las zonas ocultas por la tinta se reconstruyen por aproximación. Los patrones geométricos, reflejos, vegetación, sombras proyectadas, caligrafía y rótulos muy pequeños, inclinados o de bajo contraste pueden producir restos, deformaciones u omisiones. El detector fotográfico examina hasta 40 candidatos por página. Cuando la zona aislada o el conjunto de correcciones supera el límite interno de memoria, puede omitir rótulos.

**La imagen original sigue incrustada en el PDF.** Se puede recuperar el contenido cubierto. Esta edición visual no sirve para eliminar datos confidenciales.
