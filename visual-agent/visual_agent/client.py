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

AGENT_VERSION = "1.0.0"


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


def pair_visual_agent(server_url, pairing_code, state_path=None):
    import requests

    base = server_url.rstrip("/")
    resp = requests.post(
        f"{base}/api/agent/visual/pair",
        json={"code": str(pairing_code).strip()},
        timeout=15,
    )
    payload = resp.json()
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
    def __init__(self, server_url, token, shop_id="", state_path=None):
        import socketio

        self.server_url = server_url.rstrip("/")
        self.token = token
        self.shop_id = shop_id
        self.state_path = state_path
        self.default_printer = ""
        self.selected_printers = []
        self.device_configs = {}
        self.reader_preference = "auto"
        self.active = False
        self._stop = threading.Event()
        self._job_lock = threading.Lock()
        self._handled_jobs = set()
        self.sio = socketio.Client(reconnection=True, reconnection_delay=3, reconnection_delay_max=30)
        self._register_handlers()

    def _register_handlers(self):
        @self.sio.on("connect")
        def on_connect():
            self.sio.emit("visual_agent:register", self._build_status_payload())

        @self.sio.on("visual_agent:authenticated")
        def on_auth(data):
            self.active = bool(data.get("active"))
            self.default_printer = data.get("default_printer") or self.default_printer
            self.selected_printers = list(data.get("selected_printers") or self.selected_printers)
            self.device_configs = dict(data.get("device_configs") or self.device_configs)
            self.reader_preference = data.get("reader_preference") or self.reader_preference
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
            print(f"[Method B] Server error: {data.get('message')}")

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

    def resolve_printer_for_file(self, job, file_info=None):
        if job.get("target_printer"):
            return job["target_printer"]
        raw = (file_info or {}).get("settings") or {}
        wants_xerox = any(
            str(v).lower() == "xerox"
            for v in (raw.get("print_type"), raw.get("service_type"), raw.get("device_type"), job.get("print_type"))
        )
        pool = list(self.selected_printers) if self.selected_printers else ([self.default_printer] if self.default_printer else [])
        if pool:
            if wants_xerox:
                xerox_match = next(
                    (p for p in pool if (self.device_configs.get(p) or {}).get("device_type") == "xerox"),
                    None,
                )
                if xerox_match:
                    return xerox_match
            else:
                if self.default_printer in pool and (self.device_configs.get(self.default_printer) or {}).get("device_type") != "xerox":
                    return self.default_printer
                printer_match = next(
                    (p for p in pool if (self.device_configs.get(p) or {}).get("device_type") != "xerox"),
                    None,
                )
                if printer_match:
                    return printer_match
            return self.default_printer or pool[0]
        printers = list_windows_printers()
        return printers[0]["name"] if printers else ""

    def _handle_job(self, job):
        job_id = job.get("job_id") or job.get("order_id") or ""
        is_test = bool(job.get("is_test_print"))
        if not job_id:
            return
        if not is_test and not job.get("retry_authorized"):
            if job_id in self._handled_jobs:
                return
            self._handled_jobs.add(job_id)
        with self._job_lock:
            initial_printer = self.resolve_printer_for_file(job, (job.get("files") or [{}])[0])
            if not initial_printer:
                self._emit_status(job_id, "failed", error_message="No Windows printer available.", is_test=is_test)
                return

            self._emit_status(job_id, "downloading", printer_name=initial_printer, is_test=is_test)
            try:
                with tempfile.TemporaryDirectory(prefix="printnest_vagent_") as tmpdir:
                    files = job.get("files") or []
                    if not files:
                        raise ValueError("No files in print job payload.")
                    last_printer = initial_printer
                    for file_info in files:
                        printer_name = self.resolve_printer_for_file(job, file_info) or initial_printer
                        last_printer = printer_name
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
                        raw_settings = file_info.get("settings") or {}
                        job_settings = PrintJobSettings(
                            printer_name=printer_name,
                            copies=max(1, int(raw_settings.get("copies") or 1)),
                            color="color" if str(raw_settings.get("color", "bw")).lower() == "color" else "bw",
                            sides="duplex" if "duplex" in str(raw_settings.get("sides", "")).lower() or "double" in str(raw_settings.get("sides", "")).lower() else "single",
                            orientation="landscape" if str(raw_settings.get("orientation", "")).lower() == "landscape" else "portrait",
                            paper_size=str(raw_settings.get("paperSize") or raw_settings.get("paper_size") or "A4"),
                            page_range=str(raw_settings.get("pageRange") or raw_settings.get("page_range") or ""),
                            pages_per_sheet=int(raw_settings.get("pagesPerSheet") or raw_settings.get("pages_per_sheet") or 1),
                        )
                        self._emit_status(job_id, "printing", printer_name=printer_name, is_test=is_test)
                        print_file_via_ui(
                            local_path,
                            job_settings,
                            reader_preference=job.get("reader_preference") or self.reader_preference,
                        )
                final_status = "ready"
                self._emit_status(job_id, final_status, printer_name=last_printer, is_test=is_test)
                print(f"[Method B] Job {job_id} printed via UI automation on {last_printer}")
            except Exception as exc:
                print(f"[Method B] Job {job_id} failed: {exc}")
                self._emit_status(job_id, "failed", printer_name=initial_printer, error_message=str(exc), is_test=is_test)

    def run_forever(self):
        self.sio.connect(self.server_url, transports=["websocket", "polling"])
        try:
            while not self._stop.is_set():
                time.sleep(15)
                if self.sio.connected:
                    self.sio.emit("visual_agent:heartbeat", self._build_status_payload())
        except KeyboardInterrupt:
            pass
        finally:
            self._stop.set()
            if self.sio.connected:
                self.sio.disconnect()
