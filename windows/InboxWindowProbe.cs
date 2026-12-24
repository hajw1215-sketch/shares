// Compiled only by inbox-window-smoke.mjs with isolated profile and startup paths.
using System;
using System.IO;
using System.Windows.Forms;
using System.Drawing;
using System.Reflection;

internal sealed partial class Inbox {
    internal static readonly string Fixture=Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
    private static void RenderWindow(Inbox app,string name) {
        using(var pic=new Bitmap(app.Width,app.Height)){
            app.DrawToBitmap(pic,new Rectangle(Point.Empty,pic.Size));
            // WinForms DrawToBitmap draws overlapping children in reverse z order.
            // Confirm which panel is actually in front before drawing its content.
            if(app.body.Visible){
                if(app.Controls.GetChildIndex(app.body)>=app.Controls.GetChildIndex(app.picture))throw new InvalidOperationException("Panel obscured");
                var offset=app.PointToScreen(app.body.Location);
                using(var panel=new Bitmap(app.body.Width,app.body.Height))
                using(var g=Graphics.FromImage(pic)){
                    app.body.DrawToBitmap(panel,new Rectangle(Point.Empty,panel.Size));
                    g.DrawImageUnscaled(panel,offset.X-app.Left,offset.Y-app.Top);
                }
            }
            pic.Save(Path.Combine(Fixture,name+".png"),System.Drawing.Imaging.ImageFormat.Png);
        }
    }
    [STAThread]
    public static int TestWindow(){
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        var self=Assembly.GetExecutingAssembly().Location;
        var reg=new Registration(Path.Combine(Fixture,"ShareS","Inbox"));
        if(!reg.Read()[0].StartsWith("http://127.0.0.1:"))return 4;
        Shortcuts.Shortcut(Path.Combine(Fixture,"ShareS Inbox.lnk"),self,"--startup");
        bool text=false,poster=false;
        var timer=new System.Windows.Forms.Timer{Interval=200};
        var deadline=DateTime.UtcNow.AddSeconds(90);
        timer.Tick+=delegate{
            if(Application.OpenForms.Count==0)return;
            var window=Application.OpenForms[0] as Inbox;
            if(window==null)return;
            if(window.automatic.Checked&&window.save.Enabled&&window.body.Visible&&
               window.body.Text.Trim().Length>0&&!text){
                RenderWindow(window,"draft");text=true;
            }
            if(text&&window.save.Enabled&&window.picture.Image!=null&&
               window.picture.Image.Width==1080&&window.picture.Image.Height==1350&&!window.body.Visible&&!poster){
                RenderWindow(window,"poster");poster=true;
            }
            if(DateTime.UtcNow>deadline||File.Exists(Path.Combine(Fixture,"stop"))){
                timer.Stop();window.Close();
            }
        };
        timer.Start();
        int ret=Main(new[]{"--startup"});
        return ret==0&&text&&poster?0:1;
    }
}
internal static class WindowTest {
    [STAThread]
    static int Main(){try{return Inbox.TestWindow();}catch(Exception e){Console.Error.WriteLine(e.GetType().Name+" "+e.Message+" "+e.StackTrace);return 7;}}
}
