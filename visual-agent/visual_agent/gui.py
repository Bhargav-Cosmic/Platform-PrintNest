"""Simple Windows GUI launcher for PrintNest Method B (Automated Desktop UI Agent)."""

import threading
import tkinter as tk
from tkinter import messagebox

from .client import VisualAgentRunner, load_saved_state, pair_visual_agent


def run_gui():
    root = tk.Tk()
    root.title("PrintNest Method B · Automated Desktop UI Agent")
    root.geometry("460x340")
    root.resizable(False, False)
    root.configure(bg="#f8fafc")

    state = load_saved_state()
    runner_ref = {"runner": None}

    header = tk.Label(
        root,
        text="PrintNest Method B · Automated UI Agent",
        font=("Segoe UI", 13, "bold"),
        bg="#f8fafc",
        fg="#0f172a",
    )
    header.pack(pady=(16, 4))

    sub = tk.Label(
        root,
        text="Opens file reader, presses Ctrl+P, applies settings & clicks Print",
        font=("Segoe UI", 9),
        bg="#f8fafc",
        fg="#475569",
    )
    sub.pack(pady=(0, 12))

    frame = tk.Frame(root, bg="#ffffff", highlightbackground="#cbd5e1", highlightthickness=1, padx=16, pady=14)
    frame.pack(fill="both", expand=True, padx=18, pady=(0, 16))

    tk.Label(frame, text="Server URL", font=("Segoe UI", 9, "bold"), bg="#ffffff", fg="#334155").pack(anchor="w")
    server_var = tk.StringVar(value=state.get("server_url") or "https://printnest-a56o.onrender.com")
    server_entry = tk.Entry(frame, textvariable=server_var, font=("Segoe UI", 10), width=46)
    server_entry.pack(fill="x", pady=(2, 10))

    tk.Label(frame, text="6-Digit Method B Pairing Code", font=("Segoe UI", 9, "bold"), bg="#ffffff", fg="#334155").pack(anchor="w")
    code_var = tk.StringVar()
    code_entry = tk.Entry(frame, textvariable=code_var, font=("Segoe UI", 11, "bold"), width=20)
    code_entry.pack(fill="x", pady=(2, 10))

    status_var = tk.StringVar(
        value=f"Paired to {state.get('shop_name') or state.get('shop_id')} — Connecting..."
        if state.get("visual_agent_token")
        else "Not paired yet. Generate a Method B code in your Shop Dashboard."
    )
    status_lbl = tk.Label(frame, textvariable=status_var, font=("Segoe UI", 9), bg="#ffffff", fg="#4f46e5", wraplength=390, justify="left")
    status_lbl.pack(anchor="w", pady=(2, 10))

    def start_runner(server_url, token, shop_id):
        if runner_ref["runner"] is not None:
            try:
                runner_ref["runner"]._stop.set()
                if runner_ref["runner"].sio.connected:
                    runner_ref["runner"].sio.disconnect()
            except Exception:
                pass
            runner_ref["runner"] = None
        runner = VisualAgentRunner(
            server_url,
            token,
            shop_id=shop_id,
            on_status_change=lambda msg: root.after(0, lambda m=msg: status_var.set(m)),
        )
        runner_ref["runner"] = runner

        def _bg():
            try:
                root.after(0, lambda: status_var.set(f"Connecting to {server_url}..."))
                runner.run_forever()
            except Exception as exc:
                root.after(0, lambda e=exc: status_var.set(f"Connection error: {e}"))
                runner_ref["runner"] = None

        threading.Thread(target=_bg, daemon=True).start()

    def on_pair_and_start():
        url = server_var.get().strip()
        code = code_var.get().strip()
        if not url:
            messagebox.showerror("Missing URL", "Enter the PrintNest Server URL.")
            return
        if not code.isdigit() or len(code) != 6:
            messagebox.showerror("Invalid Code", "Enter the 6-digit Method B pairing code.")
            return
        btn.config(state="disabled", text="Pairing & Connecting...")
        status_var.set("Pairing with server (please wait)...")

        def _pair_bg():
            try:
                new_state = pair_visual_agent(url, code)
                def _ok():
                    btn.config(state="normal", text="Pair & Start Method B Agent")
                    status_var.set(f"Paired to {new_state.get('shop_name') or new_state['shop_id']}! Connecting...")
                    start_runner(new_state["server_url"], new_state["visual_agent_token"], new_state.get("shop_id", ""))
                root.after(0, _ok)
            except Exception as exc:
                def _fail(err=exc):
                    btn.config(state="normal", text="Pair & Start Method B Agent")
                    status_var.set(f"Pairing failed: {err}")
                    messagebox.showerror("Pairing Failed", str(err))
                root.after(0, _fail)

        threading.Thread(target=_pair_bg, daemon=True).start()

    btn = tk.Button(
        frame,
        text="Pair & Start Method B Agent",
        command=on_pair_and_start,
        font=("Segoe UI", 10, "bold"),
        bg="#4f46e5",
        fg="#ffffff",
        activebackground="#4338ca",
        activeforeground="#ffffff",
        relief="flat",
        padx=12,
        pady=6,
        cursor="hand2",
    )
    btn.pack(fill="x", pady=(4, 0))

    if state.get("server_url") and state.get("visual_agent_token"):
        start_runner(state["server_url"], state["visual_agent_token"], state.get("shop_id", ""))

    def on_close():
        runner = runner_ref.get("runner")
        if runner is not None:
            runner._stop.set()
            try:
                if runner.sio.connected:
                    runner.sio.disconnect()
            except Exception:
                pass
        root.destroy()

    root.protocol("WM_DELETE_WINDOW", on_close)
    root.mainloop()
