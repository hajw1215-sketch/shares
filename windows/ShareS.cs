// Per-user interactive launcher. No service, elevated permissions or silent registration.
using System;
using System.IO;
using System.Windows.Forms;
using System.Diagnostics;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
[assembly: AssemblyVersion("1.1.0.0")]
[assembly: AssemblyProduct("ShareS")]
class ShareS {
    static string root = AppDomain.CurrentDomain.BaseDirectory;
    static string prefs = Path.Combine(Directory.GetParent(root.TrimEnd('\\')).FullName,"launch.txt");
    static string startup = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
    static string Link { get { return Path.Combine(startup,"ShareS.lnk"); } }

    static bool Owned(string file,string exe) {
        if (!File.Exists(file)) return false;
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic item = shell.CreateShortcut(file);
        string target = item.TargetPath;
        Marshal.FinalReleaseComObject(item);
        Marshal.FinalReleaseComObject(shell);
        return String.Equals(target,exe,StringComparison.OrdinalIgnoreCase);
    }
    static void CheckShortcut(string file,string exe) {
        if (File.Exists(file) && !Owned(file,exe)) throw new IOException("A shortcut for another application already exists at " + file);
    }
    internal static void Shortcut(string file,string exe,string args,string previous=null) {
        if (previous==null || !Owned(file,previous)) CheckShortcut(file,exe);
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic item = shell.CreateShortcut(file);
        item.TargetPath = exe;
        item.Arguments = args;
        item.WorkingDirectory = Path.GetDirectoryName(exe);
        item.Save();
        Marshal.FinalReleaseComObject(item);
        Marshal.FinalReleaseComObject(shell);
    }

#if SETUP
    static string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","1.1.0");
    static string menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
    static string icon { get { return Path.Combine(menu,"ShareS.lnk"); } }
    static string Previous { get { return Path.Combine(Directory.GetParent(folder).FullName,"1.0.0","ShareS.exe"); } }
    static void Install() {
        if (Directory.Exists(folder)) throw new IOException("Folder already exists. Remove this version first.");
        if (!Owned(icon,Previous)) CheckShortcut(icon,Path.Combine(folder,"ShareS.exe"));
        string temp = folder + "-" + Guid.NewGuid().ToString("N");
        Directory.CreateDirectory(temp);
        using (var zip = new System.IO.Compression.ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("app"))) {
            foreach (var entry in zip.Entries) {
                string dest = Path.GetFullPath(Path.Combine(temp,entry.FullName));
                if (!dest.StartsWith(temp+"\\",StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                Directory.CreateDirectory(Path.GetDirectoryName(dest));
                using (var src = entry.Open())
                using (var dst = new FileStream(dest,FileMode.CreateNew)) src.CopyTo(dst);
            }
        }
        Directory.Move(temp,folder);
        Shortcut(icon,Path.Combine(folder,"ShareS.exe"),"",Previous);
        if (Owned(Link,Previous)) Shortcut(Link,Path.Combine(folder,"ShareS.exe"),"--startup",Previous);
    }
    static void Remove() {
        string exe = Path.Combine(folder,"ShareS.exe");
        foreach (var file in new [] {icon,Link})
            if (Owned(file,exe)) File.Delete(file);
        var dirs = new System.Collections.Generic.HashSet<string>(StringComparer.OrdinalIgnoreCase) {folder};
        if (!Directory.Exists(folder)) return;
        if ((File.GetAttributes(folder) & FileAttributes.ReparsePoint)!=0) throw new IOException();
        using (var zip = new System.IO.Compression.ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("app"))) {
            foreach (var entry in zip.Entries) {
                string dest = Path.GetFullPath(Path.Combine(folder,entry.FullName));
                if (!dest.StartsWith(folder+"\\",StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
                for (var dir = Directory.GetParent(dest);!String.Equals(dir.FullName,folder,StringComparison.OrdinalIgnoreCase);dir=dir.Parent) {
                    dirs.Add(dir.FullName);
                    if (dir.Exists && (dir.Attributes & FileAttributes.ReparsePoint)!=0) throw new IOException();
                }
                for (int i=0;;i++) {
                    try { File.Delete(dest); break; }
                    catch (IOException) { if (i>=10) throw; System.Threading.Thread.Sleep(150); }
                    catch (UnauthorizedAccessException) { if (i>=10) throw; System.Threading.Thread.Sleep(150); }
                }
            }
        }
        var paths = new System.Collections.Generic.List<string>(dirs);
        paths.Sort((a,b)=>b.Length.CompareTo(a.Length));
        foreach (var dir in paths)
            if (Directory.Exists(dir) && Directory.GetFileSystemEntries(dir).Length==0) Directory.Delete(dir);
    }
    static int Verify() {
        // Redirect all destinations, including shortcuts, into a fresh isolated test area.
        string temp = Path.Combine(Path.GetTempPath(),"ShareS-test-"+Guid.NewGuid().ToString("N"));
        folder = Path.Combine(temp,"app");
        menu = Path.Combine(temp,"menu");
        startup = Path.Combine(temp,"startup");
        Directory.CreateDirectory(menu);
        Directory.CreateDirectory(startup);
        Install();
        Shortcut(Link,Path.Combine(folder,"ShareS.exe"),"--startup");
        if (!Owned(icon,Path.Combine(folder,"ShareS.exe")) || !Owned(Link,Path.Combine(folder,"ShareS.exe"))) return 2;
        var run = Process.Start(new ProcessStartInfo(Path.Combine(folder,"node.exe"),"windows/smoke.mjs") {
            WorkingDirectory=folder, UseShellExecute=false, CreateNoWindow=true
        });
        if (!run.WaitForExit(30000) || run.ExitCode!=0) return 3;
        run.Dispose();
        Remove();
        if (Directory.Exists(folder) || File.Exists(icon) || File.Exists(Link)) return 4;
        // Test the old-version shortcut migration without touching a real profile.
        Shortcut(icon,Previous,"");
        Shortcut(Link,Previous,"--startup");
        Install();
        if (!Owned(icon,Path.Combine(folder,"ShareS.exe")) || !Owned(Link,Path.Combine(folder,"ShareS.exe"))) return 5;
        Remove();
        Directory.Delete(menu); Directory.Delete(startup); Directory.Delete(temp);
        return 0;
    }
    static int Execute(string[] args) {
        if (args.Length==1 && args[0]=="--self-test") return Verify();
        if (!Environment.Is64BitOperatingSystem) throw new Exception("Windows x64 is required.");
        bool remove = File.Exists(Path.Combine(folder,"ShareS.exe"));
        if (remove) {
            if (MessageBox.Show("Remove ShareS 1.1.0 and its shortcuts?\nClose ShareS and its consoles first. Accounts, preferences, pairs and history are retained.\n\n"+folder,
                "ShareS Setup",MessageBoxButtons.OKCancel,MessageBoxIcon.Information)!=DialogResult.OK) return 0;
            Remove();
            MessageBox.Show("ShareS removed.","ShareS Setup");
            return 0;
        }
        using (var form=new Form {Text="ShareS Setup",ClientSize=new Size(510,315),StartPosition=FormStartPosition.CenterScreen,
               FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, Font=new Font("Segoe UI",10),BackColor=Color.White}) {
            form.Controls.Add(new Label {Text="ShareS   /   1.1.0",Font=new Font("Segoe UI",18,FontStyle.Bold),
                ForeColor=Color.FromArgb(0,116,104),Left=24,Top=18,Width=460,Height=45});
            form.Controls.Add(new Label {Text="Install for this account and open the local dashboard.\nIncludes Node.js and a Start menu shortcut. Keep the console open for the first administrator setup code.\n\n"+
                (Owned(Link,Previous) ? "Existing ShareS sign-in launch will move to 1.1.0." : "Setup will not enable launch at sign-in.")+
                "\nClose previous ShareS consoles first.\n\n"+folder,Left=26,Top=72,Width=460,Height=176});
            var cancel=new Button {Text="Cancel",Left=168,Top=255,Width=100,Height=40,DialogResult=DialogResult.Cancel};
            var install=new Button {Text="Install and open",Left=280,Top=255,Width=200,Height=40,DialogResult=DialogResult.OK,
                BackColor=Color.FromArgb(0,116,104),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
            form.Controls.Add(cancel);
            form.Controls.Add(install);
            form.CancelButton=cancel;
            form.AcceptButton=install;
            if (form.ShowDialog()!=DialogResult.OK) return 0;
        }
        Install();
        Process.Start(Path.Combine(folder,"ShareS.exe"),"--center");
        return 0;
    }
#else
    static void Invite() {
        using (var file = new OpenFileDialog {Filter="Developer identity|developer.env"}) {
            if (file.ShowDialog()!=DialogResult.OK) return;
            var parent = Directory.GetParent(Path.GetDirectoryName(file.FileName));
            if (parent==null || !String.Equals(file.FileName,Path.Combine(parent.FullName,"developer","developer.env"),StringComparison.OrdinalIgnoreCase))
                throw new Exception("Choose developer.env in the private developer folder.");
            var permission = MessageBox.Show("Allow administrators to deploy signed kiosk modules to this device?\n\nYes: enable updates\nNo: monitoring only\nCancel: do not issue a code",
                "ShareS enrollment",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
            if (permission==DialogResult.Cancel) return;
            var args = "developer/invite.mjs --window \""+parent.FullName+"\"" + (permission==DialogResult.Yes ? " --updates":"");
            using (var run = Process.Start(new ProcessStartInfo(Path.Combine(root,"node.exe"),args) {
                WorkingDirectory=root,UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true
            })) {
                string output = run.StandardOutput.ReadToEnd().Trim();
                run.WaitForExit();
                if (run.ExitCode!=0) throw new Exception("Could not issue a code. Check the pair folder.");
                string[] parts = output.Split('|');
                if (parts.Length!=3) throw new Exception("Invalid invitation.");
                using (var stream = new MemoryStream(Convert.FromBase64String(parts[2])))
                using (var image = Image.FromStream(stream))
                using (var dialog = new Form {Text="ShareS enrollment",ClientSize=new Size(380,380),
                    StartPosition=FormStartPosition.CenterScreen,BackColor=Color.White,MaximizeBox=false}) {
                    dialog.Controls.Add(new PictureBox {Image=image,Left=0,Top=8,Width=380,Height=245,SizeMode=PictureBoxSizeMode.CenterImage});
                    dialog.Controls.Add(new Label {Left=12,Top=260,Width=356,Height=95,TextAlign=ContentAlignment.MiddleCenter,
                        Font=new Font("Segoe UI",10),Text="Device " + parts[0] + "   /   " + parts[1] +
                        "\n\nAdd device > Scan QR on your phone.\nPrivate, one use within 15 minutes."});
                    dialog.ShowDialog();
                }
            }
        }
    }
    static void Launch(string[] cfg) {
        if (cfg.Length!=3 || cfg[1].Contains("\"")) throw new InvalidDataException();
        bool field = cfg[0]=="2" || cfg[0]=="4";
        string args;
        if (field) {
            if (!File.Exists(cfg[1]) || !Path.GetFileName(cfg[1]).Equals("field.env",StringComparison.OrdinalIgnoreCase))
                throw new Exception("Select the field.env file from a trusted pair.");
            args = "--env-file=field.env \""+Path.Combine(root,"field","main.mjs")+"\"" + (cfg[0]=="4" ? " --external" : " --lan");
        } else {
            if (cfg[0]=="1" && !File.Exists(cfg[1])) throw new Exception("Select your private fleet.json.");
            args = cfg[0]=="3" ? "developer/center.mjs" : "developer/dashboard.mjs " + (cfg[0]=="1" ? "--fleet \""+cfg[1]+"\"" : "--sandbox-fleet");
            if (cfg[2]=="yes") args += " --alerts";
        }
        var start = new ProcessStartInfo(Path.Combine(root,"node.exe"),args) {
            WorkingDirectory=field ? Path.GetDirectoryName(cfg[1]) : root, UseShellExecute=false
        };
        if (!field) start.EnvironmentVariables["SHARES_OPEN_BROWSER"]="1";
        Process.Start(start);
    }
    static int Execute(string[] args) {
        if (args.Length==1 && args[0]=="--center") {
            Launch(new [] {"3","","no"});
            return 0;
        }
        var cfg = File.Exists(prefs) ? File.ReadAllLines(prefs) : new [] {"3","","no"};
        if (cfg.Length!=3) throw new InvalidDataException();
        if (args.Length==1 && args[0]=="--startup") {
            if (Owned(Link,Application.ExecutablePath)) Launch(cfg);
            return 0;
        }
        var form = new Form { Text="ShareS   /   1.1.0", ClientSize=new Size(500,356), StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, Font=new Font("Segoe UI",10),BackColor=Color.White };
        form.Controls.Add(new Label { Text="ShareS    /    Launch settings", Font=new Font("Segoe UI",16,FontStyle.Bold),
            ForeColor=Color.FromArgb(0,116,104),Left=22,Top=16,Width=456,Height=42 });
        var mode = new ComboBox { Left=24,Top=68,Width=450,DropDownStyle=ComboBoxStyle.DropDownList };
        mode.Items.AddRange(new [] {"Practice dashboard  •  Three signed workers","Fleet dashboard  •  Private fleet.json","Field agent  •  Private field.env (LAN)","Management server  •  Local console","Field agent  •  Private field.env (VPN)"});
        Func<bool> fieldMode = () => mode.SelectedIndex==2 || mode.SelectedIndex==4;
        mode.SelectedIndex=Int32.Parse(cfg[0]);
        var path = new TextBox {Left=24,Top=112,Width=350,Text=cfg[1],ReadOnly=true};
        var browse = new Button {Left=385,Top=110,Width=90,Height=32,Text="Browse…"};
        var autorun = new CheckBox {Left=24,Top=155,Width=445,Text="Launch this mode when I sign in to Windows",Checked=Owned(Link,Application.ExecutablePath)};
        var alerts = new CheckBox {Left=24,Top=187,Width=450,Text="Send alerts to configured channels (environment)",Checked=cfg[2]=="yes"};
        var info = new Label {Left=24,Top=225,Width=450,Height=55};
        Action update = delegate {
            browse.Enabled=mode.SelectedIndex!=0;
            browse.Text=mode.SelectedIndex==3 ? "Invite…" : "Browse…";
            path.Text=mode.SelectedIndex==3 ? "Use Invite for an existing private pair" : path.Text;
            alerts.Enabled=!fieldMode();
            info.Text=fieldMode() ? "Select a trusted field.env. Saved builds are verified at startup. Connect your private VPN before starting in VPN mode."
                : "Keep the console open. On first launch, use the setup code shown there. Press Ctrl+C in that console to stop.";
        };
        mode.SelectedIndexChanged += delegate {path.Clear();alerts.Checked=false;autorun.Checked=false;update();};
        browse.Click += delegate {
            if (mode.SelectedIndex==3) {
                try { Invite(); } catch (Exception err) { MessageBox.Show(err.Message,"ShareS"); }
                return;
            }
            using (var file = new OpenFileDialog {Filter=fieldMode() ? "Field identity|field.env":"Fleet configuration|*.json"})
                if (file.ShowDialog()==DialogResult.OK) path.Text=file.FileName;
        };
        var save = new Button {Left=24,Top=294,Width=166,Height=38,Text="Save settings"};
        var run = new Button {Left=230,Top=294,Width=244,Height=38,Text="Save and launch",BackColor=Color.FromArgb(0,116,104),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
        EventHandler apply = delegate(object sender,EventArgs e) {
            try {
                if ((mode.SelectedIndex==1 || fieldMode()) && !File.Exists(path.Text)) throw new Exception("Choose a configuration file first.");
                string[] next = {mode.SelectedIndex.ToString(),mode.SelectedIndex==3 ? "" : path.Text,alerts.Checked ? "yes":"no"};
                if (autorun.Checked) Shortcut(Link,Application.ExecutablePath,"--startup");
                else if (Owned(Link,Application.ExecutablePath)) File.Delete(Link);
                File.WriteAllLines(prefs,next);
                if (sender==run) Launch(next);
                form.Close();
            } catch (Exception err) {MessageBox.Show(err.Message,"ShareS");}
        };
        save.Click += apply; run.Click += apply;
        form.Controls.AddRange(new Control[]{mode,path,browse,autorun,alerts,info,save,run});
        update(); Application.Run(form); return 0;
    }
#endif
    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        try { return Execute(args); }
        catch (Exception err) { if (args.Length==0 || args[0]!="--self-test") MessageBox.Show(err.Message,"ShareS"); else Console.Error.WriteLine(err.ToString()); return 1; }
    }
}
