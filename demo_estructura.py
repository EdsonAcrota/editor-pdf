"""Crea el ejemplo de estructura para Pliego con ReportLab, PyMuPDF y Arial."""
from io import BytesIO

import pymupdf as fitz
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from demo import A4, ASSETS, BODY, FONTS, GRAY, H, INK, M, RIGHT, W, WIDTH, label, paragraph, photo, rule

BLUE = "#205b6b"
LIGHT = "#e5f0f0"


def header(pdf, number, title, subtitle):
    pdf.setLineWidth(1.65)
    pdf.setStrokeColor(HexColor(INK))
    for start in (0, 5, 10):
        path = pdf.beginPath()
        path.moveTo(M+1+start, H-51)
        path.lineTo(M+1+start, H-32-start*.7)
        path.lineTo(M+14, H-25-start*1.2)
        path.lineTo(M+27-start, H-32-start*.7)
        path.lineTo(M+27-start, H-51)
        pdf.drawPath(path)
    label(pdf, M+39, 40, "FORMA", 18, INK, True, 1.1)
    label(pdf, M+39, 51, "ARQUITECTURA", 6.5, INK, spacing=1.05)
    label(pdf, RIGHT, 42, "MEDELLÍN   /   COLOMBIA", 8.8, GRAY, spacing=1, right=True)
    rule(pdf, 68)
    label(pdf, M, 127, title, 33, bold=True)
    label(pdf, M, 157, subtitle, 13, GRAY)
    rule(pdf, 779)
    label(pdf, M, 801, "CASA DEL VALLE    /    PROYECTO DE MUESTRA", 7.6, GRAY, spacing=.65)
    label(pdf, RIGHT, 801, f"{number:02d}    /    04", 9, BLUE, bold=True, right=True)


def columns(pdf):
    header(pdf, 1, "Una casa abierta al valle", "Memoria de diseño   ·   Vivienda unifamiliar de 328 m²")
    photo(pdf, "sala.jpg", M, 185, WIDTH, 197, focus_y=.55)
    for x, heading, first, second in (
        (M, "La llegada",
         "La entrada se abre a un patio de helechos. Al cruzar el umbral, la vista se dirige hacia la montaña. "
         "Una banca de roble junto a la puerta ofrece un lugar para dejar los zapatos y las llaves.",
         "El comedor ocupa el centro de la planta. La mesa se alinea con los vanos de la sala y deja libre "
         "el paso a la terraza. Cuando se abren las puertas de vidrio, el jardín queda a pocos pasos."),
        (M+269, "La terraza",
         "La cubierta de la terraza se prolonga hasta el borde de la piscina. Su vuelo protege del sol de "
         "la tarde y deja una franja seca para salir al jardín durante los días de lluvia.",
         "Una escalera lateral sube a las habitaciones. Desde el descanso se ve el patio de entrada a través "
         "de una ventana estrecha. La luz de la mañana llega por allí hasta la planta baja."),
    ):
        label(pdf, x, 431, heading, 19, bold=True)
        paragraph(pdf, x, 461, WIDTH-269, first, 12, 17.5)
        paragraph(pdf, x, 599, WIDTH-269, second, 12, 17.5)
    pdf.showPage()


def budget(pdf):
    header(pdf, 2, "Presupuesto de diseño", "Honorarios profesionales   ·   Pesos colombianos (COP)")
    values = [
        ("Servicio", "Cantidad", "Precio unitario", "Subtotal"),
        ("Visita al predio", "2", "450.000", "900.000"),
        ("Levantamiento", "1", "1.800.000", "1.800.000"),
        ("Anteproyecto", "1", "3.600.000", "3.600.000"),
        ("Planos arquitectónicos", "8", "350.000", "2.800.000"),
        ("Vistas interiores", "3", "", "1.200.000"),
        ("Revisión final", "1", "650.000", "650.000"),
    ]
    top, step = 199, 44
    bottom = top + len(values)*step
    xs = (M, M+187, M+271, M+392, RIGHT)
    for i, row in enumerate(values):
        y = top + i*step
        if not i or i % 2 == 0:
            pdf.setFillColor(HexColor(LIGHT if not i else "#f6f8f9"))
            pdf.rect(M, H-y-step, WIDTH, step, stroke=0, fill=1)
        label(pdf, M+12, y+26, row[0], 11.8, BLUE if not i else INK, not i)
        for j in (1, 2, 3):
            if row[j]:
                label(pdf, xs[j+1]-12, y+26, row[j], 11.8, BLUE if not i else INK, not i, right=True)
    for i in range(len(values)+1):
        rule(pdf, top + i*step)
    for x in xs:
        pdf.line(x, H-top, x, H-bottom)
    label(pdf, M, 554, "Total estimado", 16, bold=True)
    total = sum(int(v[-1].replace(".", "")) for v in values[1:])
    label(pdf, RIGHT, 554, "$ " + format(total, ",").replace(",", "."), 21, BLUE, True, right=True)
    rule(pdf, 580)
    label(pdf, M, 627, "Alcance de la propuesta", 15, bold=True)
    paragraph(pdf, M, 654, WIDTH,
              "El presupuesto incluye dos visitas al predio y una ronda de ajustes. El estudio entregará "
              "los planos y las vistas interiores en formato digital. El precio unitario de cada vista queda "
              "pendiente de confirmación.", 11.6, 17)
    pdf.showPage()


def form(pdf):
    header(pdf, 3, "Ficha de revisión", "Casa del Valle   ·   Reunión de seguimiento del anteproyecto")
    ac = pdf.acroForm
    style = dict(borderWidth=.8, borderColor=HexColor("#b7c7ca"),
                 textColor=HexColor(INK), fillColor=HexColor("#f6f9fa"))
    button = dict(style, textColor=HexColor(BLUE), borderColor=HexColor("#749499"))
    width = (WIDTH-22)/2
    right = M + width + 22

    def field(title, name, value, x, y, w=width, h=33, multiline=False):
        label(pdf, x, y, title, 11, BODY, bold=True)
        ac.textfield(name=name, tooltip=title, value=value, x=x, y=H-y-9-h, width=w,
                     height=h, fontSize=11.5, maxlen=300 if multiline else 45,
                     fieldFlags="multiline" if multiline else "", **style)

    label(pdf, M, 211, "Datos de la reunión", 16, BLUE, True)
    field("Responsable", "responsable", "Camila Torres", M, 245)
    field("Fecha prevista", "fecha", "18 de diciembre de 2026", right, 245)
    field("Correo de contacto", "correo", "camila@example.com", M, 317)
    label(pdf, right, 317, "Etapa del proyecto", 11, BODY, bold=True)
    ac.choice(name="etapa", tooltip="Etapa del proyecto", value="Anteproyecto",
              options=["Anteproyecto", "Planos", "Entrega final"], x=right, y=H-359,
              width=width, height=33, fontSize=11.5, **style)
    rule(pdf, 389)
    label(pdf, M, 429, "Modalidad y entregables", 16, BLUE, True)
    for x, value in ((M, "Presencial"), (right, "Virtual")):
        ac.radio(name="modalidad", tooltip="Modalidad de la reunión", value=value,
                 selected=value=="Presencial", x=x, y=H-475, size=15, **button)
        label(pdf, x+24, 472, value, 11.7)
    for x, name, title, checked in (
        (M, "planos", "Revisar los planos", True),
        (right, "vistas", "Revisar las vistas interiores", False),
    ):
        ac.checkbox(name=name, tooltip=title, x=x, y=H-516, size=15, checked=checked,
                    fieldFlags="", **button)
        label(pdf, x+24, 513, title, 11.7)
    field("Observaciones", "notas", "Confirmar el acabado de la terraza.", M, 572, WIDTH, 103, True)
    label(pdf, M, 722, "Documento de trabajo para el equipo de diseño.", 10.5, GRAY)
    pdf.showPage()


def raster_cover(pdf):
    # Rasterizar la composición completa para simular una página escaneada
    # sin texto digital ni capa de reconocimiento previa.
    buffer = BytesIO()
    sheet = canvas.Canvas(buffer, pagesize=A4, invariant=1)
    photo(sheet, "villa.jpg", 0, 0, W, H, focus_x=.41)
    sheet.setFont("Helvetica-Bold", 48)
    sheet.setFillColor(HexColor("#122340"))
    sheet.drawString(M, H-111, "Casa del Valle")
    sheet.showPage()
    sheet.save()
    with fitz.open(stream=buffer.getvalue(), filetype="pdf") as doc:
        pix = doc[0].get_pixmap(matrix=fitz.Matrix(2.4, 2.4), alpha=False)
        jpeg = pix.tobytes("jpeg", jpg_quality=95)
    pdf.drawImage(ImageReader(BytesIO(jpeg)), 0, 0, W, H)
    pdf.showPage()


def build():
    pdfmetrics.registerFont(TTFont("Arial", str(FONTS / "arial.ttf")))
    pdfmetrics.registerFont(TTFont("Arial-Bold", str(FONTS / "arialbd.ttf")))
    pdf = canvas.Canvas(str(ASSETS / "estructura.pdf"), pagesize=A4, pageCompression=1, invariant=1)
    pdf.setTitle("Casa del Valle · Memoria, presupuesto y revisión")
    pdf.setAuthor("Forma Arquitectura")
    pdf.setSubject("Ejemplo ficticio para Pliego. Imágenes de Franco Debartolo y Frames For Your Heart en Unsplash.")
    columns(pdf)
    budget(pdf)
    form(pdf)
    raster_cover(pdf)
    pdf.save()


if __name__ == "__main__":
    build()
