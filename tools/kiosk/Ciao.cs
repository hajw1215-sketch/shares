using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Reflection;
using System.Threading.Tasks;

[assembly: AssemblyTitle("Ciao! Gelato · ShareS Kiosk")]
#if !NATIVE_CHANNEL
[assembly: AssemblyVersion("2.5.0.0")]
#endif

sealed class Ciao : Form {
#if NATIVE_CHANNEL
    readonly NativeChannel updates=new NativeChannel();
    static readonly string Offline="https://ciao-native.example/"+Assembly.GetExecutingAssembly().GetName().Version+"/index.html";
    static readonly string KioskUrl=Offline;
#else
    const string KioskUrl="https://hajw1215-sketch.github.io/shares/ciao/";
    const string Offline="https://offline.example/index.html";
#endif
    readonly WebView2 view=new WebView2{Dock=DockStyle.Fill};
    readonly Label banner=new Label{Height=36,Dock=DockStyle.Top,Visible=false,BackColor=Color.LemonChiffon,TextAlign=ContentAlignment.MiddleCenter};
    readonly Timer timer=new Timer{Interval=25000};
    readonly bool check;
    bool local,finished;
    int code=1;
    public Ciao(bool test,bool offline){
        check=test;
#if NATIVE_CHANNEL
        local=true;
#else
        local=offline;
#endif
        Text="Ciao! Gelato   /   ShareS";
        ClientSize=new Size(1280,800);MinimumSize=new Size(390,540);
        StartPosition=FormStartPosition.CenterScreen;
        WindowState=FormWindowState.Maximized;
        Controls.Add(view);Controls.Add(banner);
        Shown+=Start;
        timer.Tick+=delegate{timer.Stop();Fallback();};
        FormClosed+=delegate{timer.Dispose();};
    }
    void Fallback(){
        if(finished)return;
        if(local||view.CoreWebView2==null||check){
            finished=true;timer.Stop();
            if(!check)MessageBox.Show(this,"Ciao! could not open. Check your Edge WebView2 runtime and application files.");
            Close();return;
        }
        local=true;banner.Visible=true;
        banner.Text="Offline demo  /  Separate local queue  ·  오프라인 체험 전용 대기 목록";
        view.CoreWebView2.Navigate(Offline);timer.Start();
    }
    async void Start(object sender,EventArgs args){
        try{
            timer.Start();
            string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShareS","Ciao",check?"Test":"Store");
#if NATIVE_CHANNEL
            profile=Path.Combine(profile,"Native");
#endif
            var env=await CoreWebView2Environment.CreateAsync(null,profile);
            await view.EnsureCoreWebView2Async(env);
            var core=view.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(new Uri(Offline).Host,Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"www"),CoreWebView2HostResourceAccessKind.Deny);
#if NATIVE_CHANNEL
            updates.Bind(core,view,check);
#endif
            core.NavigationStarting+=delegate(object s,CoreWebView2NavigationStartingEventArgs e){
                if(e.Uri!=KioskUrl&&e.Uri!=Offline)e.Cancel=true;
            };
            core.NewWindowRequested+=delegate(object s,CoreWebView2NewWindowRequestedEventArgs e){e.Handled=true;};
            core.PermissionRequested+=delegate(object s,CoreWebView2PermissionRequestedEventArgs e){e.State=CoreWebView2PermissionState.Deny;};
            core.NavigationCompleted+=Loaded;
            core.Navigate(local?Offline:KioskUrl);
        }catch{if(!finished){local=true;Fallback();}}
    }
    async void Loaded(object sender,CoreWebView2NavigationCompletedEventArgs args){
        if(finished)return;
        try{
            if(!args.IsSuccess){Fallback();return;}
            var c=view.CoreWebView2;
#if NATIVE_CHANNEL
            bool healthy=await updates.Diagnose(c,check);
            if(!healthy){
                timer.Stop();finished=true;code=11;
                if(check)Close();
                else {banner.Text="Ciao   /   Maintenance · 주문 일시 중지";banner.Visible=true;}
                return;
            }
#endif
            var ok=await c.ExecuteScriptAsync("document.querySelectorAll('.product').length===6 && quote(3,500,250)===1250 && quote(1,700,900)===0");
            if(ok!="true"){Fallback();return;}
            if(check){
                var answer=await c.ExecuteScriptAsync(@"(()=>{
                  const tap=s=>document.querySelector(s).click();
                  tap('.product');tap('[data-op=add]');tap('#coupon');
                  const total=document.querySelector('#amount').textContent.includes('4,500');
                  tap('#checkout');tap('[data-op=confirm]');
                  return total && !!document.querySelector('.ticket');
                })()");
                if(answer!="true"){Fallback();return;}
            }
#if NATIVE_CHANNEL
            if(!check)updates.Ready();
#endif
            finished=true;timer.Stop();code=0;
            if(check)Close();
        }catch{Fallback();}
    }
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();
#if NATIVE_CHANNEL
        bool test=args.Length==1&&args[0]=="--self-test";
#else
        bool test=args.Length==1&&(args[0]=="--self-test"||args[0]=="--check-site");
#endif
        if(args.Length>0&&!test)return 2;
        using(var app=new Ciao(test,test&&args[0]=="--self-test")){
            Application.Run(app);
            return app.code;
        }
    }
}
