# Modelos locales de reconocimiento de texto

Los archivos [spa.traineddata](https://github.com/tesseract-ocr/tessdata_fast/blob/main/spa.traineddata) y [eng.traineddata](https://github.com/tesseract-ocr/tessdata_fast/blob/main/eng.traineddata) proceden del repositorio oficial [tesseract-ocr/tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast). Se distribuyen sin modificaciones, bajo la [licencia Apache 2.0](LICENSE). PyMuPDF usa los dos modelos desde esta carpeta sin descargar datos durante la edición.

| Archivo | SHA-256 |
| --- | --- |
| spa.traineddata | 6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464 |
| eng.traineddata | 7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2 |

El reconocimiento puede confundir signos y caracteres. Al cambiar una línea reconocida se cubren las palabras correspondientes con el color de fondo estimado. La imagen incrustada permanece recuperable. Este mecanismo no sirve para censurar datos confidenciales.
