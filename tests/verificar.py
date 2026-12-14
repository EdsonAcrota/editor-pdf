"""Independent verification of exported copies from the Chrome tests.

Run from the project root using an interpreter with pypdf and Poppler available.
"""
from pathlib import Path
import subprocess
import sys

from pypdf import PdfReader

folder = Path("tmp/qa-auto")


def inspect_file(name, png, password=None):
    path = folder / name
    pdf = PdfReader(path)
    assert pdf.is_encrypted == bool(password)
    if password:
        assert pdf.decrypt(password)
    text = "\n".join(p.extract_text() for p in pdf.pages)
    if png:
        subprocess.run(["pdftoppm", "-f", "1", "-l", "1", "-r", "96", "-singlefile",
                        "-png", str(path), str(folder / png)], check=True)
    print(name, len(pdf.pages), "páginas")
    return text


def inspect_workshop():
    root = Path("tmp/qa-taller")
    path = root / "resultado.pdf"
    pdf = PdfReader(path)
    assert len(pdf.pages) == 4
    assert "400.000" in pdf.pages[1].extract_text()
    fields = pdf.get_fields()
    assert fields["responsable"]["/V"] == "Natalia Pérez"
    assert fields["etapa"]["/V"] == "Planos"
    assert "Casa del Lago" in pdf.pages[3].extract_text()
    # A malformed soft mask can make Poppler drop the repair while still
    # returning zero and drawing both captions. Check diagnostics and images.
    result = subprocess.run(["pdftoppm", "-f", "4", "-l", "4", "-singlefile",
                             "-scale-to", "840", "-png", str(path), str(root / "otro-visor")],
                            check=True, capture_output=True)
    assert b"Syntax Error" not in result.stderr, result.stderr
    images = subprocess.run(["pdfimages", "-f", "4", "-l", "4", "-list", str(path)],
                            check=True, capture_output=True)
    assert b"smask" in images.stdout, images.stderr
    print("Taller verificado con pypdf y Poppler.")


if __name__ == "__main__":
    text = inspect_file("demo - editado.pdf", "exportado")
    assert "Casa del Río" in text and "Nota añadida" in text and "2031" in text
    assert "Casa del Valle" not in text and "2026" not in text
    scan = inspect_file("escaneo-editado.pdf", "escaneo-final")
    assert "Informe de revisión" in scan and "clasificación" not in scan
    assert "España" in scan and "quick brown fox" in scan
    private = inspect_file("clave-editada.pdf", None, password="lector")
    assert "Informe posterior" in private and "Informe anterior" not in private
    new = inspect_file("anadidos.pdf", None)
    assert "El año" in new
    if "--taller" in sys.argv:
        inspect_workshop()
    print("Verificación independiente completada.")
