"""Regenera assets/demo.pdf con Python, ReportLab y Arial de Windows."""
import os
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ASSETS = Path(__file__).resolve().parent / "assets"
FONTS = Path(os.getenv("WINDIR", r"C:\Windows")) / "Fonts"
W, H = A4
M = 43
RIGHT = W - M
WIDTH = W - M * 2
INK, BODY, GRAY, RULE = "#1c242c", "#414b54", "#67737e", "#cbd1d5"


def label(pdf, x, y, value, size, color=INK, bold=False, spacing=0, right=False):
    """Dibuja una línea de texto nativo. Coordenadas desde la esquina superior."""
    font = "Arial-Bold" if bold else "Arial"
    width = pdfmetrics.stringWidth(value, font, size) + spacing * (len(value) - 1)
    if right:
        x -= width
    if x + width > RIGHT + 0.1 or x < M - 0.1:
        raise ValueError(f"Texto fuera del margen: {value}")
    line = pdf.beginText(x, H - y)
    line.setFont(font, size)
    line.setFillColor(HexColor(color))
    line.setCharSpace(spacing)
    line.textOut(value)
    line.setCharSpace(0)
    pdf.drawText(line)


def paragraph(pdf, x, y, width, value, size=12, leading=18):
    """Compone líneas con la longitud de los glifos de la fuente incrustada."""
    words = value.split()
    lines = [words[0]]
    for word in words[1:]:
        test = lines[-1] + " " + word
        if pdfmetrics.stringWidth(test, "Arial", size) > width:
            lines.append(word)
        else:
            lines[-1] = test
    text = pdf.beginText(x, H - y)
    text.setFont("Arial", size, leading=leading)
    text.setFillColor(HexColor(BODY))
    for line in lines:
        text.textLine(line)
    pdf.drawText(text)


def rule(pdf, y, x=M, width=WIDTH):
    pdf.setStrokeColor(HexColor(RULE))
    pdf.setLineWidth(0.62)
    pdf.line(x, H - y, x + width, H - y)


def photo(pdf, filename, x, y, w, h, focus_x=0.5, focus_y=0.5):
    source = ASSETS / "fotos" / filename
    iw, ih = ImageReader(str(source)).getSize()
    scale = max(w / iw, h / ih)
    pdf.saveState()
    clip = pdf.beginPath()
    clip.rect(x, H - y - h, w, h)
    pdf.clipPath(clip, stroke=0)
    pdf.drawImage(str(source), x - (iw * scale - w) * focus_x,
                  H - y - ih * scale + (ih * scale - h) * focus_y,
                  iw * scale, ih * scale)
    pdf.restoreState()


def running_matter(pdf, page):
    # Símbolo en perspectiva construido con trazos vectoriales.
    pdf.saveState()
    pdf.translate(M + 1, H - 51)
    pdf.setStrokeColor(HexColor("#141a1f"))
    pdf.setLineWidth(1.8)
    pdf.setLineJoin(0)
    for ground, rise, end in ((0, 19, 26), (5, 15.7, 20), (10, 12.4, 14)):
        path = pdf.beginPath()
        path.moveTo(ground, 0)
        path.lineTo(ground, rise)
        path.lineTo(14, end)
        path.lineTo(26 - ground, end - (12 - ground) / 2)
        path.lineTo(26 - ground, 0)
        pdf.drawPath(path, stroke=1)
    pdf.restoreState()
    label(pdf, M + 39, 40, "FORMA", 18, "#141a1f", bold=True, spacing=1.1)
    label(pdf, M + 39, 51, "ARQUITECTURA", 6.3, "#141a1f", spacing=1.23)
    label(pdf, RIGHT, 42, "PORTAFOLIO   /   2026", 8.7, GRAY, spacing=1.05, right=True)
    rule(pdf, 68)
    rule(pdf, 779)
    label(pdf, M, 801, "FORMA    /    PORTAFOLIO RESIDENCIAL", 7.6, GRAY, spacing=0.7)
    label(pdf, RIGHT, 801, f"{page:02d}    /    03", 8.6, GRAY, spacing=0.5, right=True)


def cover(pdf):
    running_matter(pdf, 1)
    label(pdf, M, 136, "Casa del Valle", 42, bold=True)
    label(pdf, M, 169, "Arquitectura residencial   ·   Medellín, Colombia", 14, GRAY)
    photo(pdf, "villa.jpg", M, 195, WIDTH, 257, focus_y=0.02)
    label(pdf, M, 499, "El proyecto", 20, bold=True)
    paragraph(pdf, M, 527, WIDTH,
              "La casa se abre hacia el valle a través de una terraza que conecta la sala, "
              "el comedor y la piscina. En la planta alta, el volumen de las habitaciones "
              "se proyecta sobre la fachada y da sombra a la zona de estar.", 12.5, 19.5)
    rule(pdf, 613)
    for x, name, value in (
        (M, "ÁREA CONSTRUIDA", "328 m²"),
        (M + 152, "TIPOLOGÍA", "Vivienda unifamiliar"),
        (M + 335, "NIVELES", "Dos"),
        (M + 442, "AÑO", "2026"),
    ):
        label(pdf, x, 642, name, 8, GRAY, bold=True, spacing=0.6)
        label(pdf, x, 666, value, 13, bold=True)
    pdf.showPage()


def interiors(pdf):
    running_matter(pdf, 2)
    photo(pdf, "sala.jpg", M, 96, WIDTH, 325)
    label(pdf, M, 446, "01     /     Vista desde el comedor hacia la sala", 9.5, GRAY)
    label(pdf, M, 515, "Espacios interiores", 32, bold=True)
    for x, name, body in (
        (M, "Una planta abierta",
         "Desde la entrada se ve el comedor. La mesa marca el paso hacia la sala y deja "
         "libre el camino a la terraza. Los vanos curvos enmarcan el recorrido entre los ambientes."),
        (M + 270, "Luz de la tarde",
         "Las lámparas cuelgan a dos alturas. Las más bajas iluminan la mesa y las altas "
         "acompañan el paso hacia la sala. Al fondo, un panel de madera recoge la luz indirecta."),
    ):
        rule(pdf, 554, x, WIDTH - 270)
        label(pdf, x, 585, name, 14.5, bold=True)
        paragraph(pdf, x, 611, WIDTH - 270, body, 11.7, 18)
    pdf.showPage()


def materials(pdf):
    running_matter(pdf, 3)
    label(pdf, M, 132, "Materiales y acabados", 32, bold=True)
    photo(pdf, "cocina.jpg", M, 174, 271, 393, focus_x=0.62)
    label(pdf, M, 591, "02     /     Detalle de la isla de cocina", 9.5, GRAY)
    x = M + 300
    for j, (material, detail) in enumerate((
        ("Roble natural", "Los asientos retoman el tono de la madera de la sala. "
                         "Una capa de aceite mate deja ver la veta del roble."),
        ("Piedra oscura", "La cubierta de la isla se prolonga en los costados hasta tocar el piso. "
                          "El canto continuo disimula las uniones."),
        ("Aluminio negro", "Una lámpara lineal recorre el eje de la cubierta. Su perfil delgado "
                           "repite las líneas oscuras de las ventanas."),
    )):
        y = 174 + 140 * j
        rule(pdf, y, x, RIGHT - x)
        label(pdf, x, y + 28, material, 15, bold=True)
        paragraph(pdf, x, y + 51, RIGHT - x, detail, 11.3, 16.8)
    rule(pdf, 638)
    label(pdf, M, 672, "Paleta de materiales", 14, bold=True)
    for i, (color, name) in enumerate((
        ("#ebe5da", "Marfil"), ("#c59b6d", "Roble"), ("#5d5652", "Piedra"), ("#27282a", "Grafito"),
    )):
        x = M + 132 * i
        pdf.setFillColor(HexColor(color))
        pdf.rect(x, H - 719, 28, 28, stroke=0, fill=1)
        label(pdf, x + 39, 709, name, 11, BODY)
    pdf.showPage()


def build():
    for name, filename in (("Arial", "arial.ttf"), ("Arial-Bold", "arialbd.ttf")):
        pdfmetrics.registerFont(TTFont(name, str(FONTS / filename)))
    pdf = canvas.Canvas(str(ASSETS / "demo.pdf"), pagesize=A4, pageCompression=1, invariant=1)
    pdf.setTitle("Casa del Valle")
    pdf.setAuthor("Forma Arquitectura")
    pdf.setSubject("Proyecto ficticio de muestra. Imágenes de referencia procedentes de Unsplash.")
    cover(pdf)
    interiors(pdf)
    materials(pdf)
    pdf.save()


if __name__ == "__main__":
    build()
