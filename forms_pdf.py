"""Lectura y edición de AcroForm con PyMuPDF 1.26.6, sin ejecutar eventos JS."""

from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
from math import isfinite
import re
from unicodedata import normalize

import pymupdf as fitz
from pymupdf import mupdf as mu


_TYPES = {
    fitz.PDF_WIDGET_TYPE_TEXT: "text",
    fitz.PDF_WIDGET_TYPE_CHECKBOX: "checkbox",
    fitz.PDF_WIDGET_TYPE_COMBOBOX: "combo",
    fitz.PDF_WIDGET_TYPE_LISTBOX: "list",
    fitz.PDF_WIDGET_TYPE_RADIOBUTTON: "radio",
}
_UNSAFE_TEXT = (fitz.PDF_TX_FIELD_IS_PASSWORD | fitz.PDF_TX_FIELD_IS_FILE_SELECT |
                fitz.PDF_TX_FIELD_IS_RICH_TEXT)


def _pdf(page):
    pdf = fitz._as_pdf_document(page.parent)
    mu.pdf_disable_js(pdf)
    return pdf


def _array(obj):
    return [mu.pdf_array_get(obj, i) for i in range(mu.pdf_array_len(obj))]


def _tree(pdf):
    """Indexar nombres completos desde /Fields, sin asumir que /Annots es correcto."""
    form = mu.pdf_dict_getp(mu.pdf_trailer(pdf), "Root/AcroForm")
    names = defaultdict(list)
    seen = set()
    pending = [(item, "", 0) for item in _array(mu.pdf_dict_gets(form, "Fields"))]
    while pending:
        node, prefix, parent = pending.pop()
        ref = mu.pdf_to_num(node)
        if not ref or ref in seen:
            raise ValueError("El árbol de campos contiene referencias repetidas o no válidas.")
        seen.add(ref)
        if mu.pdf_to_num(mu.pdf_dict_gets(node, "Parent")) != parent:
            # El widget y el árbol deben identificar el mismo campo.
            raise ValueError("Hay campos sin una referencia válida a su padre.")
        local = mu.pdf_to_text_string(mu.pdf_dict_gets(node, "T"))
        name = ".".join(part for part in (prefix, local) if part)
        if local:
            names[name].append(node)
        children = _array(mu.pdf_dict_gets(node, "Kids"))
        pending.extend((child, name, ref) for child in children)
    return names, bool(mu.pdf_dict_gets(form, "XFA").m_internal)


def _box(page, widget):
    r = widget.rect * page.rotation_matrix
    return dict(x=round(r.x0, 3), y=round(r.y0, 3), w=round(r.width, 3), h=round(r.height, 3))


def _on(widget):
    normal = mu.pdf_dict_getp(mu.pdf_annot_obj(widget._annot.this), "AP/N")
    states = [mu.pdf_to_name(mu.pdf_dict_get_key(normal, i)) for i in range(mu.pdf_dict_len(normal))]
    active = [name for name in states if name and name != "Off"]
    if len(active) != 1 or "Off" not in states:
        raise ValueError("El botón no tiene dos apariencias inequívocas.")
    for state in states:
        if not mu.pdf_is_stream(mu.pdf_dict_gets(normal, state)):
            raise ValueError("Falta la apariencia de una opción del botón.")
    return active[0]


def _choices(owner):
    pairs = []
    for opt in _array(mu.pdf_dict_gets_inheritable(owner, "Opt")):
        if mu.pdf_is_string(opt):
            code = label = mu.pdf_to_text_string(opt)
        elif mu.pdf_array_len(opt) == 2:
            code, label = (mu.pdf_to_text_string(v) for v in _array(opt))
        else:
            raise ValueError("El campo contiene opciones no compatibles.")
        pairs.append((label, code))
    if any(len(set(col)) != len(pairs) for col in zip(*pairs)):
        raise ValueError("El campo contiene opciones repetidas.")
    return dict(pairs)


@dataclass
class _Field:
    info: dict
    widgets: list
    owner: object = None
    codes: dict | None = None

    def configure(self, page, names, xfa):
        info, widgets = self.info, self.widgets
        name, kind = info["name"], info["kind"]
        if xfa:
            raise ValueError("El formulario incluye datos XFA.")
        if not name or len(names.get(name, [])) != 1:
            raise ValueError("El nombre del campo es ambiguo o falta en AcroForm.")
        owner = self.owner = names[name][0]
        info["readOnly"] |= bool(mu.pdf_field_flags(owner) & fitz.PDF_FIELD_IS_READ_ONLY)
        kids = _array(mu.pdf_dict_gets(owner, "Kids"))
        order = [mu.pdf_to_num(k) for k in kids] or [mu.pdf_to_num(owner)]
        if sorted(w.xref for w in widgets) != sorted(order):
            raise ValueError("Campo compartido entre páginas o sin vinculación completa.")
        if any(_TYPES.get(w.field_type) != kind for w in widgets):
            raise ValueError("Tipo de campo no compatible.")
        if any(w.field_display in (1, 3) or w.rect.is_empty for w in widgets):
            raise ValueError("El campo está oculto o no tiene una posición válida.")
        if any(w.script_calc for w in widgets):
            raise ValueError("Campo calculado por el lector de PDF.")
        if len(widgets) > 1 and kind != "radio":
            raise ValueError("Este campo tiene varias representaciones vinculadas.")
        w = widgets[0]
        value = mu.pdf_dict_gets_inheritable(owner, "V")
        if mu.pdf_is_array(value):
            raise ValueError("No se puede editar una selección múltiple.")
        if kind == "text":
            if w.field_flags & _UNSAFE_TEXT:
                raise ValueError("Campo de contraseña, archivo o texto enriquecido.")
            info["value"] = _newlines(w.field_value or "")
        elif kind in ("combo", "list"):
            if w.field_flags & fitz.PDF_CH_FIELD_IS_MULTI_SELECT:
                raise ValueError("La lista permite varias selecciones simultáneas.")
            self.codes = _choices(owner)
            info["options"] = list(self.codes)
            if not self.codes and not info["editable"]:
                raise ValueError("El campo no incluye opciones.")
            raw = w.field_value or ""
            labels = {code: label for label, code in self.codes.items()}
            info["value"] = labels.get(raw, raw)
        elif kind == "checkbox":
            state = _on(w)
            info["options"] = ["Off", state]
            info["value"] = mu.pdf_to_name(value) or mu.pdf_to_name(mu.pdf_dict_gets(owner, "AS")) or "Off"
            if info["value"] not in info["options"]:
                raise ValueError("No se reconoce el valor de la casilla.")
        elif kind == "radio":
            widgets.sort(key=lambda item: order.index(item.xref))
            states = [_on(item) for item in widgets]
            labels = list(_choices(owner)) or states
            if len(set(states)) != len(states) or len(labels) != len(states):
                raise ValueError("El grupo de opciones no identifica cada botón de forma única.")
            self.codes = dict(zip(labels, states))
            current = mu.pdf_to_name(value) or "Off"
            if current != "Off" and current not in states:
                raise ValueError("El valor de la selección no coincide con sus botones.")
            info["value"] = labels[states.index(current)] if current != "Off" else ""
            info["options"] = labels
            info["boxes"] = [dict(_box(page, item), option=label) for item, label in zip(widgets, labels)]
        else:
            raise ValueError("Este tipo de campo no se puede rellenar.")


def _fields(page, pdf):
    grouped = defaultdict(list)
    for widget in page.widgets():
        grouped[widget.field_name or ""].append(widget)
    if not grouped:
        return
    try:
        names, xfa = _tree(pdf)
    except ValueError:
        names, xfa = {}, False
    for name, widgets in grouped.items():
        w = widgets[0]
        flags = w.field_flags
        kind = _TYPES.get(w.field_type, "unsupported")
        info = dict(
            id="form-" + sha256(name.encode("utf-8")).hexdigest()[:24],
            name=name, label=w.field_label or name or "Campo sin nombre", kind=kind,
            value="", options=[], **_box(page, w),
            readOnly=any(bool(item.field_flags & fitz.PDF_FIELD_IS_READ_ONLY) for item in widgets),
            required=bool(flags & fitz.PDF_FIELD_IS_REQUIRED),
            multiline=bool(kind == "text" and flags & fitz.PDF_TX_FIELD_IS_MULTILINE),
            editable=bool(kind == "combo" and flags & fitz.PDF_CH_FIELD_IS_EDIT),
            maxLength=max(0, w.text_maxlen or 0) if kind == "text" else 0,
        )
        entry = _Field(info, widgets)
        try:
            entry.configure(page, names, xfa)
        except ValueError as exc:
            info.update(kind="unsupported", readOnly=True, reason=str(exc))
        yield entry


def extract(page) -> list[dict]:
    """Un registro por campo lógico de la página, con coordenadas visibles en puntos."""
    return [f.info for f in _fields(page, _pdf(page))]


def _newlines(value):
    return value.replace("\r\n", "\n").replace("\r", "\n")


def _valid(info, value):
    name, kind = info["label"], info["kind"]
    if info["readOnly"]:
        raise ValueError(f"El campo «{name}» es de solo lectura o no es compatible.")
    if not isinstance(value, str) or "\x00" in value:
        raise ValueError(f"Se esperaba texto en «{name}».")
    value = _newlines(value)
    if not info["multiline"] and "\n" in value:
        raise ValueError(f"El campo «{name}» solo admite una línea.")
    if info["maxLength"] and len(value) > info["maxLength"]:
        raise ValueError(f"El campo «{name}» admite hasta {info['maxLength']} caracteres.")
    if kind == "checkbox" and value not in info["options"]:
        raise ValueError(f"Estado de casilla no válido para «{name}».")
    if kind in ("list", "combo", "radio") and value and value not in info["options"] and not info["editable"]:
        raise ValueError(f"Selecciona una opción válida para «{name}».")
    return value


def _highlight(widget, normal):
    """MuPDF dibuja la lista desde /TI, pero no distingue la fila seleccionada."""
    doc = widget.parent.parent
    ref = mu.pdf_to_num(normal)
    stream = doc.xref_stream(ref)
    # Solo intervenir en la apariencia recién generada y con el formato
    # esperado. El recorte y los recursos originales siguen en el XObject.
    match = re.search(rb"\nBT\n[^\n]*\n[-.\d]+ ([.\d]+) Td\n0 -([.\d]+) Td\n", stream)
    if not match:
        return
    top, leading = (float(v) for v in match.groups())
    width = mu.pdf_to_real(mu.pdf_array_get(mu.pdf_dict_gets(normal, "BBox"), 2))
    if width <= 0 or leading <= 0:
        return
    rgb = ".76 .87 1" if sum(widget.text_color or ()) < 1.6 else ".11 .31 .57"
    bar = f"\nq {rgb} rg 0 {top - 1.19 * leading:.3f} {width:.3f} {leading:.3f} re f Q"
    doc.update_stream(ref, stream[:match.start()] + bar.encode("ascii") + stream[match.start():])


def _update(pdf, entry, value):
    kind = entry.info["kind"]
    owner = entry.owner
    code = (entry.codes or {}).get(value, value)
    if kind in ("checkbox", "radio"):
        # Mantener los nombres y flujos /AP originales. Un radio usa un /V
        # canónico en el padre y un /AS independiente por cada botón.
        mu.pdf_dict_put_name(owner, fitz.PDF_NAME("V"), code or "Off")
        for item in entry.widgets:
            obj = mu.pdf_annot_obj(item._annot.this)
            mu.pdf_dict_put_name(obj, fitz.PDF_NAME("AS"), code if code == _on(item) else "Off")
            if item.xref != mu.pdf_to_num(owner):
                mu.pdf_dict_dels(obj, "V")
        return

    widget = entry.widgets[0]
    annot = widget._annot.this
    obj = mu.pdf_annot_obj(annot)
    # El indicador final evita ejecutar eventos del documento. Generar /AP
    # con la etiqueta visible, conservando el código de exportación en /V.
    if not mu.pdf_set_field_value(pdf, owner, value, 1):
        raise ValueError(f"No se pudo escribir el campo «{entry.info['label']}».")
    if kind in ("combo", "list"):
        mu.pdf_dict_dels(owner, "I")
        index = entry.info["options"].index(value) if value in entry.info["options"] and value else -1
        if index >= 0:
            selected = mu.pdf_new_array(pdf, 1)
            mu.pdf_array_push_int(selected, index)
            mu.pdf_dict_put(owner, fitz.PDF_NAME("I"), selected)
        if kind == "list":
            mu.pdf_dict_put_int(owner, fitz.PDF_NAME("TI"), max(0, index))
    if widget.xref != mu.pdf_to_num(owner):
        mu.pdf_dict_dels(obj, "V")
    mu.pdf_dirty_annot(annot)
    mu.pdf_update_annot(annot)
    mu.pdf_dict_put_text_string(owner, fitz.PDF_NAME("V"), code)
    normal = mu.pdf_dict_getp(obj, "AP/N")
    if not mu.pdf_is_stream(normal):
        raise ValueError(f"No se pudo crear la apariencia de «{entry.info['label']}».")
    if kind == "list" and value:
        _highlight(widget, normal)


def apply(page, changes: dict) -> None:
    """Validar el lote antes de escribir los campos de una copia de trabajo."""
    if not isinstance(changes, dict):
        raise ValueError("Los cambios de formulario deben asociar identificadores y valores.")
    if not changes:
        return
    pdf = _pdf(page)
    fields = {item.info["id"]: item for item in _fields(page, pdf)}
    if changes.keys() - fields.keys():
        raise ValueError("El campo solicitado no pertenece a esta página.")
    jobs = []
    for key, value in changes.items():
        entry = fields[key]
        value = _valid(entry.info, value)
        if value == entry.info["value"]:
            continue
        if (entry.info["editable"] and value not in entry.codes and value in entry.codes.values()):
            raise ValueError("Ese texto coincide con el código interno de otra opción.")
        if (entry.info["kind"] == "radio" and not value and
                entry.widgets[0].field_flags & fitz.PDF_BTN_FIELD_IS_NO_TOGGLE_TO_OFF):
            raise ValueError("Selecciona otra opción antes de desmarcar este grupo.")
        jobs.append((entry, value))
    for entry, value in jobs:
        _update(pdf, entry, value)


def _resources(doc, pdf):
    """Registrar las fuentes para que otros lectores puedan editar el formulario."""
    form = mu.pdf_dict_getp(mu.pdf_trailer(pdf), "Root/AcroForm")
    for short, description in (("Helv", "/Helvetica /Encoding /WinAnsiEncoding"), ("ZaDb", "/ZapfDingbats")):
        path = "DR/Font/" + short
        if mu.pdf_dict_getp(form, path).m_internal:
            continue
        ref = doc.get_new_xref()
        doc.update_object(ref, f"<< /Type /Font /Subtype /Type1 /BaseFont {description} >>")
        mu.pdf_dict_putp(form, path, mu.pdf_new_indirect(pdf, ref, 0))


def create(page, definitions: list[dict]) -> None:
    """Añadir campos de texto o casillas, sin aplanarlos ni cambiar otras páginas."""
    if not isinstance(definitions, list):
        raise ValueError("Se esperaba una lista de campos nuevos.")
    if not definitions:
        return
    pdf = _pdf(page)
    names, xfa = _tree(pdf)
    if xfa:
        raise ValueError("No se pueden añadir campos en un formulario XFA.")
    used = {normalize("NFC", name).casefold() for name in names}
    planned = []
    for spec in definitions:
        if not isinstance(spec, dict) or spec.get("kind") not in ("text", "checkbox"):
            raise ValueError("Solo se pueden crear campos de texto y casillas.")
        name = spec.get("name")
        if not isinstance(name, str) or not name.strip() or re.search(r"[.\x00-\x1f]", name) or len(name) > 128:
            raise ValueError("Usa un nombre de campo de hasta 128 caracteres sin puntos ni saltos de línea.")
        name = normalize("NFC", name.strip())
        if name.casefold() in used:
            raise ValueError(f"Ya existe un campo con el nombre «{name}».")
        used.add(name.casefold())
        x, y, w, h = (spec.get(k) for k in ("x", "y", "w", "h"))
        if not all(type(n) in (float, int) and isfinite(n) for n in (x, y, w, h)):
            raise ValueError("La posición del campo no es válida.")
        if min(w, h) < 8 or min(x, y) < 0 or x + w > page.rect.width + .01 or y + h > page.rect.height + .01:
            raise ValueError("Coloca el campo dentro de la página con un tamaño mínimo de 8 × 8 puntos.")
        multiline, required = spec.get("multiline", False), spec.get("required", False)
        check = spec["kind"] == "checkbox"
        if type(multiline) is not bool or type(required) is not bool or (check and multiline):
            raise ValueError("Las propiedades del campo no son compatibles.")
        value = spec.get("value", "")
        value = _valid(dict(label=name, kind=spec["kind"], readOnly=False, multiline=multiline,
                            maxLength=0, options=["Off", "Yes"]), "Off" if check and value == "" else value)
        widget = fitz.Widget()
        widget.field_name = name
        widget.field_type = fitz.PDF_WIDGET_TYPE_CHECKBOX if check else fitz.PDF_WIDGET_TYPE_TEXT
        widget.field_value = value
        widget.field_flags = ((fitz.PDF_FIELD_IS_REQUIRED if required else 0) |
                              (fitz.PDF_TX_FIELD_IS_MULTILINE if multiline else 0))
        widget.border_width = .8
        widget.border_color = (.41, .48, .60)
        widget.text_fontsize = min(11, .55 * h) if multiline else 0
        planned.append((widget, fitz.Rect(x, y, x + w, y + h)))
    rotation = page.rotation
    matrix = page.rotation_matrix
    if rotation in (90, 180):
        matrix.e = page.rect.width
    if rotation in (180, 270):
        matrix.f = page.rect.height
    if rotation:
        page.set_rotation(0)
    try:
        for widget, rect in planned:
            widget.rect = rect * ~matrix
            annot = page.add_widget(widget)
            if annot is None:
                raise ValueError("No se pudo crear el campo de formulario.")
            if rotation:
                page.parent.xref_set_key(annot.xref, "MK/R", str(rotation))
                mu.pdf_dirty_annot(annot.this)
                mu.pdf_update_annot(annot.this)
        _resources(page.parent, pdf)
    finally:
        if rotation:
            page.set_rotation(rotation)
