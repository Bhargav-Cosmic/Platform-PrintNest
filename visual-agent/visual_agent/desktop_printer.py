"""Windows Desktop UI Automation printer (opens reader, presses Ctrl+P, applies settings, clicks Print)."""

from dataclasses import dataclass
import os
from pathlib import Path
import shutil
import subprocess
import time

from .automation import require_interactive_windows_desktop


@dataclass(frozen=True)
class PrintJobSettings:
    printer_name: str
    copies: int = 1
    color: str = "bw"          # "bw" | "color"
    sides: str = "single"      # "single" | "duplex"
    orientation: str = "portrait"  # "portrait" | "landscape"
    paper_size: str = "A4"     # "A4" | "A3" | "Letter" | "Legal"
    page_range: str = ""       # "" = all, or "1-3,5"
    pages_per_sheet: int = 1   # 1, 2, 4, 6, 9, 16


def discover_readers():
    """Return a dict of available desktop file readers on this Windows PC."""
    readers = {}
    if os.name != "nt":
        return readers

    local_app = os.environ.get("LOCALAPPDATA", "")
    prog_files = os.environ.get("ProgramFiles", r"C:\Program Files")
    prog_files_x86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")

    edge_candidates = [
        Path(prog_files_x86) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(prog_files) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]
    for candidate in edge_candidates:
        if candidate.is_file():
            readers["edge"] = str(candidate)
            break

    sumatra_candidates = [
        Path(prog_files) / "SumatraPDF" / "SumatraPDF.exe",
        Path(local_app) / "SumatraPDF" / "SumatraPDF.exe",
        Path(local_app) / "Programs" / "PrintNest Agent" / "tools" / "SumatraPDF.exe",
    ]
    which_sumatra = shutil.which("SumatraPDF.exe")
    if which_sumatra:
        sumatra_candidates.append(Path(which_sumatra))
    for candidate in sumatra_candidates:
        if candidate.is_file():
            readers["sumatra"] = str(candidate)
            break

    return readers


def list_windows_printers():
    """Enumerate installed Windows printers via win32print when on Windows."""
    if os.name != "nt":
        return []
    try:
        import win32print
        default_name = ""
        try:
            default_name = win32print.GetDefaultPrinter()
        except Exception:
            pass
        flags = win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS
        printers = []
        for entry in win32print.EnumPrinters(flags, None, 2):
            name = entry.get("pPrinterName") or ""
            if not name:
                continue
            status_bits = int(entry.get("Status") or 0)
            attrs = int(entry.get("Attributes") or 0)
            work_offline = bool(attrs & 0x00000400)  # PRINTER_ATTRIBUTE_WORK_OFFLINE
            is_error = bool(status_bits & (0x00000002 | 0x00000080 | 0x00000400))
            is_virtual = any(
                v in name.lower() for v in ("microsoft print to pdf", "xps document writer", "onenote", "fax")
            )
            is_xerox = (not is_virtual) and any(
                k in name.lower() for k in ("xerox", "kyocera", "ricoh", "konica", "toshiba", "sharp", "workcentre", "versalink", "altalink", "ir-adv", "bizhub")
            )
            printers.append({
                "name": name,
                "is_default": name.lower() == default_name.lower(),
                "is_online": not work_offline and not is_error,
                "classification": "virtual" if is_virtual else "physical",
                "device_type": "xerox" if is_xerox else "printer",
            })
        return printers
    except Exception:
        return []


def choose_reader(preference="auto", readers=None):
    available = readers if readers is not None else discover_readers()
    pref = (preference or "auto").strip().lower()
    if pref in available:
        return pref, available[pref]
    if "edge" in available:
        return "edge", available["edge"]
    if "sumatra" in available:
        return "sumatra", available["sumatra"]
    raise RuntimeError("No supported desktop reader (Microsoft Edge or SumatraPDF) was found on this PC.")


def _find_first_control(root, control_type=None, name_substrings=(), auto_id=None, timeout=5.0):
    deadline = time.monotonic() + timeout
    lowered = [s.lower() for s in name_substrings if s]
    while time.monotonic() < deadline:
        try:
            kwargs = {}
            if control_type:
                kwargs["control_type"] = control_type
            if auto_id:
                kwargs["auto_id"] = auto_id
            for ctrl in root.descendants(**kwargs):
                try:
                    if not ctrl.is_visible():
                        continue
                    if not lowered:
                        return ctrl
                    text = (ctrl.window_text() or "").lower()
                    if any(sub in text for sub in lowered):
                        return ctrl
                except Exception:
                    continue
        except Exception:
            pass
        time.sleep(0.2)
    return None


def _select_combobox_option(combo, targets):
    """Open a UIA ComboBox and select the first matching ListItem."""
    lowered = [t.lower() for t in targets if t]
    if not lowered:
        return False
    try:
        combo.click_input()
        time.sleep(0.25)
        for item in combo.descendants(control_type="ListItem"):
            text = (item.window_text() or "").strip().lower()
            if any(t in text for t in lowered):
                item.click_input()
                time.sleep(0.15)
                return True
        # Fallback: check top-level popup list items
        from pywinauto import Desktop
        for win in Desktop(backend="uia").windows():
            for item in win.descendants(control_type="ListItem"):
                text = (item.window_text() or "").strip().lower()
                if any(t in text for t in lowered):
                    item.click_input()
                    time.sleep(0.15)
                    return True
    except Exception:
        return False
    return False


def _print_via_edge(file_path, exe_path, settings: PrintJobSettings, timeout=45.0, on_step=None):
    import tempfile
    from pywinauto import Application, Desktop
    from pywinauto.keyboard import send_keys

    file_uri = Path(file_path).resolve().as_uri()
    filename = Path(file_path).name.lower()
    edge_profile = tempfile.mkdtemp(prefix="printnest_edge_")
    proc = subprocess.Popen(
        [
            exe_path,
            f"--user-data-dir={edge_profile}",
            "--no-first-run",
            "--no-default-browser-check",
            "--new-window",
            "--disable-extensions",
            file_uri,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if on_step:
        on_step("reader_launched", f"Opened {Path(file_path).name} in Microsoft Edge")

    main_win = None
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            app = Application(backend="uia").connect(process=proc.pid, timeout=0.5)
            wins = [w for w in app.windows() if w.is_visible()]
            if wins:
                main_win = wins[0]
                break
        except Exception:
            pass
        for win in Desktop(backend="uia").windows():
            try:
                title = (win.window_text() or "").lower()
                if "edge" in title and filename in title and win.is_visible():
                    main_win = win
                    break
            except Exception:
                continue
        if main_win is not None:
            break
        time.sleep(0.3)

    if main_win is None:
        raise RuntimeError("Microsoft Edge window did not appear in time.")

    try:
        try:
            main_win.restore()
        except Exception:
            pass
        main_win.set_focus()
        time.sleep(1.5)
        send_keys("^p")
        if on_step:
            on_step("ctrl_p_sent", "Pressed Ctrl+P to open Print dialog")

        def _find_print_button(wait_sec):
            btn = _find_first_control(
                main_win, control_type="Button", name_substrings=("print",), timeout=wait_sec
            )
            if btn is not None:
                return btn, main_win
            for win in Desktop(backend="uia").windows():
                try:
                    if "print" in (win.window_text() or "").lower():
                        btn = _find_first_control(win, control_type="Button", name_substrings=("print",), timeout=1.5)
                        if btn is not None:
                            return btn, win
                except Exception:
                    continue
            return None, main_win

        # Locate Print button; if PDF was still loading or focus was missed, click & retry Ctrl+P once
        print_btn, main_win = _find_print_button(5.0)
        if print_btn is None:
            try:
                main_win.click_input()
            except Exception:
                main_win.set_focus()
            time.sleep(1.0)
            send_keys("^p")
            print_btn, main_win = _find_print_button(10.0)

        if print_btn is None:
            raise RuntimeError("Edge Print dialog did not open after Ctrl+P.")

        if on_step:
            on_step("dialog_opened", "Print dialog opened")

        # Select Printer
        printer_combo = _find_first_control(
            main_win, control_type="ComboBox", name_substrings=("printer", "destination"), timeout=3.0
        )
        if printer_combo is not None:
            _select_combobox_option(printer_combo, [settings.printer_name])

        # Apply Copies if > 1
        if settings.copies > 1:
            copies_edit = _find_first_control(
                main_win, control_type="Edit", name_substrings=("copies",), timeout=2.0
            )
            if copies_edit is not None:
                copies_edit.set_focus()
                send_keys("^a")
                send_keys(str(settings.copies))

        # Apply Color / B&W
        color_combo = _find_first_control(
            main_win, control_type="ComboBox", name_substrings=("color", "colour"), timeout=1.5
        )
        if color_combo is not None:
            targets = ("black and white", "grayscale", "monochrome") if settings.color == "bw" else ("color", "colour")
            _select_combobox_option(color_combo, targets)

        # Apply Orientation
        layout_combo = _find_first_control(
            main_win, control_type="ComboBox", name_substrings=("layout", "orientation"), timeout=1.5
        )
        if layout_combo is not None:
            _select_combobox_option(layout_combo, [settings.orientation])

        # Apply Page Range if specified
        if settings.page_range:
            pages_radio = _find_first_control(
                main_win, control_type="RadioButton", name_substrings=("custom", "pages"), timeout=1.5
            )
            if pages_radio is not None:
                pages_radio.click_input()
                time.sleep(0.15)
            pages_edit = _find_first_control(
                main_win, control_type="Edit", name_substrings=("e.g.", "pages", "range"), timeout=1.5
            )
            if pages_edit is not None:
                pages_edit.set_focus()
                send_keys("^a")
                send_keys(settings.page_range)

        if on_step:
            on_step("settings_applied", f"Applied print settings for {settings.printer_name}")

        # Click Print
        if not print_btn.is_enabled():
            raise RuntimeError("Print button is disabled in the Print dialog.")
        print_btn.invoke()
        if on_step:
            on_step("print_clicked", f"Clicked Print for {settings.printer_name}")
        time.sleep(1.5)
        return {"ok": True, "reader": "edge", "printer": settings.printer_name}
    finally:
        try:
            proc.terminate()
        except Exception:
            pass
        shutil.rmtree(edge_profile, ignore_errors=True)


def _print_via_sumatra(file_path, exe_path, settings: PrintJobSettings, timeout=45.0, on_step=None):
    from pywinauto import Application, Desktop
    from pywinauto.keyboard import send_keys

    proc = subprocess.Popen(
        [exe_path, "-new-window", str(file_path)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if on_step:
        on_step("reader_launched", f"Opened {Path(file_path).name} in SumatraPDF")

    try:
        app = Application(backend="uia").connect(process=proc.pid, timeout=10.0)
        main_win = app.top_window()
        main_win.wait("visible", timeout=10.0)
        main_win.set_focus()
        time.sleep(0.4)
        send_keys("^p")
        if on_step:
            on_step("ctrl_p_sent", "Pressed Ctrl+P to open Sumatra Print dialog")

        dialog = None
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            for win in Desktop(backend="uia").windows():
                try:
                    if win.process_id() == proc.pid and "print" in (win.window_text() or "").lower():
                        dialog = win
                        break
                except Exception:
                    continue
            if dialog is not None:
                break
            time.sleep(0.25)

        if dialog is None:
            raise RuntimeError("SumatraPDF Print dialog did not open after Ctrl+P.")

        if on_step:
            on_step("dialog_opened", "SumatraPDF Print dialog opened")

        # Select printer in the printer list
        for item in dialog.descendants(control_type="ListItem"):
            if settings.printer_name.lower() in (item.window_text() or "").lower():
                item.click_input()
                time.sleep(0.15)
                break

        # Set copies
        if settings.copies > 1:
            copies_edit = _find_first_control(dialog, control_type="Edit", name_substrings=("copies",), timeout=1.5)
            if copies_edit is not None:
                copies_edit.set_focus()
                send_keys("^a")
                send_keys(str(settings.copies))

        # Click Print
        print_btn = _find_first_control(dialog, control_type="Button", name_substrings=("print",), timeout=3.0)
        if print_btn is None or not print_btn.is_enabled():
            raise RuntimeError("SumatraPDF Print button was not found or is disabled.")
        print_btn.invoke()
        if on_step:
            on_step("print_clicked", f"Clicked Print for {settings.printer_name}")
        time.sleep(1.5)
        return {"ok": True, "reader": "sumatra", "printer": settings.printer_name}
    finally:
        try:
            proc.terminate()
        except Exception:
            pass
        shutil.rmtree(edge_profile, ignore_errors=True)


IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".webp"}
OFFICE_EXTENSIONS = {".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".rtf"}


def _find_libreoffice():
    if os.name != "nt":
        return shutil.which("soffice")
    candidates = [
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "LibreOffice" / "program" / "soffice.exe",
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "LibreOffice" / "program" / "soffice.exe",
    ]
    for c in candidates:
        if c.is_file():
            return str(c)
    return shutil.which("soffice.exe") or shutil.which("soffice")


def prepare_printable_file(file_path, temp_dir=None):
    """Ensure PDF, image, or Office file is ready for the desktop reader."""
    src = Path(file_path)
    ext = src.suffix.lower()
    if ext == ".pdf" or ext in IMAGE_EXTENSIONS or ext in {".txt", ".html", ".htm"}:
        return src, "edge" if ext in IMAGE_EXTENSIONS else None
    if ext in OFFICE_EXTENSIONS:
        soffice = _find_libreoffice()
        if not soffice:
            raise RuntimeError(
                f"Cannot open raw Office file ({ext}) directly without LibreOffice or server-side PDF conversion."
            )
        out_dir = Path(temp_dir) if temp_dir else src.parent
        subprocess.run(
            [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(out_dir), str(src)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=60,
        )
        converted = out_dir / f"{src.stem}.pdf"
        if not converted.is_file():
            raise RuntimeError(f"Office-to-PDF conversion did not produce {converted.name}")
        return converted, None
    raise RuntimeError(f"Unsupported file extension for desktop UI printing: {ext}")


def print_file_via_ui(file_path, settings: PrintJobSettings, reader_preference="auto", timeout=45.0, on_step=None):
    """Open file in desktop reader, press Ctrl+P, apply settings via UIA, and click Print."""
    require_interactive_windows_desktop()
    prepared_path, forced_reader = prepare_printable_file(file_path)
    pref = forced_reader or reader_preference
    reader_name, exe_path = choose_reader(pref)
    if reader_name == "edge":
        return _print_via_edge(prepared_path, exe_path, settings, timeout=timeout, on_step=on_step)
    return _print_via_sumatra(prepared_path, exe_path, settings, timeout=timeout, on_step=on_step)
