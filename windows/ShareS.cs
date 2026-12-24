using System.Security.Cryptography;
using System.Text.RegularExpressions;
// Per-user interactive launcher. No service, elevated permissions or silent registration.
using System;
using System.IO;
using System.Windows.Forms;
using System.Diagnostics;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
[assembly: AssemblyVersion("2.1.0.0")]
[assembly: AssemblyProduct("ShareS")]
partial class ShareS {
    static string root = AppDomain.CurrentDomain.BaseDirectory;
    static string prefs = Path.Combine(Directory.GetParent(root.TrimEnd('\\')).FullName,"launch.txt");
    static string startup = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
    static string Link { get { return Path.Combine(startup,"ShareS.lnk"); } }

#if SETUP
    static string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","2.1.0");
    static string menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
    static string icon { get { return Path.Combine(menu,"ShareS.lnk"); } }
    static string InboxIcon { get { return Path.Combine(menu,"ShareS Inbox.lnk"); } }
    static string Previous { get { return Path.Combine(Directory.GetParent(folder).FullName,"2.0.0","ShareS.exe"); } }
    static string Prior(string file) {
        if (Shortcuts.Owned(file,Previous)) return Previous;
        string previous19=Path.Combine(Directory.GetParent(folder).FullName,"1.9.0","ShareS.exe");
        if (Shortcuts.Owned(file,previous19)) return previous19;
        string previous18=Path.Combine(Directory.GetParent(folder).FullName,"1.8.0","ShareS.exe");
        if (Shortcuts.Owned(file,previous18)) return previous18;
        string previous17=Path.Combine(Directory.GetParent(folder).FullName,"1.7.0","ShareS.exe");
        if (Shortcuts.Owned(file,previous17)) return previous17;
        string previous16=Path.Combine(Directory.GetParent(folder).FullName,"1.6.0","ShareS.exe");
        if (Shortcuts.Owned(file,previous16)) return previous16;
        string previous15=Path.Combine(Directory.GetParent(folder).FullName,"1.5.0","ShareS.exe");
        if (Shortcuts.Owned(file,previous15)) return previous15;
        string previous14=Path.Combine(Directory.GetParent(folder).FullName,"1.4.0","ShareS.exe");
        if (Shortcuts.Owned(file,previous14)) return previous14;
        string last=Path.Combine(Directory.GetParent(folder).FullName,"1.3.0","ShareS.exe");
        if (Shortcuts.Owned(file,last)) return last;
        string recent=Path.Combine(Directory.GetParent(folder).FullName,"1.2.0","ShareS.exe");
        if (Shortcuts.Owned(file,recent)) return recent;
        string old=Path.Combine(Directory.GetParent(folder).FullName,"1.1.0","ShareS.exe");
        if (Shortcuts.Owned(file,old)) return old;
        return Path.Combine(Directory.GetParent(folder).FullName,"1.0.0","ShareS.exe");
    }
    static string PriorInboxShortcut(string file) {
        string oldInbox=Path.Combine(Directory.GetParent(folder).FullName,"1.9.0","ShareS-Inbox.exe");
        return Shortcuts.Owned(file,oldInbox)?oldInbox:Path.Combine(Path.GetDirectoryName(Previous),"ShareS-Inbox.exe");
    }
    static void Install() {
        if (Directory.Exists(folder)) throw new IOException("Folder already exists. Remove this version first.");
        if (!Shortcuts.Owned(icon,Prior(icon))) Shortcuts.CheckShortcut(icon,Path.Combine(folder,"ShareS.exe"));
        string previousInbox=PriorInboxShortcut(InboxIcon);
        string inbox=Path.Combine(folder,"ShareS-Inbox.exe");
        string inboxLogin=Path.Combine(startup,"ShareS Inbox.lnk");
        if(!Shortcuts.Owned(InboxIcon,previousInbox))Shortcuts.CheckShortcut(InboxIcon,inbox);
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
        Shortcuts.Shortcut(icon,Path.Combine(folder,"ShareS.exe"),"",Prior(icon));
        Shortcuts.Shortcut(InboxIcon,inbox,"",previousInbox);
        string priorLogin=PriorInboxShortcut(inboxLogin);
        if(Shortcuts.Owned(inboxLogin,priorLogin))Shortcuts.Shortcut(inboxLogin,inbox,"--startup",priorLogin);
        if (Shortcuts.Owned(Link,Prior(Link))) Shortcuts.Shortcut(Link,Path.Combine(folder,"ShareS.exe"),"--startup",Prior(Link));
    }
    static void Remove() {
        string exe = Path.Combine(folder,"ShareS.exe");
        foreach (var file in new [] {InboxIcon,Path.Combine(startup,"ShareS Inbox.lnk")})
            if (Shortcuts.Owned(file,Path.Combine(folder,"ShareS-Inbox.exe"))) File.Delete(file);
        foreach (var file in new [] {icon,Link})
            if (Shortcuts.Owned(file,exe)) File.Delete(file);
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
        Shortcuts.Shortcut(Link,Path.Combine(folder,"ShareS.exe"),"--startup");
        if (!Shortcuts.Owned(icon,Path.Combine(folder,"ShareS.exe")) || !Shortcuts.Owned(Link,Path.Combine(folder,"ShareS.exe"))) return 2;
        if (!Shortcuts.Owned(InboxIcon,Path.Combine(folder,"ShareS-Inbox.exe"))) return 7;
        Shortcuts.Shortcut(Path.Combine(startup,"ShareS Inbox.lnk"),Path.Combine(folder,"ShareS-Inbox.exe"),"--startup");
        var run = Process.Start(new ProcessStartInfo(Path.Combine(folder,"node.exe"),"windows/smoke.mjs") {
            WorkingDirectory=folder, UseShellExecute=false, CreateNoWindow=true
        });
        if (!run.WaitForExit(30000) || run.ExitCode!=0) return 3;
        run.Dispose();
        using (var tray=Process.Start(new ProcessStartInfo(Path.Combine(folder,"ShareS.exe"),"--tray-test") {
            WorkingDirectory=folder,UseShellExecute=false
        })) {
            if (!tray.WaitForExit(20000) || tray.ExitCode!=0) return 6;
        }
        Remove();
        if (Directory.Exists(folder) || File.Exists(icon) || File.Exists(Link)) return 4;
        // Test the old-version shortcut migration without touching a real profile.
        Shortcuts.Shortcut(icon,Previous,"");
        Shortcuts.Shortcut(Link,Previous,"--startup");
        string oldInbox=Path.Combine(Path.GetDirectoryName(Previous),"ShareS-Inbox.exe");
        string inboxLogin=Path.Combine(startup,"ShareS Inbox.lnk");
        Shortcuts.Shortcut(InboxIcon,oldInbox,"");
        Shortcuts.Shortcut(inboxLogin,oldInbox,"--startup");
        Install();
        string newInbox=Path.Combine(folder,"ShareS-Inbox.exe");
        if(!Shortcuts.Owned(InboxIcon,newInbox)||!Shortcuts.Owned(inboxLogin,newInbox))return 8;
        if (!Shortcuts.Owned(icon,Path.Combine(folder,"ShareS.exe")) || !Shortcuts.Owned(Link,Path.Combine(folder,"ShareS.exe"))) return 5;
        Remove();
        Directory.Delete(menu); Directory.Delete(startup); Directory.Delete(temp);
        return 0;
    }
    static int Execute(string[] args) {
        if (args.Length==1 && args[0]=="--self-test") return Verify();
        if (!Environment.Is64BitOperatingSystem) throw new Exception("Windows x64 is required.");
        bool remove = File.Exists(Path.Combine(folder,"ShareS.exe"));
        if (remove) {
            if (MessageBox.Show("Remove ShareS 2.1.0 and its shortcuts?\nClose ShareS and its consoles first. Accounts, preferences, pairs and history are retained.\n\n"+folder,
                "ShareS Setup",MessageBoxButtons.OKCancel,MessageBoxIcon.Information)!=DialogResult.OK) return 0;
            Remove();
            MessageBox.Show("ShareS removed.","ShareS Setup");
            return 0;
        }
        using (var form=new Form {Text="ShareS Setup",ClientSize=new Size(510,315),StartPosition=FormStartPosition.CenterScreen,
               FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, Font=new Font("Segoe UI",10),BackColor=Color.White}) {
            form.Controls.Add(new Label {Text="ShareS   /   2.1.0",Font=new Font("Segoe UI",18,FontStyle.Bold),
                ForeColor=Color.FromArgb(0,116,104),Left=24,Top=18,Width=460,Height=45});
            form.Controls.Add(new Label {Text="Install for this account and open the local dashboard.\nIncludes Node.js and ShareS Inbox in Start. Find ShareS in the Windows tray. First setup shows a private one-time code.\n\n"+
                (Shortcuts.Owned(Link,Prior(Link)) ? "Existing ShareS sign-in launch will move to 2.1.0." : "Setup will not enable launch at sign-in.")+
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
    // Own the child and its stdin for the lifetime of the notification icon.
    // Only accept a numeric loopback dashboard URL from the bundled runtime.
    [DllImport("user32.dll")]
    static extern bool DestroyIcon(IntPtr icon);
    static Icon TrayIcon() {
        using (var bitmap=new Bitmap(32,32))
        using (var canvas=Graphics.FromImage(bitmap))
        using (var pen=new Pen(Color.White,3)) {
            canvas.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            canvas.Clear(Color.FromArgb(0,123,109));
            canvas.DrawLines(pen,new [] {new Point(24,9),new Point(10,9),new Point(7,12),new Point(10,16),
                new Point(22,16),new Point(25,20),new Point(22,23),new Point(8,23)});
            canvas.DrawLines(pen,new [] {new Point(19,5),new Point(24,9),new Point(19,13)});
            canvas.DrawLines(pen,new [] {new Point(13,19),new Point(8,23),new Point(13,27)});
            IntPtr handle=bitmap.GetHicon();
            try {using (var icon=Icon.FromHandle(handle)) return (Icon)icon.Clone();}
            finally {DestroyIcon(handle);}
        }
    }
    static int RunTray(ProcessStartInfo start,bool test) {
        start.CreateNoWindow=true;
        start.RedirectStandardInput=true;
        start.RedirectStandardOutput=true;
        start.RedirectStandardError=true;
        start.EnvironmentVariables["SHARES_TRAY"]="1";
        start.EnvironmentVariables.Remove("SHARES_OPEN_BROWSER");
        using (var child=new Process {StartInfo=start})
        using (var brand=TrayIcon())
        using (var tray=new NotifyIcon())
        using (var menu=new ContextMenuStrip())
        using (var timer=new System.Windows.Forms.Timer { Interval=250 }) {
            string address="",code="",status="Starting ShareS...";
            bool opened=false,stopping=false,ready=false;
            var lines=new System.Collections.Concurrent.ConcurrentQueue<string>();
            DataReceivedEventHandler collect=delegate(object sender,DataReceivedEventArgs e) {
                if (e.Data!=null && e.Data.Length<512) lines.Enqueue(e.Data);
            };
            child.OutputDataReceived+=collect;
            child.ErrorDataReceived+=collect;
            var info=menu.Items.Add(status);
            info.Enabled=false;
            Action open=delegate {
                if (address!="" && !test) {
                    try {Process.Start(new ProcessStartInfo(address) {UseShellExecute=true});}
                    catch {MessageBox.Show(address,"Open ShareS");}
                }
            };
            var dashboard=menu.Items.Add("Open dashboard",null,delegate {open();});
            dashboard.Enabled=false;
            Action setup=delegate {
                if (code!="" && !test) MessageBox.Show("Use this one-time code for first administrator setup.\n\n"+code+"\n\nKeep this code private.","ShareS Setup");
            };
            var showCode=menu.Items.Add("First setup code",null,delegate {setup();});
            showCode.Visible=false;
            menu.Items.Add(new ToolStripSeparator());
            Action stop=delegate {
                if (stopping) return;
                stopping=true;
                info.Text="Stopping ShareS...";
                try {child.StandardInput.WriteLine("shares-stop");child.StandardInput.Close();} catch {}
            };
            menu.Items.Add("Stop ShareS and exit",null,delegate {stop();});
            tray.Icon=brand;
            tray.Text="ShareS 2.1.0";
            tray.ContextMenuStrip=menu;
            tray.DoubleClick+=delegate {open();};
            child.Start();
            child.BeginOutputReadLine();
            child.BeginErrorReadLine();
            tray.Visible=true;
            timer.Tick+=delegate {
                string line;
                while (lines.TryDequeue(out line)) {
                    const string prefix="One-time administrator setup code:";
                    if (line.StartsWith(prefix)) { code=line.Substring(prefix.Length).Trim();showCode.Visible=true; }
                    if (line.StartsWith("Local approval: ")) {
                        var local=line.Substring("Local approval: ".Length);
                        if (Regex.IsMatch(local,@"\Ahttp://127\.0\.0\.1:\d{1,5}/#[a-f0-9]{48}\z")) {
                            address=local;
                            dashboard.Text="Open screen approval";
                            dashboard.Enabled=true;
                        }
                    }
                    if (line=="Kiosk listener ready.") {status="ShareS field agent running";ready=true;}
                    int i=line.LastIndexOf("http://127.0.0.1:",StringComparison.Ordinal);
                    if (i>=0 && System.Text.RegularExpressions.Regex.IsMatch(line.Substring(i),@"^http://127\.0\.0\.1:\d{1,5}$")) {
                        address=line.Substring(i);
                        status="ShareS dashboard running";
                        dashboard.Enabled=true;
                        ready=true;
                    }
                }
                if (!stopping) {info.Text=status;tray.Text=status;}
                if (child.HasExited) {timer.Stop();Application.ExitThread();return;}
                if (ready && !opened) {
                    opened=true;
                    if (test && dashboard.Enabled) {stop();return;}
                    open();
                    setup();
                }
            };
            try { timer.Start();Application.Run(); }
            finally {
                tray.Visible=false;
                if (!child.HasExited) {stop();child.WaitForExit(10000);}
            }
            if (!child.HasExited || child.ExitCode!=0 || !ready) {
                if (!test) MessageBox.Show("ShareS stopped. Check your configuration, account files, alert settings and whether another instance is already running.","ShareS");
                return 6;
            }
            return 0;
        }
    }
    static string ChatFile { get { return Path.Combine(Path.GetDirectoryName(prefs),"chat.dpapi"); } }
    static string[] ReadChat(string path) {
        if (!File.Exists(path)) return null;
        var data=ProtectedData.Unprotect(File.ReadAllBytes(path),null,DataProtectionScope.CurrentUser);
        try {
            string[] values=System.Text.Encoding.UTF8.GetString(data).Split('\n');
            CheckChat(values);
            return values;
        } finally { Array.Clear(data,0,data.Length); }
    }
    static void CheckChat(string[] v) {
        if (v.Length!=4 || (v[3]!="1" && v[3]!="0")) throw new InvalidDataException();
        if (v[0]!="" || v[1]!="") {
            if (!Regex.IsMatch(v[0],@"\A\d{5,20}:[A-Za-z0-9_-]{20,128}\z") ||
                !Regex.IsMatch(v[1],@"\A(?:-?\d{1,20}|@[a-zA-Z0-9_]{5,32})\z")) throw new InvalidDataException();
        }
        if (v[2]!="" && !Regex.IsMatch(v[2],@"\Ahttps://discord\.com/api(?:/v10)?/webhooks/\d{5,24}/[A-Za-z0-9._-]{20,200}\z"))
            throw new InvalidDataException();
        if (v[0]=="" && v[2]=="") throw new InvalidDataException();
    }
    static void SaveChat(string path,string[] v) {
        CheckChat(v);
        var data=System.Text.Encoding.UTF8.GetBytes(String.Join("\n",v));
        string temp=path+"."+Guid.NewGuid().ToString("N");
        try {
            File.WriteAllBytes(temp,ProtectedData.Protect(data,null,DataProtectionScope.CurrentUser));
            if (File.Exists(path)) File.Replace(temp,path,null);
            else File.Move(temp,path);
        } finally { Array.Clear(data,0,data.Length); if (File.Exists(temp)) File.Delete(temp); }
    }
    static int ChatTest() {
        var file=Path.Combine(Path.GetTempPath(),"shares-test-"+Guid.NewGuid().ToString("N")+".dpapi");
        try {
            var v=new [] {"123456:"+new String('b',30),"12345","https://discord.com/api/webhooks/123456/"+new String('d',30),"1"};
            SaveChat(file,v);
            v[1]="67890";
            SaveChat(file,v);
            if (ReadChat(file)[1]!=v[1] || System.Text.Encoding.ASCII.GetString(File.ReadAllBytes(file)).Contains(v[0])) return 7;
            v[2]="https://example.org/";
            try {CheckChat(v);return 8;} catch (InvalidDataException) {}
            return 0;
        } finally { if (File.Exists(file)) File.Delete(file); }
    }
    static Form Settings(string title,int height) {
        return new Form { Text=title, ClientSize=new Size(490,height),StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false, Font=new Font("Segoe UI",10),BackColor=Color.White };
    }
    static void EditChat() {
        var values=ReadChat(ChatFile) ?? new [] {"","","","0"};
        using (var f=Settings("ShareS   /   Chat alerts",430)) {
            var inputs=new TextBox[3];
            string[] titles={"Telegram bot token","Telegram chat ID or @channel","Discord webhook URL"};
            for (int i=0;i<3;i++) {
                f.Controls.Add(new Label {Left=22,Top=18+i*70,Width=448,Height=24,Text=titles[i]});
                inputs[i]=new TextBox {Left=22,Top=44+i*70,Width=446,UseSystemPasswordChar=i!=1,Text=values[i],MaxLength=320};
                f.Controls.Add(inputs[i]);
            }
            var names=new CheckBox {Left=22,Top=226,Width=450,Height=44,Text="Include program and service names in incident and recovery messages",Checked=values[3]=="1"};
            f.Controls.Add(names);
            f.Controls.Add(new Label {Left=22,Top=280,Width=444,Height=84,
                Text="Encrypted for this Windows account. Saving sends no messages. To deliver alerts, enable Send alerts and launch again. Saved channels replace Telegram and Discord environment settings."});
            var save=new Button {Left=314,Top=372,Width=154,Height=38,Text="Save settings",BackColor=Color.FromArgb(0,116,104),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
            var clear=new Button {Left=22,Top=372,Width=142,Height=38,Text="Forget saved"};
            var cancel=new Button {Left=184,Top=372,Width=120,Height=38,Text="Cancel",DialogResult=DialogResult.Cancel};
            save.Click+=delegate{
                try {
                    SaveChat(ChatFile,new [] {inputs[0].Text.Trim(),inputs[1].Text.Trim(),inputs[2].Text.Trim(),names.Checked?"1":"0"});
                    f.Close();
                } catch {MessageBox.Show("Check the token and chat ID pair, Discord URL and write access.","ShareS");}
            };
            clear.Click+=delegate{
                if (MessageBox.Show("Remove both saved channels? Environment settings apply on the next launch.","ShareS",MessageBoxButtons.OKCancel)!=DialogResult.OK) return;
                try {File.Delete(ChatFile);f.Close();} catch {MessageBox.Show("Cannot remove saved channels.");}
            };
            f.CancelButton=cancel;
            f.Controls.AddRange(new Control[]{clear,cancel,save});
            f.ShowDialog();
        }
    }
    static string RestartLimits(string path) {
        using (var f=Settings("ShareS   /   Recovery policy",388)) {
            var misses=new NumericUpDown {Left=355,Top=110,Minimum=2,Maximum=6,Value=2,Width=105};
            var minutes=new NumericUpDown {Left=355,Top=156,Minimum=1,Maximum=60,Value=10,Width=105};
            var attempts=new NumericUpDown {Left=355,Top=201,Minimum=1,Maximum=3,Value=1,Width=105};
            var approve=new Button {Left=267,Top=325,Width=193,Height=40,Text="Allow auto-restart",DialogResult=DialogResult.OK};
            var cancel=new Button {Left=24,Top=325,Width=120,Height=40,Text="Cancel",DialogResult=DialogResult.Cancel};
            f.Controls.AddRange(new Control[]{
                new Label {Left=22,Top=18,Width=440,Height=84,Text=path,AutoEllipsis=true},
                new Label {Left=22,Top=112,Width=320,Height=30,Text="Consecutive exits detected (2–6 checks)"},
                new Label {Left=22,Top=158,Width=320,Height=30,Text="Cooldown (1–60 minutes)"},
                attempts,new Label {Left=22,Top=203,Width=320,Text="Launch attempts (1–3, including first)"},
                new Label {Left=22,Top=248,Width=445,Height=72,Text="Retry only after cooldown if still absent. Then pause for review. Runs without arguments. Intentional exits count too."},
                misses,minutes,approve,cancel
            });
            f.CancelButton=cancel;
            if (f.ShowDialog()!=DialogResult.OK) return null;
            return " "+(int)misses.Value+" "+(int)minutes.Value+" "+(int)attempts.Value;
        }
    }

    static void EditPermission(string target) {
        if (target.Contains("\"") || target!="center" && (!File.Exists(target) || !Path.GetFileName(target).Equals("field.env",StringComparison.OrdinalIgnoreCase))) {
            MessageBox.Show("Choose the field.env first.","ShareS");return;
        }
        var choice=MessageBox.Show("Allow a monitored app to restart after it exits? This includes intentional exits. ShareS never force-closes a frozen app.\n\nYes = allow an executable\nNo = revoke by executable name","ShareS restart permissions",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button3);
        if (choice==DialogResult.Cancel) return;
        using (var dialog=new OpenFileDialog {Filter="Windows program|*.exe",CheckFileExists=choice==DialogResult.Yes}) {
            if (dialog.ShowDialog()!=DialogResult.OK) return;
            bool approve=choice==DialogResult.Yes;
            if (approve && MessageBox.Show("Allow this exact file to restart automatically, without arguments?\n\n"+dialog.FileName,
                "ShareS",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK) return;
            string limits=approve?RestartLimits(dialog.FileName):"";
            if (limits==null) return;
            var command="field/restart.mjs "+(approve?"approve":"revoke")+" \""+target+"\" \""+dialog.FileName+"\""+limits;
            using (var run=Process.Start(new ProcessStartInfo(Path.Combine(root,"node.exe"),command) {
                WorkingDirectory=root, UseShellExecute=false,CreateNoWindow=true
            })) {
                run.WaitForExit();
                MessageBox.Show(run.ExitCode==0?"Local restart permission updated.":"Check the local path and add this program to monitoring first.","ShareS");
            }
        }
    }

    static ProcessStartInfo Launch(string[] cfg) {
        if (cfg.Length!=3 || cfg[1].Contains("\"")) throw new InvalidDataException();
        bool field = cfg[0]=="2" || cfg[0]=="4" || cfg[0]=="5";
        string args;
        if (field) {
            if (!File.Exists(cfg[1]) || !Path.GetFileName(cfg[1]).Equals("field.env",StringComparison.OrdinalIgnoreCase))
                throw new Exception("Select the field.env file from a trusted pair.");
            args = "--env-file=field.env \""+Path.Combine(root,"field","main.mjs")+"\"" + (cfg[0]=="5" ? " --external --screen" : cfg[0]=="4" ? " --external" : " --lan");
        } else {
            if (cfg[0]=="1" && !File.Exists(cfg[1])) throw new Exception("Select your private fleet.json.");
            args = cfg[0]=="3" ? "developer/center.mjs" : "developer/dashboard.mjs " + (cfg[0]=="1" ? "--fleet \""+cfg[1]+"\"" : "--sandbox-fleet");
            if (cfg[2]=="yes") args += " --alerts";
        }
        var start = new ProcessStartInfo(Path.Combine(root,"node.exe"),args) {
            WorkingDirectory=field ? Path.GetDirectoryName(cfg[1]) : root, UseShellExecute=false
        };
        if (!field && cfg[2]=="yes") {
            var values=ReadChat(ChatFile);
            if (values!=null) {
                start.EnvironmentVariables["SHARES_TELEGRAM_TOKEN"]=values[0];
                start.EnvironmentVariables["SHARES_TELEGRAM_CHAT"]=values[1];
                start.EnvironmentVariables["SHARES_DISCORD_WEBHOOK"]=values[2];
                start.EnvironmentVariables["SHARES_PROGRAM_ALERTS"]=values[3];
            }
        }
        return start;
    }
    static int Execute(string[] args) {
        if (args.Length==1 && args[0]=="--center") {
            return RunTray(Launch(new [] {"3","","no"}),false);
        }
        if (args.Length==1 && args[0]=="--tray-test") {
            if (ChatTest()!=0) return 7;
            return RunTray(new ProcessStartInfo(Path.Combine(root,"node.exe"),"windows/smoke.mjs --tray") {
                WorkingDirectory=root,UseShellExecute=false
            },true);
        }
        ProcessStartInfo chosen=null;
        var cfg = File.Exists(prefs) ? File.ReadAllLines(prefs) : new [] {"3","","no"};
        if (cfg.Length!=3) throw new InvalidDataException();
        if (args.Length==1 && args[0]=="--startup") {
            if (Shortcuts.Owned(Link,Application.ExecutablePath)) return RunTray(Launch(cfg),false);
            return 0;
        }
        var form = new Form { Text="ShareS   /   2.1.0", ClientSize=new Size(500,446), StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog, MaximizeBox=false, Font=new Font("Segoe UI",10),BackColor=Color.White };
        form.Controls.Add(new Label { Text="ShareS    /    Launch settings", Font=new Font("Segoe UI",16,FontStyle.Bold),
            ForeColor=Color.FromArgb(0,116,104),Left=22,Top=16,Width=456,Height=42 });
        var mode = new ComboBox { Left=24,Top=68,Width=450,DropDownStyle=ComboBoxStyle.DropDownList };
        mode.Items.AddRange(new [] {"Practice dashboard  •  Three signed workers","Fleet dashboard  •  Private fleet.json","Field agent  •  Private field.env (LAN)","Management server  •  Local console","Field agent  •  Private field.env (VPN)","Field agent  •  Tailscale + screen approval"});
        Func<bool> fieldMode = () => mode.SelectedIndex==2 || mode.SelectedIndex==4 || mode.SelectedIndex==5;
        mode.SelectedIndex=Int32.Parse(cfg[0]);
        var path = new TextBox {Left=24,Top=112,Width=350,Text=cfg[1],ReadOnly=true};
        var browse = new Button {Left=385,Top=110,Width=90,Height=32,Text="Browse…"};
        var autorun = new CheckBox {Left=24,Top=155,Width=445,Text="Launch this mode when I sign in to Windows",Checked=Shortcuts.Owned(Link,Application.ExecutablePath)};
        var alerts = new CheckBox {Left=24,Top=187,Width=450,Text="Send alerts to configured channels",Checked=cfg[2]=="yes"};
        var info = new Label {Left=24,Top=225,Width=450,Height=55};
        var permission=new Button {Left=24,Top=289,Width=218,Height=38,Text="Recovery policy..."};
        permission.Click+=delegate {
            try {EditPermission(fieldMode()?path.Text:"center");}
            catch {MessageBox.Show("Cannot change local permissions.","ShareS");}
        };
        var channels=new Button {Left=254,Top=289,Width=220,Height=38,Text="Telegram / Discord..."};
        channels.Click+=delegate {
            try {EditChat();} catch {MessageBox.Show("Cannot read the settings for this Windows account.","ShareS");}
        };
        var diagnostics=new Button {Left=24,Top=335,Width=218,Height=38,Text="Diagnostics..."};
        var history=new Button {Left=254,Top=335,Width=220,Height=38,Text="Incident history..."};
        diagnostics.Click+=delegate {
            try {EditDiagnostics(fieldMode()?path.Text:"center");} catch {MessageBox.Show("Check the app, local log path and selected profile.","ShareS");}
        };
        history.Click+=delegate {
            try {History(fieldMode()?path.Text:"center");} catch {MessageBox.Show("Check the selected profile and local history.","ShareS");}
        };
        form.Controls.Add(diagnostics);
        form.Controls.Add(history);
        form.Controls.Add(channels);
        form.Controls.Add(permission);
        Action update = delegate {
            channels.Enabled=!fieldMode();
            diagnostics.Enabled=history.Enabled=permission.Enabled=fieldMode() || mode.SelectedIndex==3;
            browse.Enabled=mode.SelectedIndex!=0;
            browse.Text=mode.SelectedIndex==3 ? "Invite…" : "Browse…";
            path.Text=mode.SelectedIndex==3 ? "Use Invite for an existing private pair" : path.Text;
            alerts.Enabled=!fieldMode();
            info.Text=mode.SelectedIndex==5 ? "Use a Tailscale pair. Keep the approval tab open. Each request needs your approval and a browser window selection." : fieldMode() ? "Select a trusted field.env. Saved builds are verified at startup. Connect your private VPN before starting in VPN mode."
                : "ShareS runs in the Windows tray. Double-click to open the dashboard. Right-click to stop ShareS.";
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
        var save = new Button {Left=24,Top=390,Width=166,Height=38,Text="Save settings"};
        var run = new Button {Left=230,Top=390,Width=244,Height=38,Text="Save and launch",BackColor=Color.FromArgb(0,116,104),ForeColor=Color.White,FlatStyle=FlatStyle.Flat};
        EventHandler apply = delegate(object sender,EventArgs e) {
            try {
                if ((mode.SelectedIndex==1 || fieldMode()) && !File.Exists(path.Text)) throw new Exception("Choose a configuration file first.");
                string[] next = {mode.SelectedIndex.ToString(),mode.SelectedIndex==3 ? "" : path.Text,alerts.Checked ? "yes":"no"};
                if (autorun.Checked) Shortcuts.Shortcut(Link,Application.ExecutablePath,"--startup");
                else if (Shortcuts.Owned(Link,Application.ExecutablePath)) File.Delete(Link);
                File.WriteAllLines(prefs,next);
                if (sender==run) chosen=Launch(next);
                form.Close();
            } catch (Exception err) {MessageBox.Show(err.Message,"ShareS");}
        };
        save.Click += apply; run.Click += apply;
        form.Controls.AddRange(new Control[]{mode,path,browse,autorun,alerts,info,save,run});
        update(); Application.Run(form);return chosen==null?0:RunTray(chosen,false);
    }
#endif
    [STAThread]
    static int Main(string[] args) {
        Application.EnableVisualStyles();
        try { return Execute(args); }
        catch (Exception err) { if (args.Length==0 || args[0]!="--self-test") MessageBox.Show(err.Message,"ShareS"); else Console.Error.WriteLine(err.ToString()); return 1; }
    }
}
