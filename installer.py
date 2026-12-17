"""Build the per-user Pliego installer using Windows Installer and CPython 3.12."""
from pathlib import Path
import msilib as m
from msilib import schema, sequence

root = Path(__file__).resolve().parent
exe = root / "dist" / "Pliego 4.0.1.exe"
product = "{C99BDCCD-BB42-428B-A4A8-04B41BE63709}"
upgrade = "{CF24B952-CCF8-4A43-B201-44D3956551AA}"
component = "{5DC5A14C-A2F2-4B11-BABE-B0C3E474D162}"
target = root / "dist" / "Pliego-4.0.1-x64.msi"
if not exe.is_file() or not m.AMD64:
    raise RuntimeError("Primero genera Pliego 4.0.1.exe con Python x64.")
db = m.init_database(str(target), schema, "Pliego", product, "4.0.1", "EdsonAcrota")
# Compressed, long file names and limited user privileges.
summary = db.GetSummaryInformation(1)
summary.SetProperty(m.PID_WORDCOUNT, 10)
summary.Persist()
del summary
for table in sequence.tables:
    m.add_data(db, table, [row for row in getattr(sequence, table) if row[2] > 0])
m.add_data(db, "Property", [
    ("UpgradeCode", upgrade), ("ARPNOMODIFY", "1"), ("INSTALLLEVEL", "1"),
    ("ARPURLINFOABOUT", "https://github.com/EdsonAcrota/editor-pdf"),
    ("ARPPRODUCTICON", "Pliego.ico"),
])
m.add_data(db, "Icon", [("Pliego.ico", m.Binary(str(root / "build" / "pliego.ico")))])
m.add_data(db, "Directory", [
    ("TARGETDIR", None, "SourceDir"),
    ("LocalAppDataFolder", "TARGETDIR", "."),
    ("Programs", "LocalAppDataFolder", "Programs"),
    ("INSTALLDIR", "Programs", "Pliego"),
    ("DesktopFolder", "TARGETDIR", "."),
    ("ProgramMenuFolder", "TARGETDIR", "."),
])
m.add_data(db, "Feature", [("Main", None, "Pliego", None, 1, 1, "INSTALLDIR", 0)])
m.add_data(db, "Component", [("App", component, "INSTALLDIR", 260, None, "Version")])
m.add_data(db, "FeatureComponents", [("Main", "App")])
cab = m.CAB("Pliego.cab")
cab.append(str(exe), "Pliego.exe", "PliegoExe")
m.add_data(db, "File", [("PliegoExe", "App", "Pliego.exe", exe.stat().st_size, None, None, 512, 1)])
m.add_data(db, "Shortcut", [
    (name, folder, "Pliego", "App", "[#PliegoExe]", None, "Pliego PDF", None,
     "Pliego.ico", 0, 1, "INSTALLDIR") for name, folder in
    (("Desktop", "DesktopFolder"), ("StartMenu", "ProgramMenuFolder"))
])
# Register an alternative handler only. Never change Windows UserChoice or the default PDF reader.
registry = [("Version", 1, r"Software\EdsonAcrota\Pliego", "Version", "4.0.1", "App")]
for ext in ("pdf", "pliego"):
    handler = "Pliego." + ext
    prefix = "Software\\Classes\\" + handler
    registry.extend([
        (ext+"Title", 1, prefix, None, "Pliego PDF", "App"),
        (ext+"Icon", 1, prefix+r"\DefaultIcon", None, '"[#PliegoExe]",0', "App"),
        (ext+"Command", 1, prefix+r"\shell\open\command", None, '"[#PliegoExe]" "%1"', "App"),
        (ext+"OpenWith", 1, "Software\\Classes\\."+ext+r"\OpenWithProgids", handler, "", "App"),
    ])
m.add_data(db, "Registry", registry)
cab.commit(db)
db.Commit()
print(target)
