using System;
using System.IO;
using System.Globalization;
using System.Collections.Generic;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Row=System.Collections.Generic.Dictionary<string,object>;

internal static class SalesReport {
    public const string Sample="date,item,quantity,unit_price\n2026-12-01,Latte,3,4500\n2026-12-01,Tea,2,3500\n2026-12-02,Latte,4,4500\n2026-12-02,Tea,1,3500";
    public static string Render(string csv,string mode){
        if(mode!="daily"&&mode!="product")throw new InvalidDataException();
        string[] lines=csv.TrimStart('\uFEFF').Trim().Replace("\r\n","\n").Split('\n');
        if(lines.Length<2||lines.Length>1001||lines[0]!="date,item,quantity,unit_price")throw new InvalidDataException();
        var groups=new SortedDictionary<string,long>(StringComparer.Ordinal);
        long total=0;
        for(int i=1;i<lines.Length;i++){
            string[] cells=lines[i].Split(',');
            DateTime date;
            if(cells.Length!=4||!DateTime.TryParseExact(cells[0],"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out date)
                ||!Regex.IsMatch(cells[1],@"\A[\p{L}\p{N}][\p{L}\p{N} _.-]{0,39}\z")
                ||!Regex.IsMatch(cells[2],@"\A[1-9][0-9]{0,4}\z")||!Regex.IsMatch(cells[3],@"\A(0|[1-9][0-9]{0,6})\z"))
                throw new InvalidDataException();
            string k=cells[mode=="daily"?0:1];
            long v=Int64.Parse(cells[2],CultureInfo.InvariantCulture)*Int64.Parse(cells[3],CultureInfo.InvariantCulture);
            total+=v;
            groups[k]=(groups.ContainsKey(k)?groups[k]:0)+v;
        }
        var output=new StringBuilder(mode=="daily"?"ShareS  /  DAILY SALES\r\n\r\n":"ShareS  /  PRODUCT SALES\r\n\r\n");
        foreach(var pair in groups)output.Append(pair.Key+"    "+pair.Value.ToString(CultureInfo.InvariantCulture)+" KRW\r\n");
        return output.Append("\r\nTOTAL    "+total.ToString(CultureInfo.InvariantCulture)+" KRW\r\nROWS    "+(lines.Length-1)+"\r\n").ToString();
    }
    public static string Read(string path){
        if(!String.Equals(Path.GetExtension(path),".csv",StringComparison.OrdinalIgnoreCase)||path.StartsWith(@"\\"))throw new IOException();
        using(var f=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)){
            if(f.Length>262144)throw new IOException();
            using(var r=new StreamReader(f,new UTF8Encoding(false,true),false))return r.ReadToEnd();
        }
    }
    public static void Save(string path,string value){
        if(!String.Equals(Path.GetExtension(path),".txt",StringComparison.OrdinalIgnoreCase)||path.StartsWith(@"\\")||path.IndexOf(':',2)>=0)throw new IOException();
        var bytes=new UTF8Encoding(false,true).GetBytes(value);
        using(var f=new FileStream(path,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)){
            f.Write(bytes,0,bytes.Length);f.Flush(true);f.Position=0;
            using(var reader=new StreamReader(f,new UTF8Encoding(false,true),false)){
                if(reader.ReadToEnd()!=value)throw new IOException();
            }
        }
    }
}

internal sealed partial class Inbox {
    string reportId;
    bool reportBusy;
    readonly Button review=new Button();
    void InitReports(){
        Add(review,L("Codex 요청 검토","Review Codex task"),28,211,325,44);
        review.Visible=false;review.BringToFront();
        review.Click+=async delegate{
            if(reportBusy||lifetime==null||reportId==null)return;
            var ct=lifetime.Token;
            string id=reportId;
            bool approved=false,saved=false,failed=false;
            reportBusy=true;review.Enabled=false;
            try{
                var task=(await client.Post(new {action="status"},ticket,ct)).R("report");
                ct.ThrowIfCancellationRequested();
                if(task.S("id")!=id||task.S("state")!="offered")throw new InvalidOperationException();
                var mode=task.S("mode");bool sample=task.S("source")=="sample";
                if(!sample&&task.S("source")!="local")throw new InvalidDataException();
                string title=mode=="daily"?L("일별 매출 보고서","Daily sales"):L("품목별 매출 보고서","Product sales");
                string prompt=origin+"\n\n"+title+"\n"+(sample?L("내장 카페 예제 4행","Built-in café sample, four rows"):L("직접 선택한 CSV","CSV you choose"))+
                    "\n\n"+L("이 기기에 새 TXT 파일을 만들까요? 메인 PC에는 상태만 보냅니다.","Create a new local TXT file? Only status returns to the host.");
                var answer=MessageBox.Show(this,prompt,"ShareS Agent",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2);
                ct.ThrowIfCancellationRequested();
                if(answer!=DialogResult.Yes){
                    await client.Post(new {action="reportDecision",id,decision="decline"},ticket,ct);return;
                }
                string csv=SalesReport.Sample;
                if(!sample)using(var input=new OpenFileDialog{Filter="CSV|*.csv",Multiselect=false}){
                    if(input.ShowDialog(this)!=DialogResult.OK)return;
                    csv=SalesReport.Read(input.FileName);
                }
                string result=SalesReport.Render(csv,mode);
                using(var output=new SaveFileDialog{FileName="ShareS-"+mode+"-"+id.Substring(0,8)+".txt",Filter="Report|*.txt"}){
                    if(output.ShowDialog(this)!=DialogResult.OK)return;
                    if(File.Exists(output.FileName))throw new IOException();
                    ct.ThrowIfCancellationRequested();
                    await client.Post(new {action="reportDecision",id,decision="approve"},ticket,ct);
                    ct.ThrowIfCancellationRequested();
                    approved=true;
                    SalesReport.Save(output.FileName,result);saved=true;
                    await client.Post(new {action="reportDecision",id,decision="saved"},ticket,ct);
                    if(!closing)MessageBox.Show(this,L("보고서를 저장하고 다시 읽어 확인했습니다.","Report saved and verified."),"ShareS Agent");
                }
            }catch(OperationCanceledException){}
            catch(Exception){
                failed=approved&&!saved&&!ct.IsCancellationRequested;
                if(!closing&&!ct.IsCancellationRequested)MessageBox.Show(this,saved?
                    L("저장 완료. 메인 PC 확인 대기.","Saved locally. Host receipt unconfirmed."):
                    L("요청 상태와 CSV 형식을 확인하고 새 파일을 선택하세요.","Check the request, CSV format and destination."),"ShareS Agent");
            }finally{
                reportBusy=false;if(!closing)review.Enabled=true;
            }
            if(failed&&!ct.IsCancellationRequested){
                try{await client.Post(new {action="reportDecision",id,decision="failed"},ticket,ct);}catch{}
            }
        };
    }
    void RefreshReport(Row task){
        string previous=reportId;
        reportId=task.S("state")=="offered"?task.S("id"):null;
        review.Visible=reportId!=null;code.Visible=!review.Visible;
        if(reportId!=null&&reportId!=previous&&tray!=null)tray.ShowBalloonTip(4000,"ShareS Agent",L("새 보고서 요청","New report request"),ToolTipIcon.Info);
    }
}
