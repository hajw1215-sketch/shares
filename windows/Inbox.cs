using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Reflection;
using Row=System.Collections.Generic.Dictionary<string,object>;
[assembly: AssemblyVersion("2.1.0.0")]
[assembly: AssemblyProduct("ShareS Inbox")]
[assembly: AssemblyTitle("ShareS Inbox")]
internal sealed partial class Inbox : Form {
    static readonly Color Green=Color.FromArgb(0,104,88),Ink=Color.FromArgb(21,54,51);
    readonly Registration profile;
    readonly string link;
    readonly Label status=new Label(), code=new Label(), note=new Label(),title=new Label();
    readonly TextBox address=new TextBox(),body=new TextBox();
    readonly PictureBox picture=new PictureBox();
    readonly Button connect=new Button(),forget=new Button(),save=new Button();
    readonly CheckBox automatic=new CheckBox();
    CancellationTokenSource lifetime;
    string credential,ticket,origin,lastJob;
    InboxClient client;
    bool closing,changing,exitRequested;
    NotifyIcon tray;
    void RestoreInbox(){
        Show();WindowState=FormWindowState.Normal;Activate();
    }
    void EnableTray(){
        if(tray!=null)return;
        var menu=new ContextMenuStrip();
        menu.Items.Add(L("ShareS Inbox 열기","Open ShareS Inbox"),null,delegate{RestoreInbox();});
        menu.Items.Add(L("수신 종료","Exit Inbox"),null,delegate{exitRequested=true;Close();});
        tray=new NotifyIcon{Icon=SystemIcons.Application,Text="ShareS Inbox",ContextMenuStrip=menu,Visible=true};
        tray.DoubleClick+=delegate{RestoreInbox();};
        tray.BalloonTipClicked+=delegate{RestoreInbox();};
        note.Text=L("창을 닫아도 트레이에서 글과 그림을 받습니다. 완전히 종료하려면 트레이 아이콘에서 ‘수신 종료’를 선택하세요.","Closing this window keeps Inbox in the tray. Use Exit Inbox in the tray menu to stop receiving.");
        FormClosing+=delegate(object sender,FormClosingEventArgs e){
            if(e.CloseReason==CloseReason.UserClosing&&!exitRequested&&credential!=null&&lifetime!=null){
                e.Cancel=true;Hide();
                tray.ShowBalloonTip(3000,"ShareS Inbox",L("트레이에서 작업을 기다립니다.","Waiting in the system tray."),ToolTipIcon.Info);
            }
        };
        FormClosed+=delegate{tray.Visible=false;tray.Dispose();menu.Dispose();};
    }
    string L(string ko,string en){return System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName=="ko"?ko:en;}
    void Add(Control c,string text,int x,int y,int w,int h){
        c.Text=text;c.SetBounds(x,y,w,h);Controls.Add(c);
        var label=c as Label;
        if(label!=null)label.TextAlign=ContentAlignment.MiddleLeft;
        var button=c as Button;
        if(button!=null){
            button.FlatStyle=FlatStyle.Flat;button.FlatAppearance.BorderSize=0;
            button.BackColor=Color.FromArgb(226,240,235);button.ForeColor=Green;
            button.Cursor=Cursors.Hand;
        }
    }
    Label Caption(string text,int x,int y,int w,int h,float size){
        var t=new Label();Add(t,text,x,y,w,h);t.Font=new Font(Font.FontFamily,size,FontStyle.Bold);return t;
    }
    public Inbox(){
        profile=new Registration(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","Inbox"));
        link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"ShareS Inbox.lnk");
        Text="ShareS Inbox   /   2.1.0";Font=new Font("Malgun Gothic",10);
        BackColor=Color.White;ForeColor=Ink;StartPosition=FormStartPosition.CenterScreen;
        ClientSize=new Size(900,594);MinimumSize=Size;AutoScaleMode=AutoScaleMode.Dpi;
        Caption("ShareS   /   INBOX",25,14,338,44,18).ForeColor=Green;
        Caption(L("메인 PC 주소","Host address"),27,72,337,29,10);
        Add(address,"",28,110,325,31);
        Add(connect,L("앱 등록 코드 받기","Pair this app"),28,154,325,42);
        connect.BackColor=Green;connect.ForeColor=Color.White;
        Add(code,"",28,206,326,53);code.Font=new Font("Consolas",23,FontStyle.Bold);code.ForeColor=Green;
        Add(status,"",28,264,325,85);status.ForeColor=Green;
        Add(automatic,L("Windows 로그인 시 앱 실행","Start this app when I sign in"),28,363,331,40);
        Add(note,L("글과 그림을 받습니다. Codex 보고서는 이 PC에서 승인 후 저장하며 메인 PC에는 상태만 전달합니다.","Receive text and artwork. Review Codex reports before saving locally. Only status goes back."),28,410,325,99);
        Add(forget,L("등록 해제","Unregister"),28,524,150,40);
        Add(save,L("결과 저장","Save result"),201,524,152,40);save.Enabled=false;
        Add(title,L("받은 작업","Incoming work"),389,20,475,36);
        title.Font=new Font(Font.FontFamily,13,FontStyle.Bold);
        Add(picture,"",390,68,480,496);picture.SizeMode=PictureBoxSizeMode.Zoom;picture.BackColor=Color.FromArgb(238,245,241);
        Add(body,"",390,68,480,496);body.Multiline=true;body.ReadOnly=true;body.WordWrap=true;body.ScrollBars=ScrollBars.Vertical;
        body.BorderStyle=BorderStyle.None;body.BackColor=picture.BackColor;body.ForeColor=Ink;body.Font=new Font(Font.FontFamily,12);
        picture.Anchor=body.Anchor=AnchorStyles.Top|AnchorStyles.Bottom|AnchorStyles.Left|AnchorStyles.Right;
        body.BringToFront();body.Text=L("\r\n   메인 PC에서 보낸 결과가 여기에 표시됩니다.","\r\n   Results from your host will appear here.");
        try{
            if(profile.Exists){
                var stored=profile.Read();
                address.Text=stored[0];credential=stored[1];
            }else{
                string hint=Path.Combine(Application.StartupPath,"ShareS-Address.txt");
                if(File.Exists(hint)&&new FileInfo(hint).Length<1024)address.Text=Fields.Origin(File.ReadAllText(hint));
            }
        }catch{status.Text=L("저장 정보를 확인할 수 없습니다. 등록 해제 후 다시 등록하세요.","Unreadable registration. Remove it and pair again.");}
        try{automatic.Checked=Shortcuts.Owned(link,Application.ExecutablePath);}
        catch{automatic.Enabled=false;}
        automatic.CheckedChanged+=delegate{if(!changing)SetStartup(automatic.Checked);};
        connect.Click+=delegate{if(lifetime!=null)Stop();else Begin();};
        forget.Click+=async delegate{await Forget();};
        save.Click+=delegate{SaveResult();};
        FormClosed+=delegate{closing=true;Stop();};
        InitReports();
        Shown+=delegate{
            if(credential!=null){
                string path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","Inbox");
                if(String.Equals(path,Application.StartupPath,StringComparison.OrdinalIgnoreCase))EnableTray();
                Begin();
            }
        };
        Idle();
    }
    void SetStartup(bool enabled){
        try{
            if(enabled){
                if(MessageBox.Show(this,L("이 Windows 사용자의 시작프로그램 폴더에 ShareS Inbox 바로가기를 만들까요? 로그인하면 앱 창이 열립니다.","Add a ShareS Inbox shortcut for this user? The window opens at Windows sign-in.")+"\n\n"+Application.ExecutablePath,Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes)throw new OperationCanceledException();
                Shortcuts.Shortcut(link,Application.ExecutablePath,"--startup");
            }else if(Shortcuts.Owned(link,Application.ExecutablePath))File.Delete(link);
        }catch(Exception ex){
            if(!(ex is OperationCanceledException))MessageBox.Show(this,L("바로가기를 바꿀 수 없습니다. Windows 시작프로그램 설정을 확인하세요.","Could not change the shortcut. Check Windows startup settings."));
        }
        changing=true;
        try{automatic.Checked=Shortcuts.Owned(link,Application.ExecutablePath);}
        catch{automatic.Enabled=false;}
        changing=false;
    }
    void Idle(){
        connect.Text=credential==null?L("앱 등록 코드 받기","Pair this app"):L("다시 연결","Reconnect");
        address.ReadOnly=profile.Exists;forget.Enabled=profile.Exists;
        connect.Enabled=!profile.Exists||credential!=null;
    }
    void ClearResult(){
        RefreshReport(null);lastJob=null;save.Enabled=false;
        var previous=picture.Image;picture.Image=null;if(previous!=null)previous.Dispose();
        body.Clear();body.Visible=false;
        title.Text=L("받은 작업","Incoming work");
    }
    void SaveResult(){
        using(var dialog=new SaveFileDialog()){
            bool png=picture.Image!=null;
            dialog.Filter=png?"PNG|*.png":"Text|*.txt";dialog.FileName=png?"ShareS.png":"ShareS.txt";
            if(dialog.ShowDialog()!=DialogResult.OK)return;
            try{
                if(png)picture.Image.Save(dialog.FileName,ImageFormat.Png);
                else File.WriteAllText(dialog.FileName,body.Text,Encoding.UTF8);
            }catch{MessageBox.Show(this,L("저장할 수 없습니다.","Could not save this file."));}
        }
    }
    async Task Forget(){
        if(MessageBox.Show(this,L("이 앱의 등록과 자동 시작을 해제할까요? 연결이 끊어진 경우 PMK에서도 앱 등록을 지워 주세요.","Remove this registration and sign-in shortcut? When offline, remove it on the host as well."),Text,MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
        forget.Enabled=connect.Enabled=false;
        bool remote=false;
        try{
            if(ticket!=null){await client.Post(new {action="forget"},ticket,CancellationToken.None);remote=true;}
        }catch{}
        if(closing)return;
        Stop();
        if(automatic.Checked)automatic.Checked=false;
        try{profile.Clear();credential=null;Idle();
            status.Text=remote?L("등록 해제 완료","Unregistered"):L("로컬 키를 지웠습니다. PMK에서도 등록을 지워 주세요.","Local key removed. Remove this app on the host too.");
        }catch{status.Text=L("등록 파일 삭제 실패","Could not remove registration");}
    }
    async void Stop(){
        var c=lifetime;var api=client;var t=ticket;
        lifetime=null;ticket=null;client=null;
        if(c!=null)c.Cancel();
        if(!closing){code.Text="";ClearResult();Idle();status.Text=L("연결이 중지됐습니다.","Disconnected");}
        if(api!=null){
            try{if(t!=null)await api.Post(new {action="leave"},t,CancellationToken.None);}catch{}
            api.Dispose();
        }
        if(c!=null)c.Dispose();
    }
    async void Begin(){
        if(lifetime!=null)return;
        try{origin=Fields.Origin(address.Text);client=new InboxClient(origin);}
        catch{status.Text=L("신뢰하는 메인 PC의 HTTPS 주소를 입력하세요.","Enter your trusted host HTTPS address.");return;}
        var token=lifetime=new CancellationTokenSource();var ct=token.Token;
        connect.Text=L("연결 중지","Stop receiving");address.ReadOnly=true;
        string failure=L("연결할 수 없습니다. 주소와 등록을 확인하세요.","Connection unavailable. Verify the address and registration.");
        try{
            status.Text=L("메인 PC에 연결 중","Connecting to host");
            if(credential==null)await Pair(ct);
            await Receive(ct);
        }catch(OperationCanceledException){}
        catch(System.Security.Authentication.AuthenticationException){failure=L("HTTPS 인증서 확인 실패 · 연결 중지","TLS certificate check failed. Connection stopped.");}
        catch(Refused){failure=L("등록이 만료 또는 해제되었습니다. PMK에서 확인하세요.","Registration expired or revoked. Check the host.");}
        catch(Exception){ }
        if(token==lifetime&&!closing){Stop();status.Text=failure;}
    }
    async Task Pair(CancellationToken ct){
        var hello=await client.Post(new {action="new"},null,ct);ct.ThrowIfCancellationRequested();
        ticket=hello.Key("ticket");
        string pin=hello.S("pin");
        if(!System.Text.RegularExpressions.Regex.IsMatch(pin,@"^[0-9]{6}$"))throw new InvalidDataException();
        code.Text=pin;
        status.Text=L("PMK에서 위 코드를 입력하고 ‘기기 등록’과 ‘AI 작업 허용’을 선택하세요. (5분)","Enter this code on the host. Select Remember device and Allow AI tasks. (5 min)");
        while(true){
            await Task.Delay(1600,ct);
            var current=await client.Post(new {action="status"},ticket,ct);
            ct.ThrowIfCancellationRequested();
            Row inv=current.R("invite");
            if(inv==null)continue;
            if(!inv.B("ai")||!inv.B("save")||current.B("quick")){
                MessageBox.Show(this,L("기기 등록과 AI 작업 허용이 모두 필요합니다.","Ask the host to enable registration and AI."));throw new Refused();
            }
            code.Text="";
            var question=origin+"\n\n"+inv.S("owner")+"   /   "+inv.S("label")+"\n\n"+
                L("이 메인 PC에 앱을 등록할까요? 다음 실행부터 자동 연결되고 이 계정에서 보낸 글과 그림이 표시됩니다. Windows 자동 시작은 별도로 설정합니다.","Pair with this host? The app will reconnect on launch and display text and artwork from this account. Windows startup is optional.");
            if(MessageBox.Show(this,question,Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)throw new OperationCanceledException();
            ct.ThrowIfCancellationRequested();
            var reply=await client.Post(new {action="accept",ai=true,save=true,automatic=true},ticket,ct);
            ct.ThrowIfCancellationRequested();
            string key=reply.Key("credential");
            bool stored=false;
            try{profile.Save(origin,key);stored=true;}
            catch(IOException){}
            catch(UnauthorizedAccessException){}
            catch(System.Security.Cryptography.CryptographicException){}
            if(!stored){await client.Post(new {action="forget"},ticket,ct);throw new IOException();}
            credential=key;forget.Enabled=true;
            return;
        }
    }
    async Task Receive(CancellationToken ct){
        int delay=1500;
        while(true){
            ct.ThrowIfCancellationRequested();
            try{
                if(ticket==null){
                    var row=await client.Post(new {action="resume",automatic=true},credential,ct);
                    ct.ThrowIfCancellationRequested();
                    if(row.S("state")=="manual")throw new Refused();
                    if(row.S("state")!=""){
                        status.Text=row.S("state")=="paused"?L("메인 PC에서 일시 중지됨","Paused by host"):L("이전 연결이 종료되기를 기다립니다.","Waiting for the previous session");
                        await client.Watch(credential,true,delegate(Row state){return Task.FromResult(0);},ct);
                        continue;
                    }
                    ticket=row.Key("ticket");
                }
                var data=await client.Post(new {action="status"},ticket,ct);
                ct.ThrowIfCancellationRequested();
                if(data.R("work")!=null&&!data.R("work").B("display"))
                    await client.Post(new {action="display",enable=true},ticket,ct);
                ct.ThrowIfCancellationRequested();
                await client.Watch(ticket,false,async row=>{
                    ct.ThrowIfCancellationRequested();delay=1500;
                    await Deliver(row,ct);
                },ct);
            }catch(OperationCanceledException){if(ct.IsCancellationRequested)throw;}
            catch(Refused){
                ct.ThrowIfCancellationRequested();
                if(ticket==null)throw;
                ticket=null;ClearResult();
            }catch(Exception ex){
                if(ct.IsCancellationRequested)return;
                if(InboxTls.Rejected(ex))throw new System.Security.Authentication.AuthenticationException();
            }
            ct.ThrowIfCancellationRequested();
            status.Text=L("연결 복구 중…","Reconnecting…");
            await Task.Delay(delay,ct);delay=Math.Min(delay*2,30000);
        }
    }
    async Task Deliver(Row row,CancellationToken ct){
        var d=row.R("device");var work=row.R("work");
        if(!d.B("registered"))throw new Refused();
        code.Text=d.S("label");RefreshReport(row.R("report"));
        if(work==null){ClearResult();status.Text=L("AI 사용이 중지되었습니다.","AI disabled on host");return;}
        if(!work.B("display")){
            await client.Post(new {action="display",enable=true},ticket,ct);return;
        }
        status.Text=L("연결됨  ·  AI 작업 수신 대기","Connected  ·  Waiting for host");
        var jobs=work.A("jobs");
        for(int i=jobs.Length-1;i>=0;i--){
            Row job=jobs[i] as Row;
            if(!job.B("host"))continue;
            if(job.S("state")=="running"||job.S("state")=="queued"){
                status.Text=L("메인 PC에서 AI 작업 중","Host is working");continue;
            }
            if(job.S("state")!="done"||job.B("shown"))continue;
            string id=job.S("id");
            if(id!=lastJob){
                var result=await client.Post(new {action="result",id},ticket,ct);
                ct.ThrowIfCancellationRequested();
                ClearResult();
                if(result.S("text")!=""){body.Text=result.S("text");body.Visible=true;body.BringToFront();}
                else picture.Image=InboxArt.Render(result);
                title.Text=job.S("mode")+"    /    "+DateTime.Now.ToString("HH:mm:ss");
                lastJob=id;save.Enabled=true;
                if(tray!=null&&(!Visible||WindowState==FormWindowState.Minimized)){
                    RestoreInbox();
                    tray.ShowBalloonTip(4000,"ShareS Inbox",L("새 작업 도착","New result"),ToolTipIcon.Info);
                }
            }
            if(!Visible||WindowState==FormWindowState.Minimized){status.Text=L("작업 도착 · 창을 열어 확인하세요.","Result ready. Restore this window.");return;}
            Refresh();
            await client.Post(new {action="shown",id},ticket,ct);
            ct.ThrowIfCancellationRequested();
            status.Text=L("작업 수신 완료","Received");
        }
    }
    [STAThread]
    static int Main(string[] args){
        ServicePointManager.SecurityProtocol=SecurityProtocolType.SystemDefault;
        Application.EnableVisualStyles();
        bool first;
        using(var mutex=new Mutex(true,@"Local\ShareS-Inbox-190",out first)){
            if(!first){MessageBox.Show("ShareS Inbox is already running.");return 0;}
            using(var form=new Inbox()){
                if(args.Length>0&&(args.Length!=1||args[0]!="--startup"||!form.automatic.Checked))return 2;
                Application.Run(form);
            }
        }
        return 0;
    }
}
