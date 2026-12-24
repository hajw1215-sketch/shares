// Runs only in an isolated loopback fixture. No Windows startup or real registration is changed.
using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using System.Drawing.Imaging;
using System.Reflection;

internal class InboxProbe {
    class Delivered : Exception{}
    static void Check(bool ok){if(!ok)throw new Exception("Probe failed");}
    static async Task Run(string origin,string dir){
        Check(origin.StartsWith("http://127.0.0.1:"));
        var ct=new CancellationTokenSource(58000).Token;
        var reg=new Registration(dir);
        using(var api=new InboxClient(origin)){
            if(!reg.Exists){
                var n=await api.Post(new {action="new"},null,ct);
                var t=n.Key("ticket");
                Console.WriteLine(n.S("pin"));
                while(true){
                    var status=await api.Post(new {action="status"},t,ct);
                    if(status.R("invite")!=null)break;
                    await Task.Delay(200,ct);
                }
                var row=await api.Post(new {action="accept",ai=true,save=true,automatic=true},t,ct);
                reg.Save(origin,row.Key("credential"));
                Check(reg.Read()[1]==row.Key("credential"));
                var link=Path.Combine(dir,"test-only.lnk");
                var self=Assembly.GetExecutingAssembly().Location;
                Shortcuts.Shortcut(link,self,"--startup");
                Check(Shortcuts.Owned(link,self)&&!Shortcuts.Owned(link,Path.Combine(dir,"other.exe")));
                File.Delete(link);
                await api.Post(new {action="leave"},t,ct);
                return;
            }
            var saved=reg.Read();
            Check(saved[0]==origin);
            var room=await api.Post(new {action="resume",automatic=true},saved[1],ct);
            var ticket=room.Key("ticket");
            await api.Post(new {action="display",enable=true},ticket,ct);
            try{
                await api.Watch(ticket,false,async row=>{
                    Console.Error.WriteLine("stream jobs: "+row.R("work").A("jobs").Length);
                    foreach(var item in row.R("work").A("jobs")){
                        var j=(System.Collections.Generic.Dictionary<string,object>)item;
                        Check(j.S("state")!="failed");
                        if(!j.B("host")||j.S("state")!="done")continue;
                        string id=j.S("id");
                        var result=await api.Post(new {action="result",id},ticket,ct);
                        if(result.S("text")!="")Check(result.S("text").Length>0);
                        else using(var pic=InboxArt.Render(result)){
                            pic.Save(Path.Combine(dir,"sample.png"),ImageFormat.Png);
                            Check(pic.Width==1080&&pic.Height==1350);
                        }
                        await api.Post(new {action="shown",id},ticket,ct);
                        Console.WriteLine("rendered");
                        throw new Delivered();
                    }
                },ct);
                throw new Exception("No delivery");
            }catch(Delivered){}
            Console.ReadLine();
            await api.Post(new {action="forget"},ticket,ct);
            reg.Clear();
        }
    }
    static int Main(string[] args){
        try{Run(args[0],args[1]).GetAwaiter().GetResult();return 0;}
        catch(Exception ex){Console.Error.WriteLine(ex.GetType().Name+" "+ex.StackTrace);return 1;}
    }
}
