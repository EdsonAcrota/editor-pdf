# Formularios PDF interactivos en Pliego

Pliego rellena campos AcroForm y permite añadir campos de texto y casillas a un PDF plano. Al guardar una copia, los controles siguen siendo interactivos. Para probarlo, escribe un nombre, selecciona una opción, exporta el PDF, vuelve a abrirlo y cambia esa opción.

## Qué se puede editar

| Control existente | Comportamiento |
| --- | --- |
| Texto | Admite varias líneas cuando el formulario lo permite y respeta el límite de caracteres. |
| Casilla | Conserva el valor activo que definió el autor. Al desmarcarla se guarda `Off`. |
| Desplegable | Muestra la etiqueta y guarda su código. Admite texto libre solo si el autor activó esa posibilidad. |
| Lista | Admite una opción. Al seleccionarla, la sitúa en la primera fila visible. |
| Botones de opción | Se elige una opción del grupo. El formulario puede exigir sustituir la selección en lugar de quitarla. |

Los campos obligatorios pueden quedar vacíos en un borrador. Antes de enviar el documento a otra persona, comprueba que has completado los datos solicitados. El editor conserva los campos de solo lectura.

Cada nuevo campo necesita un nombre único para todo el documento, de hasta 128 caracteres, sin puntos ni saltos de línea. Sus dimensiones mínimas son 8 × 8 puntos y debe quedar dentro de la página. Los nombres duplicados se comprueban sin distinguir mayúsculas. La creación de campos sobre papel escaneado es manual.

## Límites

- Los formularios dinámicos XFA, las listas de selección múltiple, los campos de contraseña, archivo o texto enriquecido, las firmas y los botones de acción quedan fuera de la edición.
- Pliego bloquea los campos con nombres ambiguos, referencias incompletas y controles vinculados en varias páginas. Solo permite editar un grupo de botones cuando sus estados son inequívocos y están todos en la misma página.
- El módulo desactiva JavaScript durante la lectura y escritura. Los cálculos, formatos especiales y validaciones programadas pueden depender de otro lector de PDF. Los scripts que ya contiene el archivo pueden permanecer en la copia.
- El valor de un campo y su presentación son elementos distintos del PDF. Comprueba la vista previa y la copia final en el lector de destino, sobre todo con fuentes poco habituales y textos largos. Algunos lectores solo muestran parte de un campo desplazable al imprimir.

## Implementación y pruebas

El módulo `forms_pdf.py` trabaja sobre una copia del documento. La función `extract(page)` contrasta los controles de la página con el árbol `/AcroForm/Fields` y devuelve coordenadas visibles en puntos. La identidad se deriva del nombre completo del campo y se conserva al mover la página. `apply(page, changes)` valida el lote de identificadores y valores de texto antes de modificarlo. `create(page, definitions)` recibe campos nuevos de tipo `text` o `checkbox`.

La escritura conserva el valor lógico `/V` y la apariencia normal `/AP/N`. En los grupos de opciones se actualiza el valor del campo padre y el estado `/AS` de cada botón. Para las opciones con código se mantienen `/Opt` y el índice seleccionado `/I`. Se utiliza la interfaz de MuPDF incluida en PyMuPDF 1.26.6. Si cambia la versión del motor, vuelve a comprobar los formularios.

Desde la raíz del proyecto se pueden ejecutar las pruebas sin iniciar la aplicación.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -p test_forms.py -v
```

La función `sample()` de `tests/test_forms.py` devuelve en memoria una ficha ficticia de ocho campos. Las pruebas verifican valores y apariencias al reabrir, estados de los botones, códigos de exportación, borrado de valores, controles bloqueados, cambios de orden, rotaciones y recortes. También se contrastó un formulario independiente creado con ReportLab y leído tras la edición con pypdf.

## Referencias internacionales

- [Adobe Acrobat, propiedades de campos](https://helpx.adobe.com/es/acrobat/desktop/work-with-pdf-forms/customize-form-fields/field-properties.html) explica la diferencia entre etiquetas y valores de exportación, las opciones de texto y los grupos de botones.
- [ABBYY FineReader, edición de formularios](https://help.abbyy.com/en-us/finereader/16/user_guide/form_edit/) distingue el requisito de envío de un campo obligatorio de la posibilidad de guardar un borrador. Su [guía de creación](https://help.abbyy.com/en-us/finereader/16/user_guide/form_create/) describe los controles que se pueden incorporar a una página.
- [PDF Association, correcciones a ISO 32000-2, apartado 12.7](https://pdf-issues.pdfa.org/32000-2-2020/clause12.html) detalla las entradas de formularios, los índices de selección y las apariencias.
- [pypdf, estructura de los formularios](https://pypdf.readthedocs.io/en/6.9.1/user/forms.html) describe la relación entre el árbol lógico y las anotaciones de cada página.
- [PyMuPDF, Widget](https://pymupdf.readthedocs.io/en/latest/classes/widget.html) documenta los estados de los botones, las propiedades y el vínculo de los controles con su campo padre.
