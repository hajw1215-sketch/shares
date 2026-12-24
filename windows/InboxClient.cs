// ShareS for Windows. The field app receives structured text and art only.
using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Row=System.Collections.Generic.Dictionary<string,object>;

[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
// Use the Windows TLS policy. When Windows rejects a certificate, only
// collect non-secret reason codes from a separate, credential-free probe.
internal static class InboxTls {
    public static bool Rejected(Exception e){
        for(;e!=null;e=e.InnerException){
            var web=e as WebException;
            if(web!=null&&web.Status==WebExceptionStatus.TrustFailure)return true;
            if(e is System.Security.Authentication.AuthenticationException)return true;
        }
        return false;
    }
    internal static string Describe(System.Net.Security.SslPolicyErrors errors,
        System.Security.Cryptography.X509Certificates.X509Chain chain){
        var parts=new List<string>();
        if((errors&System.Net.Security.SslPolicyErrors.RemoteCertificateNotAvailable)!=0)parts.Add("NoCertificate");
        if((errors&System.Net.Security.SslPolicyErrors.RemoteCertificateNameMismatch)!=0)parts.Add("NameMismatch");
        if(chain!=null){
            foreach(var status in chain.ChainStatus){
                string reason=status.Status.ToString();
                if(!parts.Contains(reason))parts.Add(reason);
            }
        }
        if(parts.Count==0)parts.Add(errors==System.Net.Security.SslPolicyErrors.None?"RetryCheck":"ChainError");
        return String.Join(", ",parts.ToArray());
    }
    public static string Diagnose(string address){
        string summary="TrustFailure";
        try{
            var url=new Uri(Fields.Origin(address));
            if(url.Scheme!="https")return summary;
            var req=(HttpWebRequest)WebRequest.Create(url);
            req.Method="HEAD";req.Timeout=9000;req.ReadWriteTimeout=9000;
            req.AllowAutoRedirect=false;req.UseDefaultCredentials=false;req.KeepAlive=false;
            req.ConnectionGroupName=Guid.NewGuid().ToString("N");
            req.ServerCertificateValidationCallback=delegate(object sender,
                System.Security.Cryptography.X509Certificates.X509Certificate cert,
                System.Security.Cryptography.X509Certificates.X509Chain chain,
                System.Net.Security.SslPolicyErrors errors){
                    try{summary=Describe(errors,chain);}catch{}
                    return false; // Diagnostics never authorize a TLS session.
                };
            using(var response=req.GetResponse()){}
        }catch{}
        return summary;
    }
}
internal static class Fields {
    public static string S(this Row d,string k) {
        object x; return d!=null && d.TryGetValue(k,out x) ? x as string ?? "" : "";
    }
    public static bool B(this Row d,string k) {
        object x; return d!=null && d.TryGetValue(k,out x) && x is bool && (bool)x;
    }
    public static Row R(this Row d,string k) {
        object x; return d!=null && d.TryGetValue(k,out x) ? x as Row : null;
    }
    public static object[] A(this Row d,string k) {
        object value;
        if(d==null || !d.TryGetValue(k,out value))return new object[0];
        var list=value as System.Collections.IList;
        if(list==null)return new object[0];
        var a=new object[list.Count];list.CopyTo(a,0);return a;
    }
    public static string Key(this Row d,string k) {
        string v=d.S(k);
        if(!Regex.IsMatch(v,@"\A[a-f0-9]{64}\z"))throw new InvalidDataException();
        return v;
    }
    public static string Origin(string input){
        Uri u;
        if(!Uri.TryCreate(input.Trim(),UriKind.Absolute,out u) || u.AbsolutePath!="/" ||
           u.Query!="" || u.Fragment!="" || u.UserInfo!="" || u.Host=="" ||
           !(u.Scheme=="https" || (u.Scheme=="http" && u.Host=="127.0.0.1")))throw new InvalidDataException();
        return u.GetLeftPart(UriPartial.Authority);
    }
}
internal sealed class Registration {
    readonly string file;
    public Registration(string folder){file=Path.Combine(folder,"receiver-v1.dpapi");}
    public bool Exists {get{return File.Exists(file);}}
    public void Save(string origin,string key) {
        if(Fields.Origin(origin)!=origin || !Regex.IsMatch(key,@"\A[a-f0-9]{64}\z"))throw new InvalidDataException();
        var raw=Encoding.UTF8.GetBytes(origin+"\n"+key);
        byte[] encoded;
        try{encoded=ProtectedData.Protect(raw,null,DataProtectionScope.CurrentUser);}
        finally{Array.Clear(raw,0,raw.Length);}
        Directory.CreateDirectory(Path.GetDirectoryName(file));
        using(var f=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
            f.Write(encoded,0,encoded.Length); f.Flush(true);
        }
    }
    public string[] Read(){
        if(new FileInfo(file).Length>16384)throw new InvalidDataException();
        byte[] bytes=ProtectedData.Unprotect(File.ReadAllBytes(file),null,DataProtectionScope.CurrentUser);
        try{
            var data=Encoding.UTF8.GetString(bytes).Split('\n');
            if(data.Length!=2 || Fields.Origin(data[0])!=data[0] ||
                !Regex.IsMatch(data[1],@"\A[a-f0-9]{64}\z"))throw new InvalidDataException();
            return data;
        }finally{Array.Clear(bytes,0,bytes.Length);}
    }
    public void Clear(){if(Exists)File.Delete(file);}
}

internal class Refused : Exception {}
internal sealed class InboxHttpError : System.Net.Http.HttpRequestException {
    public readonly int Status;
    public InboxHttpError(int status){Status=status;}
}
internal sealed class InboxClient : IDisposable {
    readonly string origin;
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength=262144,RecursionLimit=24 };
    readonly HttpClient http;
    public InboxClient(string address){
        origin=Fields.Origin(address);
        http=new HttpClient(new HttpClientHandler { AllowAutoRedirect=false,UseCookies=false,UseDefaultCredentials=false });
        http.Timeout=TimeSpan.FromSeconds(15);
        http.MaxResponseContentBufferSize=262144;
        http.DefaultRequestHeaders.Add("Origin",origin);
        http.DefaultRequestHeaders.UserAgent.ParseAdd("ShareS-Inbox/2.0.0");
        ServicePointManager.FindServicePoint(new Uri(origin)).ConnectionLimit=6;
    }
    public void Dispose(){http.Dispose();}
    HttpRequestMessage Request(object data,string secret){
        var req=new HttpRequestMessage(HttpMethod.Post,origin+"/join");
        if(secret!=null)req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",secret);
        req.Content=new StringContent(json.Serialize(data),Encoding.UTF8,"application/json");
        req.Content.Headers.ContentType=new MediaTypeHeaderValue("application/json");
        return req;
    }
    static void Check(HttpResponseMessage res,string type){
        if(res.StatusCode==HttpStatusCode.Conflict)throw new Refused();
        if(!res.IsSuccessStatusCode)throw new InboxHttpError((int)res.StatusCode);
        if(res.Content.Headers.ContentType==null||res.Content.Headers.ContentType.MediaType!=type)throw new InvalidDataException();
    }
    public async Task<Row> Post(object data,string secret,CancellationToken ct){
        using(var req=Request(data,secret))
        using(var res=await http.SendAsync(req,ct)){
            Check(res,"application/json");
            return json.Deserialize<Row>(await res.Content.ReadAsStringAsync());
        }
    }
    // The stream is bounded and held only while this instance is running.
    public async Task Watch(string secret,bool waiting,Func<Row,Task> receive,CancellationToken ct){
        using(var req=Request(new {action="watch",waiting},secret))
        using(var res=await http.SendAsync(req,HttpCompletionOption.ResponseHeadersRead,ct)){
            Check(res,"application/x-ndjson");
            using(var src=await res.Content.ReadAsStreamAsync())
            using(var quit=ct.Register(()=>src.Dispose()))
            using(var line=new MemoryStream()){
                var buf=new byte[8192];
                while(true){
                    var read=src.ReadAsync(buf,0,buf.Length,ct);
                    if(await Task.WhenAny(read,Task.Delay(20000,ct))!=read)throw new TimeoutException();
                    int n=await read;
                    if(n==0)return;
                    for(int i=0;i<n;i++){
                        if(buf[i]==10){
                            ct.ThrowIfCancellationRequested();
                            Row row=json.Deserialize<Row>(Encoding.UTF8.GetString(line.ToArray()));
                            line.SetLength(0);
                            await receive(row);
                        }else{
                            if(line.Length>=262144)throw new InvalidDataException();
                            line.WriteByte(buf[i]);
                        }
                    }
                }
            }
        }
    }
}
