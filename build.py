"""Empaqueta un ejecutable autónomo después de generar la interfaz."""
from pathlib import Path
import subprocess
import sys
import pymupdf as fitz
from PIL import Image

root = Path(__file__).resolve().parent
icon = root / "build" / "pliego.ico"
icon.parent.mkdir(exist_ok=True)
with fitz.open("src/mark.svg") as mark:
    page = mark[0]
    raster = page.get_pixmap(matrix=fitz.Matrix(256 / page.rect.width, 256 / page.rect.height), alpha=True)
    Image.frombytes("RGBA", (raster.width, raster.height), raster.samples).save(icon, format="ICO",
        sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])

subprocess.run([
    sys.executable, "-m", "PyInstaller", "--noconfirm", "--windowed", "--onefile",
    "--name", "Pliego 4.0.0", "--icon", str(icon), "--specpath", "build",
    "--collect-submodules", "fontTools.ttLib.tables",
    "--add-data", f"{root / 'web'};web",
    "--add-data", f"{root / 'assets' / 'demo.pdf'};assets",
    "--add-data", f"{root / 'assets' / 'estructura.pdf'};assets",
    "--add-data", f"{root / 'assets' / 'ocr'};assets/ocr",
    "--collect-all", "pymupdf", "--collect-data", "docx", "--log-level", "WARN", str(root / "app.py")
], check=True, cwd=root)
