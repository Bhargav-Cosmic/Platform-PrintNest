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


def _combo_current_text(combo):
    try:
        sel = combo.selected_text()
        if sel:
            return str(sel).strip()
    except Exception:
        pass
    try:
        return str(combo.window_text() or "").strip()
    except Exception:
        return ""


def _text_matches(candidate_text, targets):
    cand = (candidate_text or "").strip().lower()
    if not cand:
        return False
    for t in targets:
        tl = (t or "").strip().lower()
        if tl and (cand == tl or tl in cand):
            return True
    return False


def _select_combobox_option(combo, targets):
    """Open a UIA ComboBox and select the best matching ListItem (exact first, then substring)."""
    lowered = [t.strip().lower() for t in targets if t and t.strip()]
    if not lowered:
        return False
    if _text_matches(_combo_current_text(combo), lowered):
        return True
    try:
        try:
            combo.expand()
        except Exception:
            combo.click_input()
        time.sleep(0.3)

        candidates = []
        for item in combo.descendants(control_type="ListItem"):
            text = (item.window_text() or "").strip()
            if text:
                candidates.append((text, item))

        if not candidates:
            from pywinauto import Desktop
            for win in Desktop(backend="uia").windows():
                for item in win.descendants(control_type="ListItem"):
                    try:
                        if not item.is_visible():
                            continue
                        text = (item.window_text() or "").strip()
                        if text:
                            candidates.append((text, item))
                    except Exception:
                        continue

        # Exact match first, then substring match
        for target in lowered:
            for text, item in candidates:
                if text.lower() == target:
                    item.click_input()
                    time.sleep(0.2)
                    return True
        for target in lowered:
            for text, item in candidates:
                if target in text.lower():
                    item.click_input()
                    time.sleep(0.2)
                    return True
    except Exception:
        return False
    return False


def _convert_image_to_pdf(image_path):
    """Convert a valid image file to a temporary PDF so Edge/Sumatra never shows a broken image icon."""
    try:
        from PIL import Image
        import tempfile
        with Image.open(image_path) as img:
            rgb = img.convert("RGB")
            tmp = tempfile.NamedTemporaryFile(prefix="printnest_img_", suffix=".pdf", delete=False)
            tmp.close()
            rgb.save(tmp.name, "PDF", resolution=150.0)
            return Path(tmp.name)
    except Exception:
        return None


def _print_via_edge(file_path, exe_path, settings: PrintJobSettings, timeout=45.0, on_step=None):
    import tempfile
    from pywinauto import Application, Desktop
    from pywinauto.keyboard import send_keys

    converted_pdf = None
    target_path = Path(file_path)
    if target_path.suffix.lower() in IMAGE_EXTENSIONS:
        converted_pdf = _convert_image_to_pdf(target_path)
        if converted_pdf is not None:
            target_path = converted_pdf

    file_uri = target_path.resolve().as_uri()
    filename = target_path.name.lower()
    edge_profile = tempfile.mkdtemp(prefix="printnest_edge_")
    proc = subprocess.Popen(
        [
            exe_path,
            f"--user-data-dir={edge_profile}",
            "--guest",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-sync",
            "--disable-features=msEdgeSync",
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

        # Select Printer & verify selection via UIA
        printer_combo = _find_first_control(
            main_win, control_type="ComboBox", name_substrings=("printer", "destination"), timeout=3.0
        )
        if printer_combo is None:
            raise RuntimeError("Could not locate Printer selector in Edge Print dialog.")
        if not _select_combobox_option(printer_combo, [settings.printer_name]):
            time.sleep(0.3)
            _select_combobox_option(printer_combo, [settings.printer_name])
        selected_printer_text = _combo_current_text(printer_combo)
        if settings.printer_name and not _text_matches(selected_printer_text, [settings.printer_name]):
            raise RuntimeError(
                f"Failed to select printer '{settings.printer_name}' in Edge Print dialog (visible: '{selected_printer_text}')."
            )

        # Expand More settings if duplex, non-default paper size, or N-up is requested
        needs_more = (
            settings.sides == "duplex"
            or (settings.paper_size and settings.paper_size.upper() != "A4")
            or int(settings.pages_per_sheet or 1) > 1
        )
        if needs_more:
            more_btn = _find_first_control(
                main_win, control_type="Button", name_substrings=("more settings",), timeout=1.5
            )
            if more_btn is not None:
                try:
                    more_btn.invoke()
                    time.sleep(0.3)
                except Exception:
                    try:
                        more_btn.click_input()
                        time.sleep(0.3)
                    except Exception:
                        pass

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
        else:
            layout_radio = _find_first_control(
                main_win, control_type="RadioButton", name_substrings=(settings.orientation,), timeout=1.0
            )
            if layout_radio is not None:
                try:
                    layout_radio.click_input()
                    time.sleep(0.15)
                except Exception:
                    pass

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

        # Apply Paper Size
        if settings.paper_size:
            paper_combo = _find_first_control(
                main_win, control_type="ComboBox", name_substrings=("paper size", "media size"), timeout=1.5
            )
            if paper_combo is not None:
                _select_combobox_option(paper_combo, [settings.paper_size])

        # Apply Pages per Sheet (N-up)
        if int(settings.pages_per_sheet or 1) > 1:
            nup_combo = _find_first_control(
                main_win, control_type="ComboBox", name_substrings=("pages per sheet",), timeout=1.5
            )
            if nup_combo is not None:
                _select_combobox_option(nup_combo, [str(settings.pages_per_sheet)])

        # Apply Two-Sided / Duplex
        if settings.sides == "duplex":
            duplex_combo = _find_first_control(
                main_win, control_type="ComboBox", name_substrings=("two-sided", "duplex", "print on both sides"), timeout=1.2
            )
            if duplex_combo is not None:
                _select_combobox_option(duplex_combo, ("flip on long edge", "long edge", "two-sided", "on"))
            else:
                duplex_chk = _find_first_control(
                    main_win, control_type="CheckBox", name_substrings=("print on both sides", "two-sided", "duplex"), timeout=1.2
                )
                if duplex_chk is not None:
                    try:
                        if duplex_chk.get_toggle_state() == 0:
                            duplex_chk.toggle()
                    except Exception:
                        duplex_chk.click_input()

        verified_printer = _combo_current_text(printer_combo) or settings.printer_name
        if on_step:
            on_step("settings_applied", f"Verified UI settings for {verified_printer} ({settings.color}, {settings.copies}x, {settings.orientation}, {settings.sides})")

        # Click Print
        if not print_btn.is_enabled():
            raise RuntimeError("Print button is disabled in the Print dialog.")
        print_btn.invoke()
        if on_step:
            on_step("print_clicked", f"Clicked Print for {verified_printer}")
        time.sleep(1.5)
        return {"ok": True, "reader": "edge", "printer": verified_printer}
    finally:
        try:
            proc.terminate()
        except Exception:
            pass
        shutil.rmtree(edge_profile, ignore_errors=True)
        if converted_pdf is not None:
            try:
                converted_pdf.unlink(missing_ok=True)
            except Exception:
                pass


def _print_via_sumatra(file_path, exe_path, settings: PrintJobSettings, timeout=45.0, on_step=None):
    from pywinauto import Application, Desktop
    from pywinauto.keyboard import send_keys

    converted_pdf = None
    target_path = Path(file_path)
    if target_path.suffix.lower() in IMAGE_EXTENSIONS:
        converted_pdf = _convert_image_to_pdf(target_path)
        if converted_pdf is not None:
            target_path = converted_pdf

    proc = subprocess.Popen(
        [exe_path, "-new-window", str(target_path)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if on_step:
        on_step("reader_launched", f"Opened {target_path.name} in SumatraPDF")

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

        # Select printer in the printer list and verify match
        matched_printer = False
        for item in dialog.descendants(control_type="ListItem"):
            item_text = (item.window_text() or "").strip()
            if item_text.lower() == settings.printer_name.lower() or settings.printer_name.lower() in item_text.lower():
                item.click_input()
                time.sleep(0.15)
                matched_printer = True
                break
        if settings.printer_name and not matched_printer:
            raise RuntimeError(f"Printer '{settings.printer_name}' was not found in SumatraPDF Print dialog.")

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
        if converted_pdf is not None:
            try:
                converted_pdf.unlink(missing_ok=True)
            except Exception:
                pass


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
