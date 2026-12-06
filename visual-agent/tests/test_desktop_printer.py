import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from visual_agent.agent_desktop_driver import find_agent_desktop_binary, flatten_snapshot_nodes
from visual_agent.client import VisualAgentRunner, _normalize_server_url, load_saved_state, pair_visual_agent, save_state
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

    def test_resolve_printer_routes_xerox_and_general_printer(self):
        runner = VisualAgentRunner("http://localhost:5000", "pn_vagent_test")
        runner.selected_printers = ["EPSON L3150 Series", "Xerox WorkCentre 5855"]
        runner.default_printer = "EPSON L3150 Series"
        runner.device_configs = {
            "EPSON L3150 Series": {"device_type": "printer"},
            "Xerox WorkCentre 5855": {"device_type": "xerox"},
        }
        self.assertEqual(
            runner.resolve_printer_for_file({}, {"settings": {"print_type": "xerox", "color": "bw"}}),
            "Xerox WorkCentre 5855",
        )
        self.assertEqual(
            runner.resolve_printer_for_file({}, {"settings": {"print_type": "printer", "color": "color"}}),
            "EPSON L3150 Series",
        )

    def test_simultaneous_round_robin_across_multiple_printers_and_xeroxes(self):
        runner = VisualAgentRunner("http://localhost:5000", "pn_vagent_test")
        runner.selected_printers = ["Printer-1", "Printer-2", "Xerox-1", "Xerox-2"]
        runner.default_printer = "Printer-1"
        runner.device_configs = {
            "Printer-1": {"device_type": "printer"},
            "Printer-2": {"device_type": "printer"},
            "Xerox-1": {"device_type": "xerox"},
            "Xerox-2": {"device_type": "xerox"},
        }
        x1 = runner.resolve_printer_for_file({"print_config": {"print_type": "xerox"}}, {}, mark_busy=True)
        x2 = runner.resolve_printer_for_file({"print_config": {"print_type": "xerox"}}, {}, mark_busy=True)
        self.assertEqual({x1, x2}, {"Xerox-1", "Xerox-2"})

        p1 = runner.resolve_printer_for_file({"print_config": {"print_type": "printer"}}, {}, mark_busy=True)
        p2 = runner.resolve_printer_for_file({"print_config": {"print_type": "printer"}}, {}, mark_busy=True)
        self.assertEqual({p1, p2}, {"Printer-1", "Printer-2"})

    def test_build_job_settings_handles_page_range_modes_and_print_config(self):
        s_all = VisualAgentRunner._build_job_settings(
            "Xerox-1",
            {"print_config": {"color_mode": "color", "sides": "double", "paper_size": "A3"}},
            {"settings": {"pageRange": "all", "copies": 2, "pagesPerSheet": 2}},
        )
        self.assertEqual(s_all.color, "color")
        self.assertEqual(s_all.sides, "duplex")
        self.assertEqual(s_all.paper_size, "A3")
        self.assertEqual(s_all.page_range, "")
        self.assertEqual(s_all.copies, 2)
        self.assertEqual(s_all.pages_per_sheet, 2)

        s_custom = VisualAgentRunner._build_job_settings(
            "Xerox-1",
            {},
            {"settings": {"pageRange": "custom", "page_range_input": "2-5", "scaling": "custom", "scalePercent": 85, "margins": "none"}},
        )
        self.assertEqual(s_custom.page_range, "2-5")
        self.assertEqual(s_custom.scaling, "custom")
        self.assertEqual(s_custom.scale_percent, 85)
        self.assertEqual(s_custom.margins, "none")

    def test_agent_desktop_binary_and_snapshot_flatten(self):
        binary = find_agent_desktop_binary()
        self.assertIsNotNone(binary)
        self.assertTrue(Path(binary).is_file())
        nodes = flatten_snapshot_nodes({
            "data": {
                "tree": {
                    "ref_id": "@s1:e1",
                    "role": "window",
                    "children": [{"ref_id": "@s1:e2", "role": "combobox", "value": "Microsoft Print to PDF"}],
                }
            }
        })
        self.assertEqual(len(nodes), 2)
        self.assertEqual(nodes[1]["value"], "Microsoft Print to PDF")

    def test_normalize_server_url_strips_dashboard_paths(self):
        self.assertEqual(_normalize_server_url("https://printnest-a56o.onrender.com/admin"), "https://printnest-a56o.onrender.com")
        self.assertEqual(_normalize_server_url("printnest-a56o.onrender.com/login/"), "https://printnest-a56o.onrender.com")
        self.assertEqual(_normalize_server_url("http://127.0.0.1:5000/admin"), "http://127.0.0.1:5000")


if __name__ == "__main__":
    unittest.main()
