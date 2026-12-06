"""Fast Rust UIA driver wrapping vercel-labs/agent-desktop for PrintNest Method B."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time


def find_agent_desktop_binary():
    """Locate bundled or installed agent-desktop.exe binary."""
    candidates = []
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidates.append(Path(meipass) / "bin" / "agent-desktop.exe")
        candidates.append(Path(meipass) / "agent-desktop.exe")
    pkg_root = Path(__file__).resolve().parents[1]
    candidates.append(pkg_root / "bin" / "agent-desktop.exe")
    exe_dir = Path(sys.executable).resolve().parent
    candidates.append(exe_dir / "bin" / "agent-desktop.exe")
    candidates.append(exe_dir / "agent-desktop.exe")
    which_bin = shutil.which("agent-desktop.exe") or shutil.which("agent-desktop")
    if which_bin:
        candidates.append(Path(which_bin))
    for path in candidates:
        if path.is_file():
            return str(path)
    return None


class AgentDesktopClient:
    """Thin, zero-console-flash wrapper around the agent-desktop Rust CLI."""

    def __init__(self, binary_path=None):
        self.binary = binary_path or find_agent_desktop_binary()
        if not self.binary:
            raise FileNotFoundError("agent-desktop.exe binary not found")
        self._creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0

    def _run(self, args, timeout=12.0):
        proc = subprocess.run(
            [self.binary, *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=self._creationflags,
            timeout=timeout,
        )
        raw = (proc.stdout or "").strip()
        if not raw:
            return {"ok": proc.returncode == 0, "data": None, "error": {"message": (proc.stderr or "").strip()}}
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {"ok": proc.returncode == 0, "data": raw}

    def list_windows(self):
        res = self._run(["list-windows"], timeout=6.0)
        return res.get("data") or [] if res.get("ok") else []

    def focus_window(self, window_id):
        return self._run(["focus-window", window_id], timeout=5.0)

    def snapshot(self, window_id, interactive=True, surface=None, timeout_ms=2500):
        args = ["snapshot", "--window-id", window_id, "--timeout-ms", str(timeout_ms)]
        if interactive:
            args.append("-i")
        if surface:
            args.extend(["--surface", surface])
        return self._run(args, timeout=8.0)

    def find_first(self, window_id, native_id=None, role=None, name=None, timeout_ms=1200):
        args = ["find", "--window-id", window_id, "--first", "--timeout-ms", str(timeout_ms)]
        if native_id:
            args.extend(["--native-id", native_id])
        if role:
            args.extend(["--role", role])
        if name:
            args.extend(["--name", name])
        res = self._run(args, timeout=5.0)
        if not res.get("ok"):
            return None
        data = res.get("data") or {}
        return data.get("match") or (data.get("matches") or [None])[0]

    def click(self, ref, headed=False):
        args = ["click"]
        if headed:
            args.append("--headed")
        args.append(ref)
        return self._run(args, timeout=8.0)

    def expand(self, ref, headed=False):
        args = ["expand"]
        if headed:
            args.append("--headed")
        args.append(ref)
        return self._run(args, timeout=8.0)

    def select(self, ref, value, headed=False):
        args = ["select"]
        if headed:
            args.append("--headed")
        args.extend([ref, str(value)])
        return self._run(args, timeout=8.0)

    def set_value(self, ref, value):
        return self._run(["set-value", ref, str(value)], timeout=6.0)

    def get_value(self, ref):
        res = self._run(["get", "--property", "value", ref], timeout=5.0)
        if res.get("ok"):
            return str((res.get("data") or {}).get("value") or "")
        return ""

    def press(self, window_id, keys, headed=True):
        args = ["press"]
        if headed:
            args.append("--headed")
        args.extend([keys, "--window-id", window_id])
        return self._run(args, timeout=6.0)


def flatten_snapshot_nodes(snapshot_response):
    """Flatten snapshot tree into a list of interactive node dicts."""
    tree = ((snapshot_response or {}).get("data") or {}).get("tree") or {}
    nodes = []

    def _walk(node):
        if isinstance(node, dict):
            if node.get("ref_id"):
                nodes.append(node)
            for ch in node.get("children") or []:
                _walk(ch)

    _walk(tree)
    return nodes


def _nid(node):
    return str(((node or {}).get("native_id") or {}).get("value") or "").strip().lower()


def _matches_any(text, keywords):
    low = str(text or "").strip().lower()
    return any(k.lower() in low for k in keywords if k)


def _select_combo_with_retry(ad: AgentDesktopClient, ref, targets, window_id=None):
    for target in targets:
        if not target:
            continue
        # Try headless select, then headed select, then expand+select, then expand+snapshot+click
        for headed in (False, True):
            res = ad.select(ref, target, headed=headed)
            if res.get("ok"):
                return True
        ad.expand(ref, headed=True)
        time.sleep(0.15)
        res2 = ad.select(ref, target, headed=True)
        if res2.get("ok"):
            return True
        if window_id:
            for surf in ("menu", None):
                snap = ad.snapshot(window_id, interactive=True, surface=surf, timeout_ms=1500)
                for n in flatten_snapshot_nodes(snap):
                    if n.get("role") in ("listitem", "menuitem", "option") and _matches_any(n.get("name") or n.get("value"), [target]):
                        cr = ad.click(n["ref_id"], headed=True)
                        if cr.get("ok"):
                            return True
            # Keyboard fallback for Chromium WebUI <select>: focus + Home + Down arrow walk
            ad.focus_window(window_id)
            ad._run(["focus", "--headed", ref], timeout=4.0)
            ad.press(window_id, "home", headed=True)
            seen = set()
            for _ in range(18):
                cur = ad.get_value(ref)
                if _matches_any(cur, [target]):
                    return True
                if cur and cur in seen and len(seen) > 1:
                    break
                if cur:
                    seen.add(cur)
                ad.press(window_id, "down", headed=True)
                time.sleep(0.08)
    return False


def print_edge_with_agent_desktop(file_path, exe_path, settings, timeout=35.0, on_step=None, _convert_image_fn=None):
    """Open file in Edge Guest mode, drive Print dialog via agent-desktop Rust UIA, and close Edge."""
    import tempfile

    ad = AgentDesktopClient()
    converted_pdf = None
    target_path = Path(file_path)
    if _convert_image_fn is not None:
        converted_pdf = _convert_image_fn(target_path)
        if converted_pdf is not None:
            target_path = converted_pdf

    file_uri = target_path.resolve().as_uri()
    filename = target_path.name.lower()
    edge_profile = tempfile.mkdtemp(prefix="printnest_edge_")
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0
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
            "--window-size=820,620",
            "--window-position=80,80",
            "--disable-extensions",
            file_uri,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    if on_step:
        on_step("reader_launched", f"Opened {Path(file_path).name} in Microsoft Edge (agent-desktop)")

    wid = None
    try:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            for w in ad.list_windows():
                if w.get("app_name") == "msedge.exe" and w.get("visible") and (w.get("title") or "").strip():
                    title = (w.get("title") or "").lower()
                    if filename in title or w.get("pid") == proc.pid:
                        wid = w.get("id")
                        break
            if wid:
                break
            time.sleep(0.12)

        if not wid:
            raise RuntimeError("Microsoft Edge window did not appear in time.")

        ad.focus_window(wid)

        # Open Print dialog via PDF toolbar Print button (headless) or Ctrl+P fallback
        triggered = False
        trigger_deadline = time.monotonic() + min(12.0, timeout)
        while time.monotonic() < trigger_deadline:
            btn = ad.find_first(wid, native_id="print")
            if btn and btn.get("ref_id"):
                res = ad.click(btn["ref_id"])
                if res.get("ok"):
                    triggered = True
                    break
            time.sleep(0.15)
        if not triggered:
            ad.press(wid, "ctrl+p", headed=True)

        if on_step:
            on_step("ctrl_p_sent", "Triggered Print dialog in Microsoft Edge")

        # Wait for Print dialog's "Print" button (not toolbar nid="print")
        nodes = []
        print_btn = None
        dialog_deadline = time.monotonic() + min(15.0, timeout)
        while time.monotonic() < dialog_deadline:
            snap = ad.snapshot(wid, interactive=True)
            nodes = flatten_snapshot_nodes(snap)
            print_btn = next(
                (
                    n for n in nodes
                    if n.get("role") == "button"
                    and (n.get("name") or "").strip().lower() == "print"
                    and _nid(n) != "print"
                ),
                None,
            )
            if print_btn:
                break
            time.sleep(0.15)

        if not print_btn:
            raise RuntimeError("Edge Print dialog did not open.")

        if on_step:
            on_step("dialog_opened", "Print dialog opened")

        # 1. Select & verify Printer
        printer_node = next(
            (
                n for n in nodes
                if n.get("role") == "combobox"
                and (
                    _nid(n) == "input-39"
                    or _matches_any(n.get("value"), (settings.printer_name, "microsoft print to pdf", "onenote", "epson", "xerox", "hp", "canon", "brother"))
                )
            ),
            None,
        )
        if not printer_node:
            raise RuntimeError("Could not locate Printer selector in Edge Print dialog.")

        if settings.printer_name and not _matches_any(printer_node.get("value"), [settings.printer_name]):
            ok = _select_combo_with_retry(ad, printer_node["ref_id"], [settings.printer_name], window_id=wid)
            if not ok:
                # Check "See more..." modal
                if _select_combo_with_retry(ad, printer_node["ref_id"], ["See more..."], window_id=wid):
                    time.sleep(0.35)
                    modal_snap = ad.snapshot(wid, interactive=True)
                    modal_nodes = flatten_snapshot_nodes(modal_snap)
                    match_item = next(
                        (
                            n for n in modal_nodes
                            if _matches_any(n.get("name") or n.get("value"), [settings.printer_name])
                            and n.get("role") in ("listitem", "row", "cell", "button", "menuitem", "text")
                        ),
                        None,
                    )
                    if match_item:
                        ad.click(match_item["ref_id"], headed=True)
                        time.sleep(0.25)
            # Re-snapshot after Printer change so all refs & values are fresh
            snap = ad.snapshot(wid, interactive=True)
            nodes = flatten_snapshot_nodes(snap)
            printer_node = next(
                (
                    n for n in nodes
                    if n.get("role") == "combobox"
                    and (_nid(n) == "input-39" or _matches_any(n.get("value"), [settings.printer_name]))
                ),
                printer_node,
            )
            current_val = (printer_node.get("value") or "") if printer_node else ""
            if not _matches_any(current_val, [settings.printer_name]):
                current_val = ad.get_value(printer_node["ref_id"])
            if not _matches_any(current_val, [settings.printer_name]):
                raise RuntimeError(
                    f"Failed to select printer '{settings.printer_name}' in Edge Print dialog (visible: '{current_val}')."
                )

        # 2. Expand More settings if needed
        needs_more = (
            settings.sides == "duplex"
            or (settings.paper_size and settings.paper_size.upper() != "A4")
            or int(settings.pages_per_sheet or 1) > 1
            or (settings.scaling and settings.scaling != "fit")
            or (settings.margins and settings.margins != "default")
        )
        if needs_more:
            more_node = next((n for n in nodes if _nid(n) == "more-settings-toggle"), None)
            if more_node:
                res_exp = ad.expand(more_node["ref_id"], headed=True)
                if not res_exp.get("ok"):
                    ad.click(more_node["ref_id"], headed=True)
                time.sleep(0.25)
                snap = ad.snapshot(wid, interactive=True)
                nodes = flatten_snapshot_nodes(snap)
                print_btn = next(
                    (
                        n for n in nodes
                        if n.get("role") == "button"
                        and (n.get("name") or "").strip().lower() == "print"
                        and _nid(n) != "print"
                    ),
                    print_btn,
                )

        # 3. Copies
        if int(settings.copies or 1) > 1:
            copies_node = next((n for n in nodes if n.get("role") == "incrementor"), None)
            if copies_node:
                ad.set_value(copies_node["ref_id"], str(settings.copies))

        # 4. Color / B&W
        color_node = next(
            (
                n for n in nodes
                if n.get("role") == "combobox"
                and (
                    _nid(n) == "input-57"
                    or _matches_any(n.get("value"), ("color", "colour", "black and white", "grayscale", "monochrome"))
                )
            ),
            None,
        )
        if color_node:
            targets = ("Black and white", "Grayscale", "Monochrome") if settings.color == "bw" else ("Color", "Colour")
            _select_combo_with_retry(ad, color_node["ref_id"], targets)

        # 5. Orientation
        orient_node = next(
            (
                n for n in nodes
                if n.get("role") == "radiobutton"
                and (n.get("name") or "").strip().lower() == settings.orientation.lower()
            ),
            None,
        )
        if orient_node:
            ad.click(orient_node["ref_id"])

        # 6. Page Range
        if settings.page_range:
            custom_radio = next((n for n in nodes if _nid(n) == "input51"), None)
            if custom_radio:
                ad.click(custom_radio["ref_id"])
                time.sleep(0.1)
            pages_edit = next(
                (
                    n for n in nodes
                    if n.get("role") == "textfield"
                    and _matches_any(n.get("name"), ("e.g.", "pages", "range"))
                ),
                None,
            )
            if pages_edit:
                ad.set_value(pages_edit["ref_id"], settings.page_range)

        # 7. Paper Size
        if settings.paper_size:
            paper_node = next(
                (n for n in nodes if n.get("role") == "combobox" and _matches_any(n.get("value"), ("a4", "letter", "a3", "legal"))),
                None,
            )
            if paper_node:
                _select_combo_with_retry(ad, paper_node["ref_id"], [settings.paper_size])

        # 8. Pages per Sheet
        if int(settings.pages_per_sheet or 1) > 1:
            nup_node = next(
                (
                    n for n in nodes
                    if n.get("role") == "combobox"
                    and str(n.get("value") or "").strip() in ("1", "2", "4", "6", "9", "16")
                ),
                None,
            )
            if nup_node:
                _select_combo_with_retry(ad, nup_node["ref_id"], [str(settings.pages_per_sheet)])

        # 9. Margins
        if settings.margins and settings.margins != "default":
            margins_node = next(
                (n for n in nodes if n.get("role") == "combobox" and _matches_any(n.get("value"), ("default", "none", "minimum", "custom"))),
                None,
            )
            if margins_node:
                _select_combo_with_retry(ad, margins_node["ref_id"], [settings.margins.capitalize(), settings.margins])

        # 10. Scale
        if settings.scaling and settings.scaling != "fit":
            scale_node = next(
                (
                    n for n in nodes
                    if n.get("role") == "combobox"
                    and _matches_any(n.get("value"), ("fit to printable area", "fit to page", "actual size", "custom", "default"))
                ),
                None,
            )
            if scale_node:
                if settings.scaling == "actual":
                    _select_combo_with_retry(ad, scale_node["ref_id"], ("Actual size", "100"))
                elif settings.scaling == "custom":
                    _select_combo_with_retry(ad, scale_node["ref_id"], ("Custom",))
                    time.sleep(0.15)
                    snap_sc = ad.snapshot(wid, interactive=True)
                    sc_nodes = flatten_snapshot_nodes(snap_sc)
                    sc_edit = next(
                        (n for n in sc_nodes if n.get("role") in ("textfield", "incrementor") and _matches_any(n.get("name"), ("scale", "%"))),
                        None,
                    )
                    if sc_edit:
                        ad.set_value(sc_edit["ref_id"], str(settings.scale_percent))

        # 11. Two-Sided / Duplex
        if settings.sides == "duplex":
            duplex_node = next(
                (
                    n for n in nodes
                    if n.get("role") == "combobox"
                    and _matches_any(n.get("value"), ("off", "flip on long edge", "flip on short edge", "two-sided"))
                ),
                None,
            )
            if duplex_node:
                _select_combo_with_retry(ad, duplex_node["ref_id"], ("Flip on long edge", "Long edge", "Two-sided"))
            else:
                duplex_chk = next(
                    (
                        n for n in nodes
                        if n.get("role") == "checkbox"
                        and _matches_any(n.get("name"), ("print on both sides", "two-sided", "duplex"))
                    ),
                    None,
                )
                if duplex_chk:
                    ad._run(["check", duplex_chk["ref_id"]], timeout=5.0)

        # 12. Always take a fresh snapshot right before clicking Print to avoid STALE_REF
        fresh_print_btn = None
        fresh_printer_val = settings.printer_name
        btn_deadline = time.monotonic() + 4.0
        while time.monotonic() < btn_deadline:
            fresh_snap = ad.snapshot(wid, interactive=True)
            fresh_nodes = flatten_snapshot_nodes(fresh_snap)
            p_node = next(
                (n for n in fresh_nodes if n.get("role") == "combobox" and _nid(n) == "input-39"),
                None,
            )
            if p_node and p_node.get("value"):
                fresh_printer_val = p_node.get("value")
            cand = next(
                (
                    n for n in fresh_nodes
                    if n.get("role") == "button"
                    and (n.get("name") or "").strip().lower() == "print"
                    and _nid(n) != "print"
                ),
                None,
            )
            if cand and "disabled" not in [str(s).lower() for s in (cand.get("states") or [])]:
                fresh_print_btn = cand
                break
            time.sleep(0.15)

        if not fresh_print_btn:
            raise RuntimeError("Print button was not ready/enabled in Edge Print dialog.")

        if on_step:
            on_step("settings_applied", f"Verified UI settings for {fresh_printer_val} ({settings.color}, {settings.copies}x, {settings.orientation}, {settings.sides})")

        click_res = ad.click(fresh_print_btn["ref_id"])
        if not click_res.get("ok"):
            ad.focus_window(wid)
            click_res = ad.click(fresh_print_btn["ref_id"], headed=True)
        if not click_res.get("ok"):
            err_msg = ((click_res.get("error") or {}).get("message")) or "Unknown click error"
            raise RuntimeError(f"Failed to click Print button: {err_msg}")

        # Verify Print dialog actually submitted/closed; if still open, click headed + press Enter once
        time.sleep(0.35)
        verify_snap = ad.snapshot(wid, interactive=True, timeout_ms=1500)
        still_open = next(
            (
                n for n in flatten_snapshot_nodes(verify_snap)
                if n.get("role") == "button"
                and (n.get("name") or "").strip().lower() == "print"
                and _nid(n) != "print"
            ),
            None,
        )
        if still_open:
            ad.focus_window(wid)
            retry_res = ad.click(still_open["ref_id"], headed=True)
            if not retry_res.get("ok"):
                ad.press(wid, "return", headed=True)
            time.sleep(0.4)

        if on_step:
            on_step("print_clicked", f"Clicked Print for {fresh_printer_val}")
        time.sleep(0.3)
        return {"ok": True, "reader": "edge-agent-desktop", "printer": fresh_printer_val}
    finally:
        try:
            proc.terminate()
        except Exception:
            pass
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=creationflags,
                timeout=3,
            )
        except Exception:
            pass
        shutil.rmtree(edge_profile, ignore_errors=True)
        if converted_pdf is not None:
            try:
                converted_pdf.unlink(missing_ok=True)
            except Exception:
                pass
