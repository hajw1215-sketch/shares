using System;
using System.IO;
using System.Net;
using System.Drawing;
using System.Reflection;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Text.RegularExpressions;
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyProduct("ShareS Inbox Setup")]
[assembly: AssemblyTitle("ShareS Inbox Setup")]

internal static class InboxInstall {
    public static string Reference(string path){
        Match m=Regex.Match(Path.GetFileName(path),@"\AShareS-Inbox-Setup-([a-f0-9]{32})(?: \(\d+\))?\.exe\z",RegexOptions.IgnoreCase);
        if(!m.Success)throw new InvalidDataException();
        return m.Groups[1].Value.ToLowerInvariant();
    }
    public static async Task<string> Run(string host,string reference,string folder,string menu,string startup,
        bool automatic,Action<string,string> show,CancellationToken ct,Action<string> stage=null){
        if(stage==null)stage=delegate(string name){};
        stage("PROFILE");
        var reg=new Registration(folder);
        if(reg.Exists)throw new InvalidOperationException("registered");
        string app=Path.Combine(folder,"ShareS-Inbox.exe");
        string item=Path.Combine(menu,"ShareS Inbox.lnk");
        string link=Path.Combine(startup,"ShareS Inbox.lnk");
        stage("MENU");
        Shortcuts.CheckShortcut(item,app);
        stage("STARTUP");
        string previous=automatic?Shortcuts.PriorInbox(link,app):app;
        stage("CONNECT");
        using(var api=new InboxClient(host)){
            var begin=await api.Post(new {action="setupStart",@ref=reference,startup=automatic},null,ct);
            stage("RESPONSE");
            string wait=begin.Key("wait"),tag=begin.S("tag");
            if(!Regex.IsMatch(tag,@"\A[A-F0-9]{8}\z"))throw new InvalidDataException();
            show(begin.S("label")+"  /  "+begin.S("owner"),tag);
            stage("APPROVAL");
            string key;
            while(true){
                await Task.Delay(1700,ct);
                var reply=await api.Post(new {action="setupPoll"},wait,ct);
                if(reply.B("pending"))continue;
                key=reply.Key("credential");
                break;
            }
            // The only executable installed is the bundled receiver. No code comes from the pairing response.
            stage("INSTALL");
            Directory.CreateDirectory(folder);
            if((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)throw new IOException();
            string tmp=Path.Combine(folder,Guid.NewGuid().ToString("N")+".tmp");
            try{
                using(var src=Assembly.GetExecutingAssembly().GetManifestResourceStream("receiver"))
                using(var f=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None))src.CopyTo(f);
                if(File.Exists(app))File.Replace(tmp,app,null);
                else File.Move(tmp,app);
                stage("SAVE");
                reg.Save(host,key);
                stage("MENU-LINK");
                Shortcuts.Shortcut(item,app,"");
                stage("STARTUP-LINK");
                if(automatic){
                    if(Shortcuts.PriorInbox(link,app)!=previous)throw new InvalidOperationException("startup-conflict");
                    Shortcuts.Shortcut(link,app,"--startup",previous);
                }
                return app;
            }finally{if(File.Exists(tmp))File.Delete(tmp);}
        }
    }
}

#if INBOX_SETUP
internal sealed class SetupInbox : Form {
    static readonly Color Green=Color.FromArgb(0,104,88);
    readonly Label info=new Label(),mark=new Label(),step=new Label();
    readonly Button install=new Button();
    readonly CheckBox auto=new CheckBox();
    readonly string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","Inbox");
    readonly CancellationTokenSource stop=new CancellationTokenSource(1900000);
    readonly string host,reference;
    static string L(string ko,string en){return System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName=="ko"?ko:en;}
    void Add(Control c,string text,int y,int h){
        c.Text=text;c.SetBounds(28,y,488,h);Controls.Add(c);
    }
    static string Failure(string phase,Exception e){
        string detail=e.GetType().Name;
        for(Exception cause=e;cause!=null;cause=cause.InnerException){
            if(cause is WebException)detail=((WebException)cause).Status.ToString();
            if(cause is InboxHttpError)detail="HTTP "+((InboxHttpError)cause).Status;
        }
        string prefix="["+phase+" / "+detail+"]\r\n";
        if(e.Message=="registered")return L("이미 등록된 앱이 있습니다. 시작 메뉴의 ShareS Inbox를 여세요.","Already registered. Open ShareS Inbox in Start.");
        if(e is Refused)return prefix+L("요청이 만료되었거나 거절됐습니다. 같은 브라우저에서 다시 받으세요.","Request expired or declined. Download again in the same tab.");
        switch(phase){
            case "STARTUP":return prefix+L("기존 시작 항목을 유지했습니다. 자동 실행 체크를 풀고 다시 시도하거나 이전 앱에서 자동 실행을 해제하세요.","Existing startup item preserved. Uncheck startup or disable it in the previous app.");
            case "MENU":return prefix+L("시작 메뉴에 동일한 이름의 바로가기가 있거나 읽을 수 없습니다.","Check for a conflicting or unreadable Start menu shortcut.");
            case "CONNECT":case "RESPONSE":case "APPROVAL":
                return prefix+L("메인 PC 연결을 확인하세요. 보안 경고를 우회하지 마세요.","Check the host connection. Do not bypass security warnings.");
            case "MENU-LINK":case "STARTUP-LINK":case "LAUNCH":
                return prefix+L("앱은 등록됐지만 바로가기 설정 또는 실행이 중지됐습니다. 보안 경고를 확인하세요.","Registered, but shortcut setup or launch failed. Check Windows notifications.");
            default:return prefix+L("저장 또는 설치가 중지됐습니다. 보안 설정을 바꾸지 마세요.","Installation or storage failed. Do not change security settings.");
        }
    }
    async void ShowTlsError(){
        step.Text=L("HTTPS 인증서 검증 실패","Server certificate validation failed");
        info.Text=L("Windows에서 거절한 사유를 확인하는 중…","Checking the Windows trust result…");
        string why=await Task.Run(()=>InboxTls.Diagnose(host));
        if(IsDisposed)return;
        info.Height=124;
        string advice=why.Contains("NotTimeValid")?
            L("PC 날짜와 시간대를 확인하세요.","Check the Windows date and time zone."):
            L("인증서 경고를 우회하지 마세요. 관리 PC라면 IT 담당자에게 이 상태를 알려 주세요.","Do not bypass warnings. On managed PCs, share this status with IT.");
        info.Text="[TLS / "+why+"]\r\n"+DateTimeOffset.Now.ToString("yyyy-MM-dd HH:mm zzz")+"\r\n"+advice;
    }
    SetupInbox(string url,string id){
        host=url;reference=id;
        Font=new Font("Malgun Gothic",10);ForeColor=Color.FromArgb(21,54,51);BackColor=Color.White;
        Text="ShareS Inbox   /   Windows   ·   2.0.0.0";StartPosition=FormStartPosition.CenterScreen;
        ClientSize=new Size(544,426);FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;
        var title=new Label();Add(title,"ShareS   /   INBOX",22,42);title.Font=new Font(Font.FontFamily,18,FontStyle.Bold);title.ForeColor=Green;
        Add(step,L("이 PC에서 메인 PC의 글과 그림을 받습니다.","Receive text and artwork from your host."),78,35);
        Add(new Label(),host,113,38);
        Add(info,folder+"\r\n"+L("현재 계정에 설치합니다. 자동 실행 선택 시 이전 휴대용 앱의 시작 항목을 새 앱으로 변경합니다.","Installs for this user. Startup replaces the verified portable Inbox shortcut."),160,80);
        Add(mark,"",237,48);mark.Font=new Font("Consolas",21,FontStyle.Bold);mark.ForeColor=Green;
        Add(auto,L("Windows 로그인 시 앱 자동 실행","Start Inbox when I sign in to Windows"),292,36);auto.Checked=true;
        Add(install,L("설치","Install"),348,48);install.BackColor=Green;install.ForeColor=Color.White;install.FlatStyle=FlatStyle.Flat;
        install.Click+=async delegate{
            install.Enabled=auto.Enabled=false;
            install.Text=L("브라우저에서 승인 대기 중…","Waiting for browser approval…");
            string phase="PROFILE";
            try{
                string exe=await InboxInstall.Run(host,reference,folder,Environment.GetFolderPath(Environment.SpecialFolder.Programs),
                    Environment.GetFolderPath(Environment.SpecialFolder.Startup),auto.Checked,delegate(string who,string tag){
                    step.Text=who;mark.Text=tag;
                    info.Text=L("설치 파일을 받은 브라우저로 돌아가 아래 표시가 같으면 ‘이 PC 앱 연결 승인’을 누르세요. 입력할 숫자는 없습니다.","Return to the download tab. If the mark matches, click Approve this PC. No code entry is needed.");
                },stop.Token,delegate(string state){phase=state;});
                if(IsDisposed)return;
                phase="LAUNCH";
                Process.Start(new ProcessStartInfo(exe){UseShellExecute=true,WorkingDirectory=folder});
                Close();
            }catch(Exception ex){
                if(IsDisposed)return;
                mark.Text="";
                install.Text=L("설치 중지 · 창을 닫으세요","Stopped · Close this window");
                if(InboxTls.Rejected(ex)){
                    ShowTlsError();
                    return;
                }
                info.Text=Failure(phase,ex);
                if(phase=="STARTUP"||phase=="MENU"||phase=="CONNECT"){
                    install.Text=L("다시 시도","Retry");
                    install.Enabled=auto.Enabled=true;
                }
            }
        };
        FormClosed+=delegate{stop.Cancel();};
    }
    [STAThread]
    static int Main(){
        Application.EnableVisualStyles();ServicePointManager.SecurityProtocol=SecurityProtocolType.SystemDefault;
        try{
            string url;
            using(var input=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("origin")))url=Fields.Origin(input.ReadToEnd());
            if(!url.StartsWith("https://"))throw new InvalidDataException();
            string id=InboxInstall.Reference(Application.ExecutablePath);
            bool first;
            using(var mutex=new Mutex(true,@"Local\ShareS-Inbox-190",out first)){
                if(!first){MessageBox.Show(L("실행 중인 ShareS Inbox와 설치 창을 닫고 다시 시도하세요.","Close the existing ShareS Inbox or setup window first."));return 2;}
                // Release before starting the receiver, which uses this name to enforce a single instance.
                mutex.ReleaseMutex();
            }
            Application.Run(new SetupInbox(url,id));
            return 0;
        }catch{
            MessageBox.Show(L("등록한 브라우저에서 새 설치 파일을 받고 이름을 바꾸지 말고 실행하세요.","Download a new installer from your registered browser and keep its original name."));return 1;
        }
    }
}
#endif
