"""Edit individual PDF image placements without replacing a shared bitmap."""

from math import isfinite
import re
import pymupdf as fitz
import pikepdf as pdf
import motor


def placements(page):
    result = []
    infos = page.get_image_info()
    clips = {}
    if infos:
        # Only parse for selection when there may be a cropped picture.
        # A scanner can emit a single large stream with no clipping at all.
        try:
            if page.get_xobjects() or re.search(rb"\bre\s+W", page.read_contents()):
                _walk(page, {}, infos, clips)
        except (pdf.PdfError, RuntimeError, ValueError, TypeError, IndexError, KeyError):
            # Unusual streams can still be read and exported without editing.
            clips.clear()
    for i, item in enumerate(infos):
        rect = clips.get(i, fitz.Rect(item["bbox"]) * motor._rotation(page))
        if rect.is_empty or not rect.intersects(page.rect):
            continue
        result.append(
            dict(
                id=f"im{i}",
                x=rect.x0,
                y=rect.y0,
                w=rect.width,
                h=rect.height,
                pixels=[item["width"], item["height"]],
            )
        )
    return result


def _private_resources(doc, target):
    # Copies and different pages often point to the same resource dictionary.
    owner = target
    visited = set()
    while doc.xref_get_key(owner, "Resources")[0] == "null":
        if owner in visited:
            raise ValueError("Recursos de página no válidos.")
        visited.add(owner)
        parent = doc.xref_get_key(owner, "Parent")
        if parent[0] != "xref":
            raise ValueError("No se pudieron separar los recursos de esta imagen.")
        owner = int(parent[1].split()[0])
    for path in ("Resources", "Resources/XObject"):
        kind, value = doc.xref_get_key(owner, path)
        if kind == "xref":
            value = doc.xref_object(int(value.split()[0]), compressed=True)
        if kind != "null":
            doc.xref_set_key(target, path, value)
        owner = target


def _matrix(doc, xref):
    raw = doc.xref_get_key(xref, "Matrix")[1]
    numbers = re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)", raw)
    return fitz.Matrix(*map(float, numbers)) if len(numbers) == 6 else fitz.Matrix(1, 1)


def _cm(matrix):
    return (" ".join(format(v, ".9f") for v in matrix) + " cm\n").encode()


def edit(page, edits):
    if not edits:
        return
    changes = {item["id"]: item.get("box") for item in edits}
    infos = page.get_image_info()
    if len(changes) != len(edits) or not changes.keys() <= {f"im{i}" for i in range(len(infos))}:
        raise ValueError("La imagen de origen cambió. Vuelve a abrir el documento.")
    _walk(page, changes, infos, {})


def _walk(page, changes, infos, clips):
    doc = page.parent
    rotation = page.rotation
    display = motor._rotation(page)
    if rotation:
        page.set_rotation(0)
    try:
        base = page.transformation_matrix * display
        forms = {(parent, name): xref for xref, name, parent, _ in page.get_xobjects()}
        images = {(row[-1], row[7]): row[0] for row in page.get_images(full=True)}
        index = 0
        visited = set()
        cache = {}

        detached = []

        def rewrite(parser, source, initial, frames=()):
            nonlocal index
            if source in visited or len(visited) >= 32:
                raise ValueError("El PDF tiene una estructura de imágenes recursiva.")
            visited.add(source)
            if source:
                bbox = doc.xref_get_key(source, "BBox")[1]
                coords = re.findall(r"[-+]?(?:\d+\.?\d*|\.\d+)", bbox)
                if len(coords) == 4:
                    frames = (*frames, fitz.Rect(*map(float, coords)) * initial)
            if source not in cache:
                data = doc.xref_stream(source) if source else page.read_contents()
                cache[source] = list(pdf.parse_content_stream(parser.make_stream(data)))
            instructions = cache[source]
            ctm, clip = initial, None
            stack, replacements, copies = [], {}, {}
            for pos, instruction in enumerate(instructions):
                args, op = instruction
                token = str(op)
                if token == "q":
                    stack.append((pos, ctm, clip))
                elif token == "Q" and stack:
                    _, ctm, clip = stack.pop()
                elif token == "cm":
                    ctm = fitz.Matrix(*map(float, args)) * ctm
                elif (
                    token == "re"
                    and pos + 1 < len(instructions)
                    and str(instructions[pos + 1].operator) in ("W", "W*")
                ):
                    x, y, width, height = map(float, args)
                    rect = fitz.Rect(x, y, x + width, y + height).normalize() * ctm
                    clip = rect if clip is None else clip & rect
                elif token in ("Do", "INLINE IMAGE"):
                    name = str(args[0])[1:] if token == "Do" else None
                    if (source, name) in forms:
                        form = forms[source, name]
                        copy = rewrite(parser, form, _matrix(doc, form) * ctm, frames)
                        if copy:
                            label = f"PliegoForm{copy}"
                            copies[label] = copy
                            replacements[pos] = (pos, f"/{label} Do".encode())
                        continue
                    if name and (source, name) not in images:
                        continue
                    key = f"im{index}"
                    index += 1
                    if key not in changes and (changes or clip is None):
                        continue
                    if index > len(infos):
                        raise ValueError("No se pudo localizar la imagen en los recursos del PDF.")
                    original = fitz.Rect(0, 0, 1, 1) * ctm
                    seen = fitz.Rect(infos[index - 1]["bbox"]) * display
                    if max(abs(a - b) for a, b in zip(original, seen)) > 0.5:
                        raise ValueError("No se pudo aislar la posición de la imagen con precisión.")
                    # Word and other writers clip an image to its original frame.
                    # Transform the isolated frame and image together when possible.
                    start, end, parent = pos, pos, ctm
                    for begin, outer, prior_clip in reversed(stack):
                        if end + 1 >= len(instructions) or str(instructions[end + 1].operator) != "Q":
                            break
                        if not all(
                            str(ins.operator) in ("cm", "re", "W", "W*", "n", "gs", "m", "l", "h", "c")
                            for ins in instructions[begin + 1 : start]
                        ):
                            break
                        start, end, parent = begin, end + 1, outer
                        # Only crop the handle box if the clip belongs exclusively
                        # to this image and will follow it when translated.
                        if clip is not None and prior_clip is None and original.intersects(clip):
                            original = original & clip
                            clips[index - 1] = original
                    if not changes:
                        continue
                    box = changes[key]
                    if box is None:
                        replacements[pos] = (pos, b"")
                        continue
                    x, y, w, h = box
                    if not all(isfinite(v) and abs(v) <= 1000000 for v in box) or min(w, h) <= 0:
                        raise ValueError("Dimensiones de imagen inválidas.")
                    dest = fitz.Rect(x, y, x + w, y + h)
                    # A form has a hard clip. Moving outside it would make the
                    # image disappear. Reuse the same bitmap on the page instead
                    # of widening the form and exposing other clipped graphics.
                    if any(dest not in frame for frame in frames):
                        matrix = ctm * original.torect(dest) * ~base
                        bounds = dest * ~base
                        mask = (
                            f"{bounds.x0:.7f} {bounds.y0:.7f} {bounds.width:.7f} "
                            f"{bounds.height:.7f} re W n"
                        ).encode()
                        if name:
                            ref = images[source, name]
                            label = f"PliegoImg{ref}_{index}"
                            detached.append((mask, matrix, f"/{label} Do".encode(), label, ref))
                        else:
                            detached.append(
                                (mask, matrix, pdf.unparse_content_stream([instruction]), None, None)
                            )
                        replacements[pos] = (pos, b"")
                        continue
                    delta = parent * original.torect(dest) * ~parent
                    wrapped = (
                        b"q\n"
                        + _cm(delta)
                        + pdf.unparse_content_stream(instructions[start : end + 1])
                        + b"\nQ"
                    )
                    replacements[start] = (end, wrapped)
            visited.remove(source)
            if not replacements:
                return None
            output, cursor = [], 0
            for start, (end, fragment) in sorted(replacements.items()):
                output.extend([pdf.unparse_content_stream(instructions[cursor:start]), fragment])
                cursor = end + 1
            output.append(pdf.unparse_content_stream(instructions[cursor:]))
            if not source and detached:
                output = [b"q", *output, b"Q"]
                for mask, matrix, operation, name, ref in detached:
                    if name:
                        copies[name] = ref
                    output.extend([b"q", mask, _cm(matrix), operation, b"Q"])
            new = doc.get_new_xref()
            doc.update_object(new, "<<>>")
            if source:
                doc.xref_copy(source, new)
            doc.update_stream(new, b"\n".join(output))
            if copies:
                target = new if source else page.xref
                _private_resources(doc, target)
                for name, ref in copies.items():
                    doc.xref_set_key(target, "Resources/XObject/" + name, f"{ref} 0 R")
            return new

        with pdf.new() as parser:
            result = rewrite(parser, 0, base)
        if not changes:
            if index != len(infos):
                clips.clear()
            return
        if not result or index != len(infos):
            raise ValueError("El PDF combina imágenes y capas que no se pudieron separar.")
        page.set_contents(result)
        if any(v is None for v in changes.values()):
            page.clean_contents(sanitize=True)
    finally:
        if rotation:
            page.set_rotation(rotation)
