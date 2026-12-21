using System;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Windows.Forms;
partial class ShareS {
#if !SETUP
    static readonly System.Web.Script.Serialization.JavaScriptSerializer Json =
        new System.Web.Script.Serialization.JavaScriptSerializer {MaxJsonLength=6000000};
    class Diagnostics {
        public int cpu=85, memory=1024;
        public string exe="",log="";
        public bool capture=false;
    }
    class Incident {
        public string name {get;set;}
        public string issue {get;set;}
        public string clue {get;set;}
        public string image {get;set;}
        public string frame {get;set;}
        public long at {get;set;}
        public int? cpu {get;set;}
        public int? mib {get;set;}
    }
    static string Id(string s) {
        using (var h=SHA256.Create())
            return BitConverter.ToString(h.ComputeHash(System.Text.Encoding.UTF8.GetBytes(s.ToLowerInvariant()))).Replace("-","").ToLowerInvariant();
    }
    static string WatchPath(string target) {
        if (target=="center") return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".shares","center","programs.json");
        if (!File.Exists(target) || !Path.GetFileName(target).Equals("field.env",StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException();
        return Path.Combine(Path.GetDirectoryName(Path.GetFullPath(target)),"shares-programs.json");
    }
    static string EvidenceFolder(string watch) {
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),".shares","diagnostics",Id(watch));
    }
    static void EditDiagnostics(string target) {
        var watch=WatchPath(target);
        var folder=EvidenceFolder(watch);
        using (var picker=new OpenFileDialog {Filter="Monitored Windows app|*.exe",Title="Choose the monitored application"}) {
            if (picker.ShowDialog()!=DialogResult.OK) return;
            var path=picker.FileName;
            var file=Path.Combine(folder,Id(Path.GetFileName(path))+".json");
            var c=File.Exists(file)?Json.Deserialize<Diagnostics>(File.ReadAllText(file)):new Diagnostics();
            using (var f=Settings("ShareS   /   Diagnostics",494)) {
                var cpu=new NumericUpDown {Minimum=1,Maximum=100,Value=c.cpu,Left=345,Top=93,Width=112};
                var mem=new NumericUpDown {Minimum=1,Maximum=1048576,Value=c.memory,Left=345,Top=132,Width=112};
                var capture=new CheckBox {Left=22,Top=183,Width=445,Height=34,Text="Capture this app window when an incident starts",Checked=c.capture && String.Equals(c.exe,path,StringComparison.OrdinalIgnoreCase)};
                var log=new TextBox {Left=22,Top=323,Width=270,ReadOnly=true,Text=c.log};
                var browse=new Button {Left=300,Top=319,Width=86,Height=33,Text="Log file..."};
                browse.Click+=delegate {
                    using (var d=new OpenFileDialog {Filter="Local UTF-8 log|*.log;*.txt"}) {
                        if (d.ShowDialog()==DialogResult.OK) log.Text=d.FileName;
                    }
                };
                var clear=new Button {Left=392,Top=319,Width=72,Height=33,Text="Clear"};
                clear.Click+=delegate{log.Clear();};
                var save=new Button {Left=320,Top=434,Width=144,Height=38,Text="Save",DialogResult=DialogResult.OK};
                var reset=new Button {Left=22,Top=434,Width=136,Height=38,Text="Reset to defaults",DialogResult=DialogResult.Retry};
                var cancel=new Button {Left=193,Top=434,Width=112,Height=38,Text="Cancel",DialogResult=DialogResult.Cancel};
                f.Controls.AddRange(new Control[]{
                    new Label {Left=22,Top=15,Width=441,Height=45,Text=path,AutoEllipsis=true},
                    new Label {Left=22,Top=60,Width=444,Text="Warn after three consecutive samples at or above"},
                    new Label {Left=22,Top=95,Width=300,Text="CPU (% of machine capacity)"},
                    new Label {Left=22,Top=134,Width=300,Text="Combined working set (MiB)"},
                    new Label {Left=22,Top=222,Width=442,Height=86,Text="Screenshots may contain private data. Use only with consent. Saved encrypted for this Windows account, up to 20 incidents per watch list. Review or delete under Incident history."},
                    new Label {Left=22,Top=364,Width=443,Height=66,Text="Optional log analysis reads up to 32 KiB locally on incidents. Only categories and metrics appear on the dashboard."},
                    cpu,mem,capture,log,browse,clear,save,reset,cancel
                });
                f.CancelButton=cancel;
                var action=f.ShowDialog();
                if (action==DialogResult.Retry) {File.Delete(file);return;}
                if (action!=DialogResult.OK) return;
                if (!Regex.IsMatch(path,@"^[A-Za-z]:\\") || (log.Text!="" && !Regex.IsMatch(log.Text,@"^[A-Za-z]:\\"))) throw new InvalidDataException();
                if (capture.Checked && MessageBox.Show("Allow local window captures of this exact application on incidents? Confirm consent from all affected users first.\n\n"+path,
                    "ShareS   /   Capture consent",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK) return;
                var data=new Diagnostics {cpu=(int)cpu.Value,memory=(int)mem.Value,exe=path,log=log.Text,capture=capture.Checked};
                Directory.CreateDirectory(folder);
                string tmp=file+"."+Guid.NewGuid().ToString("N");
                try {
                    File.WriteAllText(tmp,Json.Serialize(data));
                    if (File.Exists(file)) File.Replace(tmp,file,null); else File.Move(tmp,file);
                } finally {if (File.Exists(tmp)) File.Delete(tmp);}
                MessageBox.Show("Saved. Make sure the program is on the watch list. Changes apply on the next check.","ShareS");
            }
        }
    }
    static Bitmap Decode(string image) {
        var bytes=ProtectedData.Unprotect(Convert.FromBase64String(image),null,DataProtectionScope.CurrentUser);
        try {
            using (var stream=new MemoryStream(bytes))
            using (var png=new Bitmap(stream)) return new Bitmap(png);
        } finally {Array.Clear(bytes,0,bytes.Length);}
    }
    static void History(string target) {
        var folder=EvidenceFolder(WatchPath(target));
        using (var f=Settings("ShareS   /   Incident history",540)) {
            f.ClientSize=new Size(816,540);
            var list=new ListBox {Left=18,Top=57,Width=295,Height=406,HorizontalScrollbar=true,IntegralHeight=false};
            var detail=new Label {Left=330,Top=57,Width=464,Height=104};
            var picture=new PictureBox {Left=330,Top=168,Width=464,Height=295,SizeMode=PictureBoxSizeMode.Zoom,BackColor=Color.FromArgb(237,244,243)};
            var remove=new Button {Left=18,Top=482,Width=164,Height=36,Text="Delete selected"};
            var refresh=new Button {Left=193,Top=482,Width=120,Height=36,Text="Refresh"};
            var close=new Button {Left=670,Top=482,Width=124,Height=36,Text="Close",DialogResult=DialogResult.Cancel};
            var paths=new System.Collections.Generic.List<string>();
            Action reset=delegate {
                if (picture.Image!=null) {picture.Image.Dispose();picture.Image=null;}
                detail.Text="No incident selected.";
                remove.Enabled=false;
            };
            list.SelectedIndexChanged+=delegate {
                reset();
                if (list.SelectedIndex<0) return;
                remove.Enabled=true;
                try {
                    var e=Json.Deserialize<Incident>(File.ReadAllText(paths[list.SelectedIndex]));
                    detail.Text=e.name+"   /   "+e.issue+"\nCPU "+(e.cpu.HasValue?e.cpu+"%":"unknown")+"    Working set "+e.mib+" MiB\nLog signal   "+(e.clue??"off")+"\nWindow   "+(e.frame??"capture off");
                    if (e.image!=null) picture.Image=Decode(e.image);
                } catch {detail.Text+="\nRecord or image unavailable.";}
            };
            Action reload=delegate {
                reset();list.Items.Clear();paths.Clear();
                if (Directory.Exists(folder)) {
                    var files=Directory.GetFiles(folder,"*.incident");
                    Array.Sort(files,StringComparer.Ordinal);Array.Reverse(files);
                    foreach (var file in files) {
                        if (!Regex.IsMatch(Path.GetFileName(file),@"^\d{13}-[a-f0-9-]{36}\.incident$")) continue;
                        string label=Path.GetFileName(file);
                        try {
                            var e=Json.Deserialize<Incident>(File.ReadAllText(file));
                            label=DateTimeOffset.FromUnixTimeMilliseconds(e.at).LocalDateTime.ToString("MM-dd HH:mm:ss")+"   "+e.name+"   "+e.issue;
                        } catch {}
                        paths.Add(file);list.Items.Add(label);
                    }
                }
                if (list.Items.Count>0) list.SelectedIndex=0;
            };
            refresh.Click+=delegate{try {reload();} catch {MessageBox.Show("History unavailable.");}};
            remove.Click+=delegate {
                if (list.SelectedIndex<0 || MessageBox.Show("Permanently delete this record and its local image?","ShareS",MessageBoxButtons.OKCancel,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.OK) return;
                try {File.Delete(paths[list.SelectedIndex]);reload();} catch {MessageBox.Show("Record could not be removed.");}
            };
            f.Controls.AddRange(new Control[]{new Label {Left=18,Top=18,Width=780,Text="Latest 20 local incidents    /    Log matches are clues. Images stay on this PC."},list,picture,detail,refresh,remove,close});
            f.CancelButton=close;
            reload();f.ShowDialog();reset();
        }
    }

#endif
}
