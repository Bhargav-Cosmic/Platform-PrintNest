import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from visual_agent.client import load_saved_state, pair_visual_agent, save_state
from visual_agent.desktop_printer import PrintJobSettings, choose_reader, prepare_printable_file


class DesktopPrinterTests(unittest.TestCase):
    def test_choose_reader_prefers_requested_or_falls_back(self):
        readers = {"edge": r"C:\Edge\msedge.exe", "sumatra": r"C:\Sumatra\SumatraPDF.exe"}
        self.assertEqual(choose_reader("sumatra", readers), ("sumatra", r"C:\Sumatra\SumatraPDF.exe"))
        self.assertEqual(choose_reader("auto", readers), ("edge", r"C:\Edge\msedge.exe"))
        self.assertEqual(choose_reader("missing", readers), ("edge", r"C:\Edge\msedge.exe"))
        with self.assertRaises(RuntimeError):
            choose_reader("auto", {})

    def test_pair_visual_agent_persists_token_separately(self):
        with tempfile.TemporaryDirectory() as tmp:
            state_file = Path(tmp) / "config.json"
            fake_resp = mock.Mock()
            fake_resp.ok = True
            fake_resp.status_code = 200
            fake_resp.json.return_value = {
                "success": True,
                "data": {
                    "visual_agent_token": "pn_vagent_abc123",
                    "shop_id": "shop_1",
                    "shop_name": "Demo Shop",
                },
            }
            with mock.patch("requests.post", return_value=fake_resp) as post_mock:
                state = pair_visual_agent("http://localhost:5000/", "123456", state_path=state_file)
            post_mock.assert_called_once()
            self.assertEqual(state["visual_agent_token"], "pn_vagent_abc123")
            loaded = load_saved_state(state_file)
            self.assertEqual(loaded["shop_id"], "shop_1")
            self.assertEqual(loaded["server_url"], "http://localhost:5000")

    def test_print_job_settings_defaults(self):
        s = PrintJobSettings(printer_name="Microsoft Print to PDF")
        self.assertEqual(s.copies, 1)
        self.assertEqual(s.color, "bw")
        self.assertEqual(s.sides, "single")

    def test_prepare_printable_file_handles_pdf_and_images(self):
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "doc.pdf"
            pdf.write_bytes(b"%PDF-1.4\n")
            png = Path(tmp) / "photo.png"
            png.write_bytes(b"\x89PNG\r\n\x1a\n")
            self.assertEqual(prepare_printable_file(pdf), (pdf, None))
            self.assertEqual(prepare_printable_file(png), (png, "edge"))


if __name__ == "__main__":
    unittest.main()
