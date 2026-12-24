// Test fixture only. Connect to a loopback host using the isolated test identity.
using System;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
internal static class ReportProbe {
    static async Task Run(string origin){
        if(!origin.StartsWith("http://127.0.0.1:"))throw new InvalidOperationException();
        var ct=new CancellationTokenSource(15000).Token;
        using(var api=new InboxClient(origin)){
            var row=await api.Post(new {action="resume",automatic=true},new string('c',64),ct);
            string ticket=row.Key("ticket");
            await api.Post(new {action="display",enable=true},ticket,ct);
            while(true){
                var job=(await api.Post(new {action="status"},ticket,ct)).R("report");
                if(job.S("state")!="offered"){await Task.Delay(150,ct);continue;}
                if(job.S("mode")!="product"||job.S("source")!="local")throw new InvalidOperationException();
                string id=job.S("id");
                File.WriteAllText("input.csv",SalesReport.Sample,Encoding.UTF8);
                string result=SalesReport.Render(SalesReport.Read("input.csv"),job.S("mode"));
                if(!result.Contains("Latte    31500 KRW")||!result.Contains("Tea    10500 KRW"))throw new InvalidDataException();
                try{SalesReport.Render(SalesReport.Sample.Replace("Tea","=Tea"),"daily");throw new Exception();}
                catch(InvalidDataException){}
                await api.Post(new {action="reportDecision",id,decision="approve"},ticket,ct);
                SalesReport.Save("output.txt",result);
                try{SalesReport.Save("output.txt","overwrite");throw new Exception();}
                catch(IOException){}
                if(File.ReadAllText("output.txt")!=result)throw new InvalidDataException();
                await api.Post(new {action="reportDecision",id,decision="saved"},ticket,ct);
                await api.Post(new {action="leave"},ticket,ct);
                break;
            }
        }
    }
    static int Main(string[] args){
        try{Run(args[0]).GetAwaiter().GetResult();return 0;}
        catch(Exception e){Console.Error.WriteLine(e.GetType().Name+" "+e.StackTrace);return 1;}
    }
}
