using System;
using System.IO;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Collections.Generic;
using System.Text;
using System.Windows.Forms;
using System.Threading.Tasks;
using System.Reflection;
using System.Runtime.InteropServices;
[assembly: AssemblyTitle("ShareS Windows Studio")]
[assembly: AssemblyVersion("2.5.0.0")]

static class Builder {
    public static string Resource(string name){
        using(var s=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(var reader=new StreamReader(s,Encoding.UTF8))return reader.ReadToEnd();
    }
    public static Dictionary<string,string> Sample(bool fixedVersion){
        return new Dictionary<string,string>{{"FrameMint.cs",Resource("FrameMint.cs")},{"LayoutRule.cs",Resource(fixedVersion?"LayoutRule.cs":"Original.cs")}};
    }
    public static string NewFolder(){
        string path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","Studio","Builds",
            DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,10));
        Directory.CreateDirectory(path);return path;
    }
    public static string Build(Dictionary<string,string> files,string target,Action<string> log){
        if(!new[]{"winexe","exe","library"}.Contains(target)||files.Count<1||files.Count>80)throw new Exception("Select 1–80 C# files.");
        var root=NewFolder();
        var args=new List<string>{"/noconfig","/nologo","/codepage:65001","/utf8output","/optimize+","/target:"+target};
        string name=files.ContainsKey("FrameMint.cs")?"FrameMint":"App";
        var output=Path.Combine(root,name+(target=="library"?".dll":".exe"));
        args.Add("/out:\""+output+"\"");
        var runtime=RuntimeEnvironment.GetRuntimeDirectory();
        foreach(string lib in new[]{"System","System.Core","System.Xml","System.Xml.Linq","System.Data","System.Drawing","System.Windows.Forms","System.Net.Http","Microsoft.CSharp","System.IO.Compression","System.Web.Extensions"})
            args.Add("/reference:\""+Path.Combine(runtime,lib+".dll")+"\"");
        foreach(var row in files){
            if(!System.Text.RegularExpressions.Regex.IsMatch(row.Key,@"\A[\p{L}_][\p{L}0-9_. -]{0,90}\.cs\z",System.Text.RegularExpressions.RegexOptions.IgnoreCase)
                ||row.Value.Length>1024*1024)throw new Exception("Use short, unique .cs names and files below 1 MiB.");
            string path=Path.Combine(root,row.Key);
            using(var s=new StreamWriter(new FileStream(path,FileMode.CreateNew),new UTF8Encoding(true)))s.Write(row.Value);
            args.Add("\""+path+"\"");
        }
        var compiler=Path.Combine(runtime,"csc.exe");
        if(!File.Exists(compiler))throw new Exception("Windows .NET Framework 4.x C# compiler missing.");
        var info=new ProcessStartInfo(compiler,string.Join(" ",args)){UseShellExecute=false,RedirectStandardOutput=true,
            StandardOutputEncoding=Encoding.UTF8,WorkingDirectory=root,CreateNoWindow=true};
        using(var p=Process.Start(info)){
            var read=p.StandardOutput.ReadToEndAsync();
            if(!p.WaitForExit(45000)){p.Kill();throw new TimeoutException("Build timed out");}
            var diagnostics=read.Result.Replace(root+"\\","").Trim();
            if(diagnostics.Length>0)log(diagnostics);
            if(p.ExitCode!=0||!File.Exists(output))throw new Exception("Build failed. Check the compiler output.");
        }
        log(output);return output;
    }
    static int Verify(string binary){
        var dir=Path.GetDirectoryName(binary);
        using(var p=Process.Start(new ProcessStartInfo(binary,"--verify"){UseShellExecute=false,WorkingDirectory=dir})){
            if(!p.WaitForExit(30000)){p.Kill();throw new TimeoutException("Window test timed out");}
            return p.ExitCode;
        }
    }
    // Only bundled sources can be run by this automated check. No input path, URI, plug-in or external command.
    public static string Trial(Action<string> log){
        log("01   /   Original · FrameMint.cs + LayoutRule.cs");
        var first=Build(Sample(false),"winexe",log);
        if(Verify(first)!=13)throw new Exception("Unexpected initial test result.");
        log("3 / 16     canvas - padding");
        log("02   /   Apply the verified AI change · rebuild");
        var next=Build(Sample(true),"winexe",log);
        int code=Verify(next);
        if(code!=0)throw new Exception("Windows check failed · "+code);
        using(var png=new Bitmap(Path.Combine(Path.GetDirectoryName(next),"sample.png"))){
            if(png.Width!=1920||png.Height!=1164)throw new Exception("Wrong PNG size.");
        }
        log("16 / 16     canvas - 2 * padding     ·     PNG 1920 × 1164     ·     PASS");
        return next;
    }
    public static void Launch(string binary){
        Process.Start(new ProcessStartInfo(binary){UseShellExecute=false,WorkingDirectory=Path.GetDirectoryName(binary)});
    }
}
sealed class Studio:Form {
    readonly TabControl tabs=new TabControl{Dock=DockStyle.Fill};
    readonly TextBox output=new TextBox{ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Both,WordWrap=false,Dock=DockStyle.Bottom,Height=150,BackColor=Color.FromArgb(13,22,33),ForeColor=Color.FromArgb(172,245,215),Font=new Font("Consolas",10)};
    readonly FlowLayoutPanel bar=new FlowLayoutPanel{Dock=DockStyle.Top,Height=62,Padding=new Padding(10,9,0,0),AutoScroll=true,WrapContents=false};
    readonly ComboBox target=new ComboBox{Width=104,DropDownStyle=ComboBoxStyle.DropDownList,Margin=new Padding(4,8,4,0)};
    readonly Label status=new Label{Dock=DockStyle.Top,Height=54,Padding=new Padding(14,0,0,0),TextAlign=ContentAlignment.MiddleLeft,Font=new Font("Segoe UI",13,FontStyle.Bold)};
    readonly Color accent=Color.FromArgb(132,246,206);
    Button receipt;
    bool busy,dirty;
    static bool ko=System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName=="ko";
    static string T(string en,string kr){return ko?kr:en;}
    void Log(string s){if(InvokeRequired){BeginInvoke(new Action<string>(Log),s);return;}output.AppendText(s+Environment.NewLine);}
    Button Add(string label,Action click,bool main){
        var b=new Button{AutoSize=true,Height=35,FlatStyle=FlatStyle.Flat,Text=label,Padding=new Padding(5,2,5,2),
            ForeColor=main?BackColor:Color.White,BackColor=main?accent:Color.FromArgb(45,57,78)};
        b.FlatAppearance.BorderSize=0; b.Click+=delegate{try{click();}catch(Exception e){Log(e.Message);}};bar.Controls.Add(b);return b;
    }
    void NewFile(string name,string text){
        if(tabs.TabPages.Cast<TabPage>().Any(t=>string.Equals(t.Text,name,StringComparison.OrdinalIgnoreCase)))throw new Exception("Duplicate file name");
        var page=new TabPage(name);
        var editor=new TextBox{Multiline=true,AcceptsTab=true,AcceptsReturn=true,MaxLength=1048576,WordWrap=false,ScrollBars=ScrollBars.Both,
            Font=new Font("Consolas",12),ForeColor=Color.FromArgb(233,240,255),BackColor=Color.FromArgb(28,38,54),Dock=DockStyle.Fill,
            BorderStyle=BorderStyle.None,Text=text.Replace("\r\n","\n").Replace("\n","\r\n")};
        editor.TextChanged+=delegate{dirty=true;};
        page.Controls.Add(editor);tabs.TabPages.Add(page);tabs.SelectedTab=page;
    }
    void LoadFiles(Dictionary<string,string> files){
        foreach(var page in tabs.TabPages.Cast<TabPage>().ToArray())page.Dispose();
        foreach(var row in files)NewFile(row.Key,row.Value);
        dirty=false;
    }
    bool Discard(){return !dirty||MessageBox.Show(this,T("Discard unsaved edits?","저장하지 않은 편집 내용을 버릴까요?"),"ShareS",MessageBoxButtons.YesNo)==DialogResult.Yes;}
    Dictionary<string,string> Files(){
        return tabs.TabPages.Cast<TabPage>().ToDictionary(x=>x.Text,x=>x.Controls[0].Text);
    }
    void Open(){
        using(var d=new OpenFileDialog{Multiselect=true,Filter="C# files|*.cs"}){
            if(d.ShowDialog(this)!=DialogResult.OK||!Discard())return;
            if(d.FileNames.Length>80||d.FileNames.Any(f=>new FileInfo(f).Length>1048576))throw new Exception("Choose up to 80 files, 1 MiB each.");
            var files=d.FileNames.ToDictionary(f=>Path.GetFileName(f),f=>File.ReadAllText(f),StringComparer.OrdinalIgnoreCase);
            LoadFiles(files);
        }
    }
    void Save(){
        using(var d=new FolderBrowserDialog{Description=T("Create a new project folder here","이 위치에 새 프로젝트 폴더를 만듭니다")}){
            if(d.ShowDialog(this)!=DialogResult.OK)return;
            var root=Path.Combine(d.SelectedPath,"Studio-"+Guid.NewGuid().ToString("N").Substring(0,8));
            Directory.CreateDirectory(root);
            foreach(var row in Files())using(var w=new StreamWriter(new FileStream(Path.Combine(root,row.Key),FileMode.CreateNew),new UTF8Encoding(true)))w.Write(row.Value);
            dirty=false;Log(root);
        }
    }
    async void Work(bool trial,bool launch){
        if(busy)return;
        if(trial&&!Discard())return;
        var files=Files();
        var kind=new[]{"winexe","exe","library"}[target.SelectedIndex];
        if(launch&&!trial&&kind!="library"&&MessageBox.Show(this,T("Run these local sources with your user privileges? Only run code you trust.","현재 소스를 내 Windows 계정 권한으로 실행합니다. 신뢰하는 코드인가요?"),"ShareS",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        busy=true;tabs.Enabled=bar.Enabled=false;output.Clear();
        status.Text="ShareS   /   Building ...";
        try{
            if(trial){receipt.Visible=false;LoadFiles(Builder.Sample(true));target.SelectedIndex=0;}
            string exe=await Task.Run(()=>trial?Builder.Trial(Log):Builder.Build(files,kind,Log));
            status.Text=trial?"FrameMint     /     3 → 16 of 16     ·     Windows verified":"ShareS   /   Build complete";
            if(trial)receipt.Visible=true;
            if(launch&&(trial||kind!="library"))Builder.Launch(exe);
        }catch(Exception e){Log(e.Message);status.Text=T("Stopped. Check the output below.","중단됨 · 아래 출력 내용을 확인하세요.");}
        finally{tabs.Enabled=bar.Enabled=true;busy=false;}
    }
    void Report(){
        if(!receipt.Visible)return;
        using(var d=new SaveFileDialog{Filter="Test result|*.txt",FileName="FrameMint-check.txt",OverwritePrompt=true}){
            if(d.ShowDialog(this)!=DialogResult.OK)return;
            File.WriteAllText(d.FileName,"FrameMint v2.5 | Windows | 3/16 -> 16/16 | PNG 1920x1164",new UTF8Encoding(false));
            Log(T("Saved the sample result. No source, user files or device names included.","예제 검사 결과만 저장했습니다. 코드, 개인 파일, 기기 이름은 포함되지 않습니다."));
        }
    }
    public Studio(){
        Text="ShareS Windows Studio   /   2.5 preview";StartPosition=FormStartPosition.CenterScreen;BackColor=Color.FromArgb(19,28,40);
        ForeColor=Color.White;Font=new Font("Segoe UI",10);ClientSize=new Size(1160,718);MinimumSize=new Size(760,500);
        AutoScaleMode=AutoScaleMode.Dpi;
        status.Text="ShareS   /   Windows Studio     ·     C#    •    .NET Framework";
        status.ForeColor=accent;
        Add(T("Test FrameMint","Windows 검증 시작"),()=>Work(true,true),true);
        receipt=Add(T("Save check","결과 저장"),Report,true);receipt.Visible=false;
        Add(T("New","새로 만들기"),delegate{if(Discard())LoadFiles(new Dictionary<string,string>{{"Program.cs","using System;\r\nusing System.Windows.Forms;\r\nclass Program {\r\n    [STAThread] static void Main(){\r\n        Application.Run(new Form { Text = \"Hello from ShareS\" });\r\n    }\r\n}"}});},false);
        Add(T("Open .cs","열기 .cs"),Open,false);
        Add(T("+ File","+ 파일"),delegate{NewFile("Source"+(tabs.TabCount+1)+".cs","");dirty=true;},false);
        Add(T("Save copy","사본 저장"),Save,false);
        target.Items.AddRange(new object[]{"Windows","Console","DLL"});target.SelectedIndex=0;bar.Controls.Add(target);
        Add(T("Build","빌드"),()=>Work(false,false),false);
        Add(T("Build + run","빌드 및 실행"),()=>Work(false,true),false);
        Controls.Add(tabs);Controls.Add(output);Controls.Add(bar);Controls.Add(status);
        LoadFiles(Builder.Sample(true));
        Log(T("Test FrameMint builds and runs two embedded versions. It replaces the editor contents.","Windows 검증 시작을 누르면 내장된 두 버전을 빌드·검사하고 편집기를 예제로 바꿉니다."));
        Log(T("Open your own .cs files to edit local copies. No remote commands or automatic uploads.","직접 선택한 C# 파일의 사본을 편집합니다. 원격 명령이나 자동 업로드는 없습니다."));
        Log(T("Builds are kept in ","빌드 보관 위치  ")+Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","Studio","Builds"));
        FormClosing+=delegate(object o,FormClosingEventArgs e){e.Cancel=busy||!Discard();};
    }
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();
        if(args.Length==1&&args[0]=="--self-test"){
            try{
                using(var studio=new Studio()){
                    studio.Show();studio.Refresh();
                    if(studio.Files().Count!=2)throw new Exception("Editor tabs");
                    studio.LoadFiles(new Dictionary<string,string>{{"A.cs","class A { public int Value = B.Amount; }"},{"B.cs","class B { public const int Amount = 7; }"}});
                    if(studio.Files().Count!=2)throw new Exception("Reload");
                    Builder.Build(studio.Files(),"library",Console.WriteLine);
                    studio.LoadFiles(new Dictionary<string,string>{{"Program.cs","class Program { static void Main(){ System.Console.WriteLine(123); } }"}});
                    Builder.Build(studio.Files(),"exe",Console.WriteLine);
                    studio.LoadFiles(new Dictionary<string,string>{{"Error.cs","class Oops { static int Wrong() { return ; } }"}});
                    bool rejected=false;
                    try{Builder.Build(studio.Files(),"library",Console.WriteLine);}catch(Exception e){rejected=e.Message.StartsWith("Build failed");}
                    if(!rejected)throw new Exception("Compiler diagnostics");
                    studio.Close();
                }
                Builder.Trial(Console.WriteLine);return 0;
            }catch(Exception e){Console.Error.WriteLine(e);return 1;}
        }
        if(args.Length!=0)return 2;
        Application.Run(new Studio());return 0;
    }
}
