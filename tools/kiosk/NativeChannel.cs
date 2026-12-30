// Ciao only. The operating system owns package verification, installation and restart.
using System;
using System.IO;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Windows.ApplicationModel;
using Windows.Management.Deployment;

sealed class NativeChannel {
    readonly Timer clock=new Timer{Interval=90000};
    readonly DateTime opened=DateTime.UtcNow;
    CoreWebView2 browser;
    WebView2 control;
    string report;
    bool checking,ready,maintenance,ack;
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]
    static extern int RegisterApplicationRestart(string args,uint flags);
    [DllImport("kernel32.dll")]
    static extern int UnregisterApplicationRestart();
    public void Bind(CoreWebView2 core,WebView2 view,bool testing){
        browser=core;control=view;view.Enabled=false;
        var file=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"www",Assembly.GetExecutingAssembly().GetName().Version.ToString(),"price.js");
        if(HashFile(file)!=BuildInfo.ScriptHash)throw new InvalidDataException("Kiosk asset mismatch");
        if(testing)return;
        view.Disposed+=delegate{clock.Dispose();};
        clock.Tick+=async delegate{await Tick();};
    }
    static string HashFile(string path){
        using(var sha=SHA256.Create())
        using(var file=File.OpenRead(path))
            return BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").ToLowerInvariant();
    }
    public async Task<bool> Diagnose(CoreWebView2 c,bool testing){
        string values=await c.ExecuteScriptAsync("[[3,500,250],[1,700,900],[2,450,0],[0,650,125],[1,360,360],[5,120,5],[0,0,0],[12,499,60]].map(x=>quote(...x))");
        if(values==null||!System.Text.RegularExpressions.Regex.IsMatch(values,@"^\[-?\d{1,8}(,-?\d{1,8}){7}\]$"))throw new InvalidDataException();
        int[,] samples={{3,500,250},{1,700,900},{2,450,0},{0,650,125},{1,360,360},{5,120,5},{0,0,0},{12,499,60}};
        int[] native=new int[8];
        for(int i=0;i<8;i++)native[i]=BuildInfo.Quote(samples[i,0],samples[i,1],samples[i,2]);
        if("["+string.Join(",",native)+"]"!=values)throw new InvalidDataException("Native and UI values differ");
        bool ok=values=="[1250,0,900,0,0,595,0,5928]";
        report="{\"version\":\""+Assembly.GetExecutingAssembly().GetName().Version+"\",\"exe\":\""+HashFile(Assembly.GetExecutingAssembly().Location)+"\",\"values\":"+values+"}";
        if(testing){
            using(var f=new FileStream("native-check.json",FileMode.CreateNew,FileAccess.Write))
            using(var w=new StreamWriter(f,new UTF8Encoding(false)))w.Write(report);
        }else if(!ok){
            maintenance=true;
            control.Visible=false;
            StartChecks();
        }
        return ok;
    }
    public void Ready(){ready=true;control.Enabled=true;StartChecks();}
    void StartChecks(){
        clock.Start();
        ReportOnce();
    }
    async void ReportOnce(){
        try{
            if(ack||report==null||BuildInfo.Feed.Length==0)return;
            // The first installation can provision a report-only credential. Never include it in a package.
            var credential=Environment.GetEnvironmentVariable("CIAO_RECEIPT_TOKEN");
            if(credential==null||!System.Text.RegularExpressions.Regex.IsMatch(credential,@"\A[a-f0-9]{64}\z"))return;
            using(var h=new HttpClientHandler{AllowAutoRedirect=false})
            using(var client=new HttpClient(h){Timeout=TimeSpan.FromSeconds(10)}){
                client.DefaultRequestHeaders.Authorization=new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer",credential);
                using(var response=await client.PostAsync(new Uri(new Uri(BuildInfo.Feed),"health"),new StringContent(report,Encoding.UTF8,"application/json")))
                    ack=response.StatusCode==System.Net.HttpStatusCode.NoContent;
            }
        }catch(HttpRequestException){}catch(TaskCanceledException){}catch(Exception){ack=false;}
    }
    async Task Tick(){
        if(checking||control.IsDisposed||BuildInfo.Feed.Length==0)return;
        checking=true;
        bool registered=false;
        try{
            ReportOnce();
            if((DateTime.UtcNow-opened).TotalSeconds<75)return;
            var manager=new PackageManager();
            var current=manager.FindPackageForUser("",Package.Current.Id.FullName);
            if(current==null||current.Id.Name!="ShareS.CiaoKiosk"||current.GetAppInstallerInfo()==null||
               current.GetAppInstallerInfo().Uri.AbsoluteUri!=BuildInfo.Feed)return;
            var status=await current.CheckUpdateAvailabilityAsync();
            if(status.Availability!=PackageUpdateAvailability.Available&&status.Availability!=PackageUpdateAvailability.Required)return;
            if(control.IsDisposed)return;
            // Freeze only the kiosk surface while confirming that there is no active customer.
            control.Enabled=false;
            if(!maintenance && (!ready||await browser.ExecuteScriptAsync("window.ciaoIdle()")!="true"))return;
            if(RegisterApplicationRestart(null,1|2|8)!=0)return;
            registered=true;
            await manager.AddPackageByAppInstallerFileAsync(new Uri(BuildInfo.Feed),AddPackageByAppInstallerOptions.ForceTargetAppShutdown,null);
        }catch(Exception){
            // A missing association, offline feed or failed package check keeps the current version.
        }finally{
            if(registered)UnregisterApplicationRestart();
            if(ready&&!control.IsDisposed)control.Enabled=true;
            checking=false;
        }
    }
}
