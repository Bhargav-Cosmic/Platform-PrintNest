# PrintNest Agent Changelog

## 1.3.19

- Enforced strict B&W `/DeviceGray` conversion in `printPdfWithSettings`: tries Ghostscript first in its own `try/catch`, falls back to native `PrintNestPrinter.exe --pdf-to-gray`, logs converter status/errors, and throws `GRAYSCALE_FAILED` (`submitted: false`) on Windows colour-capable non-virtual printers rather than sending the original colour PDF.
- Added B&W native CIM/DEVMODE color switching (`MSFT_PrinterConfiguration`) so hardware color/monochrome settings switch accurately between Color and B&W jobs.

## 1.3.0

- Added mutually exclusive normal and interactive Sumatra UI Automation print modes to the paired Node.js agent.
- Added server-driven shop execution-mode selection and agent capability/status reporting.
- Hardened the interactive print flow with desktop, target process, printer, dialog, and Print-control verification.
- Added cross-process print execution exclusion and single-instance coordination.
- Improved job progress and Windows spooler status reporting.
