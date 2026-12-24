using System;
using System.IO;
using System.Threading;
using System.Reflection;

internal static class InstallProbe {
    static int Main(string[] args){
        try{
            string host=Fields.Origin(args[0]);
            if(!host.StartsWith("http://127.0.0.1:"))return 1;
            string folder=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            string profile=Path.Combine(folder,"ShareS","Inbox");
            string menu=Directory.CreateDirectory(Path.Combine(folder,"menu")).FullName;
            string startup=Directory.CreateDirectory(Path.Combine(folder,"startup")).FullName;
            string reference=InboxInstall.Reference(args[1]);
            var link=Path.Combine(startup,"ShareS Inbox.lnk");
            var portable=Path.Combine(folder,"ShareS-Inbox.exe");
            var installed=Path.Combine(profile,"ShareS-Inbox.exe");
            File.WriteAllText(portable,"unrelated");
            Shortcuts.Shortcut(link,portable,"--startup");
            try{Shortcuts.PriorInbox(link,installed);return 6;}
            catch(InvalidOperationException e){if(e.Message!="startup-conflict")throw;}
            if(!Shortcuts.Owned(link,portable))return 7;
            if(args.Length==3){
                File.Copy(args[2],portable,true);
                if(Shortcuts.PriorInbox(link,installed)!=portable)return 8;
            }else File.Delete(link);
            string app=InboxInstall.Run(host,reference,profile,menu,startup,true,
                delegate(string label,string mark){Console.WriteLine(mark);},
                new CancellationTokenSource(30000).Token).GetAwaiter().GetResult();
            if(!Shortcuts.Owned(Path.Combine(menu,"ShareS Inbox.lnk"),app)||
                !Shortcuts.Owned(Path.Combine(startup,"ShareS Inbox.lnk"),app))return 2;
            using(var api=new InboxClient(host)){
                var saved=new Registration(profile).Read();
                if(saved[0]!=host)return 3;
                var data=api.Post(new {action="resume",automatic=true},saved[1],CancellationToken.None).Result;
                api.Post(new {action="leave"},data.Key("ticket"),CancellationToken.None).Wait();
            }
            return 0;
        }catch(Exception ex){Console.Error.WriteLine(ex.GetType().Name+" "+ex.StackTrace);return 4;}
    }
}
