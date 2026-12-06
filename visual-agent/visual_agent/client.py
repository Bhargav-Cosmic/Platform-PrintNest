"""Socket.IO + HTTPS client for the PrintNest Method B Automated Desktop UI Agent."""

import hashlib
import json
import os
from pathlib import Path
import platform
import tempfile
import threading
import time

from .automation import require_interactive_windows_desktop
from .desktop_printer import (
    PrintJobSettings,
    discover_readers,
    list_windows_printers,
    print_file_via_ui,
)

AGENT_VERSION = "1.1.0"


def default_state_path():
    base = os.environ.get("LOCALAPPDATA") or str(Path.home())
    return Path(base) / "PrintNestVisualAgent" / "config.json"


def load_saved_state(path=None):
    target = Path(path) if path else default_state_path()
    if not target.is_file():
        return {}
    try:
        return json.loads(target.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_state(data, path=None):
    target = Path(path) if path else default_state_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return target


def _normalize_server_url(server_url):
    from urllib.parse import urlparse

    base = str(server_url or "").strip().rstrip("/")
    if not base:
        return ""
    if "://" not in base:
        scheme = "http" if base.startswith(("localhost", "127.0.0.1")) else "https"
        base = f"{scheme}://{base}"
    parsed = urlparse(base)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return base.rstrip("/")


def pair_visual_agent(server_url, pairing_code, state_path=None):
    import requests

    base = _normalize_server_url(server_url)
    last_err = None
    resp = None
    for attempt in range(2):
        try:
            resp = requests.post(
                f"{base}/api/agent/visual/pair",
                json={"code": str(pairing_code).strip()},
                timeout=25,
            )
            if resp.status_code in (502, 503, 504) and attempt == 0:
                time.sleep(2)
                continue
            break
        except requests.RequestException as exc:
            last_err = exc
            if attempt == 0:
                time.sleep(1.5)
                continue
            raise RuntimeError(f"Could not reach server at {base}: {exc}") from exc

    if resp is None:
        raise RuntimeError(f"Could not reach server at {base}: {last_err}")
    try:
        payload = resp.json()
    except Exception as exc:
        raise RuntimeError(
            f"Server at {base} returned non-JSON response (HTTP {resp.status_code}). Check your Server URL."
        ) from exc
    if not resp.ok or not payload.get("success"):
        raise RuntimeError(payload.get("message") or f"Pairing failed ({resp.status_code})")

    data = payload["data"]
    state = {
        "server_url": base,
        "visual_agent_token": data["visual_agent_token"],
        "shop_id": data["shop_id"],
        "shop_name": data.get("shop_name", ""),
    }
    save_state(state, state_path)
    return state


def _is_desktop_unlocked():
    try:
        require_interactive_windows_desktop()
        return True
    except Exception:
        return False


def _download_job_file(url, dest_dir, filename, expected_sha256=None):
    import requests

    resp = requests.get(url, timeout=60, stream=True)
    resp.raise_for_status()
    safe_name = os.path.basename(filename or "document.pdf") or "document.pdf"
    dest = Path(dest_dir) / safe_name
    digest = hashlib.sha256()
    with open(dest, "wb") as fh:
        for chunk in resp.iter_content(chunk_size=65536):
            if chunk:
                fh.write(chunk)
                digest.update(chunk)
    if expected_sha256 and digest.hexdigest().lower() != expected_sha256.lower():
        raise ValueError("Downloaded file SHA-256 verification failed")
    return dest


class VisualAgentRunner:
    def __init__(self, server_url, token, shop_id="", state_path=None, on_status_change=None):
        import socketio

        self.server_url = _normalize_server_url(server_url)
        self.token = token
        self.shop_id = shop_id
        self.state_path = state_path
        self.on_status_change = on_status_change
        self.default_printer = ""
        self.selected_printers = []
        self.device_configs = {}
        self.reader_preference = "auto"
        self.active = False
        self._stop = threading.Event()
        self._ui_lock = threading.Lock()
        self._pool_lock = threading.Lock()
        self._pool_cond = threading.Condition(self._pool_lock)
        self._busy_printers = set()
        self._rr_index = {"xerox": 0, "printer": 0}
        self._handled_jobs = set()
        self.sio = socketio.Client(reconnection=True, reconnection_delay=3, reconnection_delay_max=30)
        self._register_handlers()

    def _notify_status(self, message):
        if callable(self.on_status_change):
            try:
                self.on_status_change(message)
            except Exception:
                pass

    def _register_handlers(self):
        @self.sio.on("connect")
        def on_connect():
            self._notify_status("Connected to server — authenticating Method B agent...")
            self.sio.emit("visual_agent:register", self._build_status_payload())

        @self.sio.on("connect_error")
        def on_connect_error(err):
            self._notify_status(f"Connection error: {err}")

        @self.sio.on("disconnect")
        def on_disconnect():
            if not self._stop.is_set():
                self._notify_status("Disconnected from server — reconnecting...")

        @self.sio.on("visual_agent:authenticated")
        def on_auth(data):
            self.active = bool(data.get("active"))
            self.default_printer = data.get("default_printer") or self.default_printer
            self.selected_printers = list(data.get("selected_printers") or self.selected_printers)
            self.device_configs = dict(data.get("device_configs") or self.device_configs)
            self.reader_preference = data.get("reader_preference") or self.reader_preference
            shop_label = data.get("shop_name") or self.shop_id or "Shop"
            self._notify_status(f"Online & Authenticated ({shop_label}) — listening for Method B jobs.")
            print(
                f"[Method B] Authenticated for shop {data.get('shop_name')} "
                f"(active={self.active}, selected={self.selected_printers}, default={self.default_printer or 'auto'})"
            )

        @self.sio.on("visual_agent:config_updated")
        def on_config(data):
            if data.get("default_printer"):
                self.default_printer = data["default_printer"]
            if "selected_printers" in data and isinstance(data["selected_printers"], list):
                self.selected_printers = list(data["selected_printers"])
            if "device_configs" in data and isinstance(data["device_configs"], dict):
                self.device_configs = dict(data["device_configs"])
            if data.get("reader_preference"):
                self.reader_preference = data["reader_preference"]

        @self.sio.on("visual_agent:active_method_changed")
        def on_method_changed(data):
            self.active = bool(data.get("active"))
            print(f"[Method B] Active print mode changed: active={self.active}")

        @self.sio.on("visual_agent:error")
        def on_error(data):
            msg = data.get("message") or "Unknown server error"
            self._notify_status(f"Server error: {msg}")
            print(f"[Method B] Server error: {msg}")

        @self.sio.on("NEW_PRINT_JOB")
        def on_job(job):
            threading.Thread(target=self._handle_job, args=(job,), daemon=True).start()

    def _build_status_payload(self):
        printers = list_windows_printers()
        if not self.default_printer and printers:
            default_item = next((p for p in printers if p.get("is_default")), printers[0])
            self.default_printer = default_item["name"]
        readers = discover_readers()
        return {
            "visual_agent_token": self.token,
            "device_name": platform.node() or "Windows Desktop",
            "version": AGENT_VERSION,
            "desktop_unlocked": _is_desktop_unlocked(),
            "available_readers": list(readers.keys()),
            "reader_preference": self.reader_preference,
            "printers": printers,
            "capabilities": {
                "interactive_windows_desktop": True,
                "uia_automation": True,
                "readers": list(readers.keys()),
            },
        }

    def _emit_status(self, job_id, status, printer_name=None, error_message=None, is_test=False):
        self.sio.emit("JOB_STATUS_UPDATE", {
            "job_id": job_id,
            "status": status,
            "printer_name": printer_name,
            "error_message": error_message,
            "is_test": is_test,
        })

    def _is_xerox_request(self, job, file_info=None):
        raw = (file_info or {}).get("settings") or {}
        job_cfg = job.get("print_config") or {}
        return any(
            str(v).lower() == "xerox"
            for v in (
                raw.get("print_type"),
                raw.get("service_type"),
                raw.get("device_type"),
                job_cfg.get("print_type"),
                job_cfg.get("service_type"),
                job.get("print_type"),
                job.get("service_type"),
            )
        )

    def _device_role(self, printer_name):
        cfg = self.device_configs.get(printer_name) or {}
        if cfg.get("device_type") in ("xerox", "printer"):
            return cfg["device_type"]
        return "xerox" if "xerox" in (printer_name or "").lower() else "printer"

    def _matching_printers_for_role(self, wants_xerox):
        pool = list(self.selected_printers) if self.selected_printers else ([self.default_printer] if self.default_printer else [])
        if not pool:
            printers = list_windows_printers()
            pool = [p["name"] for p in printers]
        if not pool:
            return []
        role = "xerox" if wants_xerox else "printer"
        matches = [p for p in pool if self._device_role(p) == role]
        return matches

    def resolve_printer_for_file(self, job, file_info=None, mark_busy=False):
        if job.get("target_printer"):
            return job["target_printer"]
        wants_xerox = self._is_xerox_request(job, file_info)
        role = "xerox" if wants_xerox else "printer"
        with self._pool_lock:
            candidates = self._matching_printers_for_role(wants_xerox)
            if not candidates:
                # Strict role fallback only when no device of requested role is configured
                pool = list(self.selected_printers) if self.selected_printers else ([self.default_printer] if self.default_printer else [])
                candidates = pool or [p["name"] for p in list_windows_printers()]
            if not candidates:
                return ""
            start = self._rr_index.get(role, 0) % len(candidates)
            ordered = candidates[start:] + candidates[:start]
            chosen = next((p for p in ordered if p not in self._busy_printers), None)
            if chosen is None:
                chosen = ordered[0]
            chosen_idx = candidates.index(chosen)
            self._rr_index[role] = (chosen_idx + 1) % len(candidates)
            if mark_busy:
                self._busy_printers.add(chosen)
            return chosen

    def _acquire_printer_for_file(self, job, file_info=None, wait_timeout=120.0):
        if job.get("target_printer"):
            target = job["target_printer"]
            with self._pool_lock:
                self._busy_printers.add(target)
            return target
        wants_xerox = self._is_xerox_request(job, file_info)
        role = "xerox" if wants_xerox else "printer"
        deadline = time.monotonic() + wait_timeout
        with self._pool_cond:
            while True:
                candidates = self._matching_printers_for_role(wants_xerox)
                if not candidates:
                    pool = list(self.selected_printers) if self.selected_printers else ([self.default_printer] if self.default_printer else [])
                    candidates = pool or [p["name"] for p in list_windows_printers()]
                if not candidates:
                    return ""
                start = self._rr_index.get(role, 0) % len(candidates)
                ordered = candidates[start:] + candidates[:start]
                free = next((p for p in ordered if p not in self._busy_printers), None)
                if free is not None:
                    self._rr_index[role] = (candidates.index(free) + 1) % len(candidates)
                    self._busy_printers.add(free)
                    return free
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    chosen = ordered[0]
                    self._rr_index[role] = (candidates.index(chosen) + 1) % len(candidates)
                    self._busy_printers.add(chosen)
                    return chosen
                self._pool_cond.wait(timeout=min(remaining, 1.0))

    def _release_printer(self, printer_name):
        if not printer_name:
            return
        with self._pool_cond:
            self._busy_printers.discard(printer_name)
            self._pool_cond.notify_all()

    @staticmethod
    def _build_job_settings(printer_name, job, file_info=None):
        job_cfg = job.get("print_config") or {}
        raw = (file_info or {}).get("settings") or {}
        color_raw = str(raw.get("color") or raw.get("color_mode") or job_cfg.get("color_mode") or "bw").lower()
        sides_raw = str(raw.get("sides") or job_cfg.get("sides") or "single").lower()
        orient_raw = str(raw.get("orientation") or job_cfg.get("orientation") or "portrait").lower()
        paper_size = str(raw.get("paperSize") or raw.get("paper_size") or job_cfg.get("paper_size") or "A4")
        pages_per_sheet = int(raw.get("pagesPerSheet") or raw.get("pages_per_sheet") or job_cfg.get("pages_per_sheet") or 1)
        copies = max(1, int(raw.get("copies") or job_cfg.get("copies") or 1))

        page_mode = str(raw.get("pageRange") or raw.get("page_selection") or "").lower()
        if page_mode == "all":
            page_range = ""
        elif page_mode == "current":
            page_range = "1"
        else:
            page_range = str(
                raw.get("page_range_input")
                or raw.get("pageRangeInput")
                or raw.get("page_range")
                or job_cfg.get("page_range")
                or ""
            ).strip()
            if not page_range and isinstance(raw.get("selected_pages") or raw.get("selectedPages"), list):
                sel = sorted({int(p) for p in (raw.get("selected_pages") or raw.get("selectedPages")) if int(p) > 0})
                page_range = ",".join(str(p) for p in sel)

        scaling_raw = str(raw.get("scaling") or job_cfg.get("scaling") or "fit").lower()
        scale_pct = int(raw.get("scalePercent") or raw.get("scale_percent") or job_cfg.get("scale_percent") or 100)
        margins_raw = str(raw.get("margins") or job_cfg.get("margins") or "default").lower()

        return PrintJobSettings(
            printer_name=printer_name,
            copies=copies,
            color="color" if color_raw in ("color", "colour") else "bw",
            sides="duplex" if ("duplex" in sides_raw or "double" in sides_raw) else "single",
            orientation="landscape" if orient_raw == "landscape" else "portrait",
            paper_size=paper_size,
            page_range=page_range,
            pages_per_sheet=pages_per_sheet,
            scaling="actual" if scaling_raw in ("actual", "actual_size", "none") else ("custom" if scaling_raw == "custom" else "fit"),
            scale_percent=max(10, min(400, scale_pct)),
            margins=margins_raw if margins_raw in ("default", "none", "minimum") else "default",
        )

    def _handle_job(self, job):
        job_id = job.get("job_id") or job.get("order_id") or ""
        is_test = bool(job.get("is_test_print"))
        if not job_id:
            return
        if not is_test and not job.get("retry_authorized"):
            if job_id in self._handled_jobs:
                return
            self._handled_jobs.add(job_id)

        files = job.get("files") or []
        if not files:
            self._emit_status(job_id, "failed", error_message="No files in print job payload.", is_test=is_test)
            return

        acquired_printer = self._acquire_printer_for_file(job, files[0])
        if not acquired_printer:
            self._emit_status(job_id, "failed", error_message="No Windows printer available.", is_test=is_test)
            return

        self._emit_status(job_id, "downloading", printer_name=acquired_printer, is_test=is_test)
        try:
            with tempfile.TemporaryDirectory(prefix="printnest_vagent_") as tmpdir:
                prepared = []
                for idx, file_info in enumerate(files):
                    printer_name = acquired_printer if idx == 0 else (self._acquire_printer_for_file(job, file_info) or acquired_printer)
                    url = file_info.get("url") or file_info.get("download_url")
                    if not url:
                        raise ValueError("Missing file download URL.")
                    if url.startswith("/"):
                        url = f"{self.server_url}{url}"
                    local_path = _download_job_file(
                        url,
                        tmpdir,
                        file_info.get("filename") or file_info.get("original_name") or "document.pdf",
                        expected_sha256=file_info.get("sha256"),
                    )
                    job_settings = self._build_job_settings(printer_name, job, file_info)
                    prepared.append((local_path, job_settings, printer_name))

                last_printer = acquired_printer
                for local_path, job_settings, printer_name in prepared:
                    last_printer = printer_name
                    self._emit_status(job_id, "printing", printer_name=printer_name, is_test=is_test)
                    with self._ui_lock:
                        print_file_via_ui(
                            local_path,
                            job_settings,
                            reader_preference=job.get("reader_preference") or self.reader_preference,
                        )
                    if printer_name != acquired_printer:
                        self._release_printer(printer_name)

            final_status = "ready"
            self._emit_status(job_id, final_status, printer_name=last_printer, is_test=is_test)
            print(f"[Method B] Job {job_id} printed via UI automation on {last_printer}")
        except Exception as exc:
            print(f"[Method B] Job {job_id} failed: {exc}")
            self._emit_status(job_id, "failed", printer_name=acquired_printer, error_message=str(exc), is_test=is_test)
        finally:
            self._release_printer(acquired_printer)

    def run_forever(self):
        transport_modes = (["polling", "websocket"], ["polling"])
        attempt = 0
        try:
            while not self._stop.is_set():
                if not self.sio.connected:
                    transports = transport_modes[attempt % len(transport_modes)]
                    attempt += 1
                    try:
                        self._notify_status(f"Connecting to {self.server_url}...")
                        self.sio.connect(self.server_url, transports=transports, wait_timeout=20)
                    except Exception as exc:
                        self._notify_status(f"Connection failed ({exc}) — retrying in 3s...")
                        self._stop.wait(3)
                        continue
                self._stop.wait(15)
                if self.sio.connected:
                    try:
                        self.sio.emit("visual_agent:heartbeat", self._build_status_payload())
                    except Exception:
                        pass
        except KeyboardInterrupt:
            pass
        finally:
            self._stop.set()
            if self.sio.connected:
                self.sio.disconnect()
