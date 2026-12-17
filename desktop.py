"""Per-user Windows data and shell integration. Paths are never accepted from HTTP."""
import base64
from contextlib import closing
import ctypes
from ctypes import wintypes as wt
import json
import os
from pathlib import Path
import secrets
import sqlite3
import subprocess
import time
import webbrowser

from flask import abort, jsonify, request, Response
import pdf_notes
import pymupdf as fitz
import pdf_tools


def choose_files(save=None):
    # The native dialog returns paths only for files selected by the user.
    class Dialog(ctypes.Structure):
        _fields_ = [
            ("size", wt.DWORD), ("owner", wt.HWND), ("instance", wt.HINSTANCE),
            ("filter", wt.LPCWSTR), ("custom", wt.LPWSTR), ("max_custom", wt.DWORD),
            ("index", wt.DWORD), ("file", wt.LPWSTR), ("max_file", wt.DWORD),
            ("title_file", wt.LPWSTR), ("max_title", wt.DWORD), ("directory", wt.LPCWSTR),
            ("title", wt.LPCWSTR), ("flags", wt.DWORD), ("offset", wt.WORD), ("extension", wt.WORD),
            ("default", wt.LPCWSTR), ("data", wt.LPARAM), ("hook", ctypes.c_void_p),
            ("template", wt.LPCWSTR), ("reserved", ctypes.c_void_p),
            ("reserved_int", wt.DWORD), ("flags_ex", wt.DWORD),
        ]
    buf = ctypes.create_unicode_buffer(65536)
    dialog = Dialog()
    dialog.size = ctypes.sizeof(Dialog)
    dialog.filter = "PDF y proyectos Pliego\0*.pdf;*.pliego\0\0"
    dialog.file = ctypes.cast(buf, wt.LPWSTR)
    dialog.max_file = len(buf)
    dialog.title = "Abrir en Pliego"
    dialog.flags = 0x80000 | 0x1000 | 0x800 | 0x200 | 0x8 | 0x4
    ctypes.windll.user32.GetForegroundWindow.restype = wt.HWND
    dialog.owner = ctypes.windll.user32.GetForegroundWindow()
    choose = ctypes.windll.comdlg32.GetOpenFileNameW
    if save:
        buf.value = save.name
        dialog.filter = "PDF\0*.pdf\0\0"
        dialog.default = "pdf"
        dialog.title = "Guardar PDF con anotaciones"
        dialog.directory = str(save.parent) if save.is_absolute() else None
        dialog.flags = 0x80000 | 0x800 | 0x8 | 0x4 | 0x2
        choose = ctypes.windll.comdlg32.GetSaveFileNameW
    if not choose(ctypes.byref(dialog)):
        if ctypes.windll.comdlg32.CommDlgExtendedError():
            raise ValueError("No se pudo abrir el selector de Windows.")
        return []
    parts = buf[:].split("\0\0", 1)[0].split("\0")
    return [Path(parts[0])] if len(parts) == 1 else [Path(parts[0]) / name for name in parts[1:]]


class Desktop:
    def __init__(self, root, files=()):
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.db = self.root / "Pliego.sqlite3"
        self.token = secrets.token_urlsafe(32)
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS recent(id TEXT PRIMARY KEY,path TEXT UNIQUE,seen INTEGER);
              CREATE TABLE IF NOT EXISTS library(id TEXT PRIMARY KEY,name TEXT,png BLOB);
              CREATE TABLE IF NOT EXISTS reading(fingerprint TEXT PRIMARY KEY,page INTEGER DEFAULT 0,notes TEXT DEFAULT '[]');
              CREATE TABLE IF NOT EXISTS drafts(id TEXT PRIMARY KEY,name TEXT,seen INTEGER,data BLOB);
              CREATE TABLE IF NOT EXISTS companions(path TEXT PRIMARY KEY,hash TEXT);
            """)
        self.start = self.remember(files)

    def remember(self, paths):
        result = []
        with closing(sqlite3.connect(self.db)) as db, db:
            for file in paths:
                file = Path(file).absolute()
                if file.suffix.lower() not in (".pdf", ".pliego") or not file.is_file():
                    continue
                db.execute("INSERT INTO recent VALUES(?,?,?) ON CONFLICT(path) DO UPDATE SET seen=excluded.seen",
                           (secrets.token_hex(16), str(file), time.time_ns()))
                key = db.execute("SELECT id FROM recent WHERE path=?", (str(file),)).fetchone()[0]
                result.append(dict(id=key, name=file.name))
            db.execute("DELETE FROM recent WHERE id NOT IN (SELECT id FROM recent ORDER BY seen DESC LIMIT ?)",
                       (max(16, len(result)),))
        return result

    def launch(self, url):
        address = url + "#desktop=" + self.token
        for folder, suffix in (("ProgramFiles(x86)", "Microsoft/Edge/Application/msedge.exe"),
                               ("ProgramFiles", "Microsoft/Edge/Application/msedge.exe"),
                               ("ProgramFiles", "Google/Chrome/Application/chrome.exe"),
                               ("LOCALAPPDATA", "Google/Chrome/Application/chrome.exe")):
            if not os.getenv(folder):
                continue
            exe = Path(os.environ[folder]) / suffix
            if exe.is_file():
                subprocess.Popen([str(exe), "--no-first-run", "--no-default-browser-check",
                                  "--user-data-dir=" + str(self.root / "Ventana"), "--app=" + address])
                return
        webbrowser.open(address)

    def bind(self, session, key):
        with closing(sqlite3.connect(self.db)) as db:
            row = db.execute("SELECT path FROM recent WHERE id=?", (key,)).fetchone()
        if row:
            path = Path(row[0])
            if path.suffix.lower() == ".pdf" and pdf_notes.digest(path.read_bytes()) == session.fingerprint:
                session.path = path

    def save_pdf(self, session, req, build, lock):
        if session.protected and req.get("plainNotes") is not True:
            abort(403, "Confirma el guardado de notas sin cifrar.")
        if session.signed and req.get("confirmed") is not True:
            abort(403, "Confirma la copia sin firma.")
        path = session.path
        expected = session.saved_fp or session.fingerprint
        if session.signed or not path or req.get("asCopy"):
            base = path or Path(session.name).with_suffix(".pdf")
            suffix = " - copia sin firma" if session.signed else " - copia" if path else ""
            chosen = choose_files(base.with_name(base.stem + suffix + ".pdf"))
            if not chosen:
                return jsonify(cancelled=True)
            dest = chosen[0]
            if dest.suffix.lower() != ".pdf" or dest.is_symlink() or (path and path.resolve() == dest.resolve()):
                raise ValueError("Elige otro nombre de archivo con extensión .pdf.")
            expected = None
            if dest.exists():
                raw = dest.read_bytes()
                with fitz.open("pdf", raw) as other:
                    if other.needs_pass or pdf_tools._signed(other, raw):
                        raise ValueError("Ese PDF está firmado o protegido. Elige otro nombre.")
                expected = pdf_notes.digest(raw)
            path = dest
        with lock, closing(sqlite3.connect(self.db)) as db, db:
            order = [str(p["src"] if p["src"] is not None else p["uid"]) for p in req["pages"]]
            notes = self.read_notes(db, session)[1]
            mapped = self.map_notes(notes, order)
            if any(n["page"] not in order for n in notes):
                raise ValueError("Hay notas sin página. Restaura la página o cambia el anclaje antes de guardar.")
            data = pdf_notes.embed(build(session, req), session.password, mapped)
            if len(data) > 180 * 1024**2:
                abort(413)
            fp = pdf_notes.digest(data)
            try:
                pdf_notes.replace(path, data, expected)
            except OSError:
                raise ValueError("No se pudo guardar. Revisa los permisos o usa Guardar como.")
            if not session.signed:
                session.path, session.saved_fp, session.order = path, fp, order
                session.allow_plain_notes = True
            db.execute("INSERT OR REPLACE INTO reading VALUES(?,?,?)", (fp, req["page"], json.dumps(mapped)))
            warning = pdf_notes.markdown(db, path, fp, mapped)
        self.remember([path])
        return jsonify(name=path.name, fingerprint=fp, warning=warning, count=len(mapped))

    @staticmethod
    def map_notes(notes, order):
        if not order:
            return notes
        return [dict(n, page=str(order.index(n["page"]))) if n["page"] in order else n for n in notes]

    @staticmethod
    def read_notes(db, session):
        fp = session.saved_fp or session.fingerprint
        row = db.execute("SELECT page,notes FROM reading WHERE fingerprint=?", (fp,)).fetchone()
        if not row:
            return 0, session.embedded_notes
        notes = json.loads(row[1])
        if session.order:
            for n in notes:
                if n["page"].isdigit() and int(n["page"]) < len(session.order):
                    n["page"] = session.order[int(n["page"])]
        return row[0], notes

    def handle(self, action, lookup, build=None, lock=None):
        if not secrets.compare_digest(request.headers.get("X-Pliego-Desktop", ""), self.token):
            abort(403, "Abre esta función desde Pliego para Windows.")
        if action == "pick":
            return jsonify(self.remember(choose_files()))
        req = request.get_json(silent=True) or {}
        key = req.get("id")
        if action == "save":
            return self.save_pdf(lookup(req["key"]), req, build, lock)
        with closing(sqlite3.connect(self.db)) as db, db:
            if action == "home":
                recent = [dict(id=k, name=Path(p).name, folder=str(Path(p).parent))
                          for k, p in db.execute("SELECT id,path FROM recent ORDER BY seen DESC")]
                drafts = [dict(id=k, name=name, date=ts) for k, name, ts in
                          db.execute("SELECT id,name,seen FROM drafts ORDER BY seen DESC")]
                return jsonify(recent=recent, drafts=drafts, start=self.start)
            if action == "forget":
                db.execute("DELETE FROM recent WHERE id=?", (key,))
            elif action == "file":
                row = db.execute("SELECT path FROM recent WHERE id=?", (key,)).fetchone()
                if not row or not Path(row[0]).is_file():
                    abort(404, "No se encontró el archivo. Puede haberse movido.")
                path = Path(row[0])
                if path.stat().st_size > 180 * 1024**2:
                    abort(413)
                db.execute("UPDATE recent SET seen=? WHERE id=?", (time.time_ns(), key))
                return Response(path.read_bytes(), mimetype="application/octet-stream")
            elif action == "library":
                if req.get("remove"):
                    db.execute("DELETE FROM library WHERE id=?", (req["remove"],))
                if request.files:
                    png = request.files["png"].read()
                    if not png.startswith(b"\x89PNG\r\n\x1a\n") or len(png) > 12 * 1024**2:
                        abort(422, "PNG no válido.")
                    db.execute("INSERT OR REPLACE INTO library VALUES(?,?,?)",
                               (request.form["id"], request.form["name"], png))
                return jsonify([dict(id=i, name=n, png=base64.b64encode(p).decode()) for i,n,p in
                                db.execute("SELECT id,name,png FROM library ORDER BY name COLLATE NOCASE")])
            elif action in ("reading", "notes", "position"):
                session = lookup(req["key"])
                fp = session.saved_fp or session.fingerprint
                db.execute("INSERT OR IGNORE INTO reading(fingerprint,notes) VALUES(?,?)",
                           (fp, json.dumps(session.embedded_notes)))
                if action == "notes":
                    notes = self.map_notes(pdf_notes.validate(req.get("notes")), session.order)
                    db.execute("UPDATE reading SET notes=? WHERE fingerprint=?", (json.dumps(notes), fp))
                    if session.protected and not session.allow_plain_notes:
                        return jsonify(warning="Nota local. Confirma con Ctrl+S para crear el Markdown sin cifrar.")
                    return jsonify(warning=pdf_notes.markdown(db, session.path, fp, notes))
                elif action == "position":
                    db.execute("UPDATE reading SET page=? WHERE fingerprint=?", (int(req["page"]), fp))
                else:
                    page, notes = self.read_notes(db, session)
                    return jsonify(page=page, notes=notes)
            elif action == "snapshot":
                doc = lookup(req["key"])
                if doc.signed or doc.protected:
                    abort(403, "No se guardan borradores de PDF firmados o cifrados.")
                meta = json.dumps(dict(name=req["name"], pages=req["pages"]), ensure_ascii=False).encode()
                data = b"PLIEGO-1\n" + ("%010d" % len(meta)).encode() + meta + doc.data
                if len(data) > 180 * 1024**2:
                    abort(413)
                db.execute("INSERT OR REPLACE INTO drafts VALUES(?,?,?,?)",
                           (key, req["name"], int(time.time()*1000), data))
            elif action == "discard":
                db.execute("DELETE FROM drafts WHERE id=?", (key,))
            elif action == "restore":
                row = db.execute("SELECT data FROM drafts WHERE id=?", (key,)).fetchone()
                if not row:
                    abort(404, "Ese borrador ya no está disponible.")
                return Response(row[0], mimetype="application/octet-stream")
            else:
                abort(404)
        return jsonify(ok=True)
