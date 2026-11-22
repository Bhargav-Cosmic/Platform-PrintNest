using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Windows.Forms;
using System.Drawing;
using Microsoft.Win32;

namespace PrintNestAgentInstaller
{
    public class SetupForm : Form
    {
        private ProgressBar progressBar;
        private Label lblStatus;
        private CheckBox chkDesktopShortcut;
        private CheckBox chkAutostart;
        private CheckBox chkLaunchNow;
        private Button btnInstall;
        private string targetDir;

        public SetupForm()
        {
            targetDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PrintNestAgent");
            InitUI();
        }

        private void InitUI()
        {
            this.Text = "PrintNest Universal Windows Agent Setup";
            this.Size = new Size(520, 420);
            this.StartPosition = FormStartPosition.CenterScreen;
            this.FormBorderStyle = FormBorderStyle.FixedDialog;
            this.MaximizeBox = false;
            this.BackColor = Color.White;
            this.Font = new Font("Segoe UI", 9F, FontStyle.Regular);

            // Banner Header
            Panel banner = new Panel();
            banner.Dock = DockStyle.Top;
            banner.Height = 80;
            banner.BackColor = Color.FromArgb(37, 99, 235); // Primary Blue
            banner.Paint += (s, e) => {
                using (Font titleFont = new Font("Segoe UI", 14F, FontStyle.Bold))
                using (Font subFont = new Font("Segoe UI", 8.5F, FontStyle.Regular))
                using (Brush b = new SolidBrush(Color.White))
                {
                    e.Graphics.DrawString("🖨️  PrintNest Windows Print Agent", titleFont, b, new PointF(20, 16));
                    e.Graphics.DrawString("Connects your Xerox machines and printers to PrintNest Cloud", subFont, b, new PointF(22, 46));
                }
            };
            this.Controls.Add(banner);

            Panel content = new Panel();
            content.Dock = DockStyle.Fill;
            content.Padding = new Padding(25);
            this.Controls.Add(content);

            Label lblIntro = new Label();
            lblIntro.Text = "Welcome to the PrintNest Universal Agent Setup wizard. This application runs quietly in your Windows system tray, automatically receiving and printing customer orders on your selected printers.";
            lblIntro.Location = new Point(25, 95);
            lblIntro.Size = new Size(460, 45);
            lblIntro.ForeColor = Color.FromArgb(71, 85, 105);
            content.Controls.Add(lblIntro);

            Label lblPath = new Label();
            lblPath.Text = "Installation Folder: " + targetDir;
            lblPath.Location = new Point(25, 150);
            lblPath.Size = new Size(460, 20);
            lblPath.Font = new Font("Segoe UI", 8.5F, FontStyle.Bold);
            lblPath.ForeColor = Color.FromArgb(30, 41, 59);
            content.Controls.Add(lblPath);

            chkDesktopShortcut = new CheckBox();
            chkDesktopShortcut.Text = "Create Desktop Shortcut";
            chkDesktopShortcut.Checked = true;
            chkDesktopShortcut.Location = new Point(25, 185);
            chkDesktopShortcut.Size = new Size(300, 24);
            content.Controls.Add(chkDesktopShortcut);

            chkAutostart = new CheckBox();
            chkAutostart.Text = "Start automatically when Windows starts (Recommended)";
            chkAutostart.Checked = true;
            chkAutostart.Location = new Point(25, 215);
            chkAutostart.Size = new Size(400, 24);
            content.Controls.Add(chkAutostart);

            chkLaunchNow = new CheckBox();
            chkLaunchNow.Text = "Launch PrintNest Agent immediately after setup";
            chkLaunchNow.Checked = true;
            chkLaunchNow.Location = new Point(25, 245);
            chkLaunchNow.Size = new Size(350, 24);
            content.Controls.Add(chkLaunchNow);

            progressBar = new ProgressBar();
            progressBar.Location = new Point(25, 280);
            progressBar.Size = new Size(460, 16);
            progressBar.Visible = false;
            content.Controls.Add(progressBar);

            lblStatus = new Label();
            lblStatus.Location = new Point(25, 302);
            lblStatus.Size = new Size(460, 20);
            lblStatus.ForeColor = Color.FromArgb(37, 99, 235);
            lblStatus.Font = new Font("Segoe UI", 8.5F, FontStyle.Italic);
            lblStatus.Visible = false;
            content.Controls.Add(lblStatus);

            btnInstall = new Button();
            btnInstall.Text = "Install Agent";
            btnInstall.Size = new Size(130, 36);
            btnInstall.Location = new Point(355, 330);
            btnInstall.BackColor = Color.FromArgb(37, 99, 235);
            btnInstall.ForeColor = Color.White;
            btnInstall.FlatStyle = FlatStyle.Flat;
            btnInstall.FlatAppearance.BorderSize = 0;
            btnInstall.Font = new Font("Segoe UI", 9.5F, FontStyle.Bold);
            btnInstall.Cursor = Cursors.Hand;
            btnInstall.Click += BtnInstall_Click;
            content.Controls.Add(btnInstall);
        }

        private void BtnInstall_Click(object sender, EventArgs e)
        {
            btnInstall.Enabled = false;
            progressBar.Visible = true;
            lblStatus.Visible = true;
            progressBar.Value = 10;
            lblStatus.Text = "Preparing installation directory...";

            try
            {
                if (!Directory.Exists(targetDir))
                {
                    Directory.CreateDirectory(targetDir);
                }

                progressBar.Value = 30;
                lblStatus.Text = "Copying PrintNest Agent components...";

                // Copy files from current directory or payload
                string currentExeDir = AppDomain.CurrentDomain.BaseDirectory;
                string distZip = Path.Combine(currentExeDir, "agent-dist.zip");

                if (File.Exists(distZip))
                {
                    lblStatus.Text = "Extracting components...";
                    using (ZipArchive archive = ZipFile.OpenRead(distZip))
                    {
                        foreach (ZipArchiveEntry entry in archive.Entries)
                        {
                            string destPath = Path.Combine(targetDir, entry.FullName);
                            if (string.IsNullOrEmpty(entry.Name))
                            {
                                Directory.CreateDirectory(destPath);
                            }
                            else
                            {
                                Directory.CreateDirectory(Path.GetDirectoryName(destPath));
                                entry.ExtractToFile(destPath, true);
                            }
                        }
                    }
                }
                else
                {
                    // Copy existing agent folder contents if running from platform
                    string agentSource = Path.Combine(currentExeDir, "..");
                    if (File.Exists(Path.Combine(agentSource, "agent.js")))
                    {
                        CopyDirectory(agentSource, targetDir);
                    }
                }

                progressBar.Value = 60;
                lblStatus.Text = "Creating background runner script...";

                // Create hidden VBS launcher
                string vbsPath = Path.Combine(targetDir, "run-agent-hidden.vbs");
                File.WriteAllText(vbsPath, "Set WshShell = CreateObject(\"WScript.Shell\")\r\nWshShell.CurrentDirectory = \"" + targetDir.Replace("\\", "\\\\") + "\"\r\nWshShell.Run \"cmd.exe /c node agent.js\", 0, False\r\n");

                progressBar.Value = 75;
                lblStatus.Text = "Configuring Windows shortcuts...";

                // Desktop shortcut
                if (chkDesktopShortcut.Checked)
                {
                    string desktopPath = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                    CreateShortcut(Path.Combine(desktopPath, "PrintNest Agent.lnk"), "wscript.exe", "\"" + vbsPath + "\"", targetDir, "PrintNest Desktop Hardware Agent");
                }

                // Start Menu shortcut
                string startMenuPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "PrintNest");
                if (!Directory.Exists(startMenuPath)) Directory.CreateDirectory(startMenuPath);
                CreateShortcut(Path.Combine(startMenuPath, "PrintNest Agent.lnk"), "wscript.exe", "\"" + vbsPath + "\"", targetDir, "PrintNest Desktop Hardware Agent");

                // Windows Autostart Registry
                if (chkAutostart.Checked)
                {
                    progressBar.Value = 85;
                    lblStatus.Text = "Registering Windows autostart...";
                    using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                    {
                        if (key != null)
                        {
                            key.SetValue("PrintNestAgent", "\"wscript.exe\" \"" + vbsPath + "\"");
                        }
                    }
                }

                progressBar.Value = 100;
                lblStatus.Text = "Installation complete!";

                if (chkLaunchNow.Checked)
                {
                    // Start hidden background agent
                    ProcessStartInfo psi = new ProcessStartInfo("wscript.exe", "\"" + vbsPath + "\"");
                    psi.WorkingDirectory = targetDir;
                    Process.Start(psi);

                    // Open companion UI in default browser
                    try
                    {
                        Process.Start("http://127.0.0.1:4820");
                    }
                    catch { }
                }

                MessageBox.Show(
                    "PrintNest Agent has been installed successfully!\n\n" +
                    "The agent is now active in the background.\n" +
                    "Open your browser and enter the 6-digit pairing code from your PrintNest dashboard to complete setup.",
                    "Installation Complete",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Information
                );

                this.Close();
            }
            catch (Exception ex)
            {
                MessageBox.Show("Installation note: " + ex.Message + "\n\nAgent files were placed in: " + targetDir, "Setup Info", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                this.Close();
            }
        }

        private static void CreateShortcut(string shortcutPath, string targetPath, string arguments, string workingDirectory, string description)
        {
            try
            {
                Type shellType = Type.GetTypeFromProgID("WScript.Shell");
                dynamic shell = Activator.CreateInstance(shellType);
                dynamic shortcut = shell.CreateShortcut(shortcutPath);
                shortcut.TargetPath = targetPath;
                shortcut.Arguments = arguments;
                shortcut.WorkingDirectory = workingDirectory;
                shortcut.Description = description;
                shortcut.Save();
            }
            catch { }
        }

        private static void CopyDirectory(string sourceDir, string destinationDir)
        {
            Directory.CreateDirectory(destinationDir);
            foreach (string file in Directory.GetFiles(sourceDir))
            {
                string fname = Path.GetFileName(file);
                if (fname.EndsWith(".dpapi") || fname.EndsWith(".log")) continue;
                File.Copy(file, Path.Combine(destinationDir, fname), true);
            }
            foreach (string subDir in Directory.GetDirectories(sourceDir))
            {
                string dname = Path.GetFileName(subDir);
                if (dname == "cache" || dname == "fixtures" || dname == "test") continue;
                CopyDirectory(subDir, Path.Combine(destinationDir, dname));
            }
        }

        [STAThread]
        public static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm());
        }
    }
}
