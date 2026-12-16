"""Geometría en coordenadas visibles y detección de campos sobre la página renderizada."""

import cv2
import numpy as np
import pymupdf as fitz


def crop(page, box):
    if (not isinstance(box, list) or len(box) != 4 or
            any(type(x) not in (int, float) or not 0 <= x <= 1 for x in box)):
        raise ValueError("Selecciona la zona que deseas conservar.")
    w, h = page.rect.width, page.rect.height
    x, y, right, bottom = box
    if (right-x)*w < 10 or (bottom-y)*h < 10:
        raise ValueError("El área a conservar es demasiado pequeña.")
    rect = fitz.Rect(x*w, y*h, right*w, bottom*h) * page.derotation_matrix
    base = page.cropbox
    page.set_cropbox(rect + (base.x0, base.y0, base.x0, base.y0))


def resize(page, size):
    """Escalar el contenido y las cajas de los widgets sin reemplazar la página."""
    doc = page.parent
    angle = page.rotation
    page.set_rotation(0)
    w, h = page.rect.width, page.rect.height
    width, height = fitz.paper_size(size)
    if w > h:
        width, height = height, width
    scale = min(width/w, height/h)
    dx, dy = (width-scale*w)/2, (height-scale*h)/2
    transform = fitz.Matrix(scale, 0, 0, scale, dx, dy)
    old = page.transformation_matrix
    original = page.read_contents()
    page.set_mediabox(fitz.Rect(0, 0, width, height))
    doc.xref_set_key(page.xref, "UserUnit", "1")
    matrix = old * transform * ~page.transformation_matrix
    # Limitar el dibujo a la región antes visible, también cuando se añaden márgenes.
    prefix = "q %f %f %f %f re W n " % (dx, dy, w*scale, h*scale)
    prefix += " ".join("%.9f" % v for v in matrix) + " cm\n"
    stream = doc.get_new_xref()
    doc.update_object(stream, "<<>>")
    doc.update_stream(stream, prefix.encode() + original + b"\nQ")
    page.set_contents(stream)
    for ref, _, _ in page.annot_xrefs():
        for key in ("Rect", "QuadPoints", "L", "Vertices", "CL"):
            kind, raw = doc.xref_get_key(ref, key)
            if kind != 'array':
                continue
            coords = list(map(float, raw[1:-1].split()))
            points = [fitz.Point(x, y) * matrix for x, y in zip(coords[::2], coords[1::2])]
            doc.xref_set_key(ref, key, "[" + " ".join("%.7f %.7f" % (p.x, p.y) for p in points) + "]")
    page.set_rotation(angle)


def sheets(doc, indices, action, opts):
    """Conservar vectores y texto. No aplanar controles ni eliminar anotaciones."""
    if action == 'crop':
        for i in indices:
            crop(doc[i], opts.get('box'))
        return
    size = opts.get('paper', 'A4')
    if size not in ('A3', 'A4', 'A5'):
        raise ValueError("Elige A3, A4 o A5.")
    if action == 'resize':
        for i in indices:
            resize(doc[i], size)
        return
    if doc.is_form_pdf or any(p.first_annot or p.get_links() for p in doc):
        if opts.get("flatten") is not True:
            raise ValueError("El PDF contiene controles, enlaces o anotaciones. Para dividirlo, confirma la conversión a una copia estática.")
        doc.bake()
        for page in doc:
            for link in page.get_links():
                page.delete_link(link)
    order = []
    chosen = set(indices)
    # Crear las hojas finales en el mismo documento conserva el cifrado.
    with fitz.open("pdf", doc.tobytes(encryption=fitz.PDF_ENCRYPT_NONE)) as src:
        for i, page in enumerate(src):
            if i not in chosen:
                order.append(i)
                continue
            if page.rotation:
                page.remove_rotation()
            w, h = page.rect.width, page.rect.height
            vertical = opts.get('axis', 'vertical') == 'vertical'
            clips = ([fitz.Rect(0, 0, w/2, h), fitz.Rect(w/2, 0, w, h)] if vertical else
                     [fitz.Rect(0, 0, w, h/2), fitz.Rect(0, h/2, w, h)])
            for clip in clips:
                width, height = fitz.paper_size(size)
                if clip.width > clip.height:
                    width, height = height, width
                target = doc.new_page(width=width, height=height)
                order.append(target.number)
                if page.get_contents():
                    target.show_pdf_page(target.rect, src, i, clip=clip, keep_proportion=True)
    doc.select(order)


def detect(page):
    """Buscar zonas vacías delimitadas, incluidas las de formularios escaneados."""
    scale = min(2, 3000 / max(page.rect.width, page.rect.height))
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csGRAY)
    gray = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.width)
    ink = cv2.threshold(gray, 180, 255, cv2.THRESH_BINARY_INV)[1]
    fields = []

    def candidate(x, y, w, h, kind):
        if min(x, y) < 0 or x+w > pix.width or y+h > pix.height or min(w, h) < 8*scale:
            return
        area = ink[y+2:y+h-2, x+2:x+w-2]
        if not area.size or cv2.countNonZero(area) > .015 * area.size:
            return
        rect = fitz.Rect(x/scale, y/scale, (x+w)/scale, (y+h)/scale) & page.rect
        if any((r & rect).get_area() > .4 * min(rect.get_area(), r.get_area()) for r, _ in fields):
            return
        fields.append((rect, kind))

    contours, _ = cv2.findContours(ink, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if not 8*scale <= h <= 48*scale or cv2.contourArea(contour) < .83*w*h:
            continue
        if .8 <= w/h <= 1.23 and h <= 25*scale:
            candidate(x, y, w, h, 'checkbox')
        elif w >= max(35*scale, 2*h):
            candidate(x, y, w, h, 'text')
        if len(fields) >= 100:
            break
    lines = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, max(3, round(45*scale))), np.uint8))
    for line in cv2.findContours(lines, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
        x, y, w, h = cv2.boundingRect(line)
        height = round(16*scale)
        if h <= 3*scale and w < .85*pix.width and not any(
                r.x0*scale-5 <= x <= r.x1*scale+5 and r.y0*scale-5 <= y <= r.y1*scale+5
                for r, _ in fields):
            candidate(x, y-height, w, height, 'text')
        if len(fields) >= 100:
            break
    return [dict(x=r.x0, y=r.y0, w=r.width, h=r.height, kind=kind)
            for r, kind in sorted(fields, key=lambda pair: (pair[0].y0, pair[0].x0))]
