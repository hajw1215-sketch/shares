using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text.RegularExpressions;
using Row=System.Collections.Generic.Dictionary<string,object>;

// Local drawing templates consume simple values. No remote markup, fonts or URLs.
internal static class InboxArt {
    static Color Hex(string value) {
        if(!Regex.IsMatch(value,@"\A#[0-9a-fA-F]{6}\z"))throw new InvalidDataException();
        return ColorTranslator.FromHtml(value);
    }
    static void Label(Graphics g,string s,float y,float size, Color color,bool italic=false){
        if(s.Length>100)throw new InvalidDataException();
        using(var brush=new SolidBrush(color))
        using(var fmt=new StringFormat{Alignment=StringAlignment.Center,LineAlignment=StringAlignment.Center}){
            using(var sample=new Font(italic?"Georgia":"Malgun Gothic",size,italic?FontStyle.Italic:FontStyle.Bold,GraphicsUnit.Pixel)){
                float width=g.MeasureString(s,sample).Width;
                using(var font=new Font(sample.FontFamily,size*Math.Min(1,945/Math.Max(1,width)),sample.Style,GraphicsUnit.Pixel))
                    g.DrawString(s,font,brush,540,y,fmt);
            }
        }
    }
    static int Number(Row d,string field,int max){
        object v;
        if(!d.TryGetValue(field,out v)||!(v is int))throw new InvalidDataException();
        return Math.Min(max,Math.Max(0,(int)v));
    }
    static void Coffee(Graphics g,Row art) {
        var style=art.S("theme");
        Color ink=Hex(style=="forest"?"#093f38":style=="terracotta"?"#722d29":"#15233d");
        Color paper=Hex("#fff1d1"),sun=Hex("#ffbd79");
        g.Clear(ink);
        using(var pen=new Pen(paper,2))
        using(var ivory=new SolidBrush(paper))
        using(var dark=new SolidBrush(ink))
        using(var glow=new SolidBrush(sun)){
            g.DrawRectangle(pen,38,38,1004,1274);
            g.DrawLine(pen,80,155,1000,155);
            g.DrawLine(pen,80,1040,1000,1040);
            Label(g,art.S("brand")+"     /     M O O N L I G H T    C A F É",100,35,paper);
            Label(g,art.S("title"),246,78,paper);
            Label(g,art.S("line"),338,45,sun,true);
            int x=art.B("left")?365:715;
            g.FillEllipse(glow,x-209,423,418,418);
            if(art.B("stars")){
                for(int i=0;i<44;i++){
                    int sx=99+(i*101)%867,sy=409+(i*i*41)%501;
                    if((sx-x)*(sx-x)+(sy-632)*(sy-632)>52900)g.FillEllipse(ivory,sx,sy,3+i%5,3+i%5);
                }
            }else for(int r=240;r<=300;r+=30)g.DrawArc(pen,x-r,632-r,r*2,r*2,-40,210);
            using(var accent=new SolidBrush(Hex("#458277")))g.FillEllipse(accent,208,913,664,86);
            var saved=g.Save();
            g.TranslateTransform(540,705);g.RotateTransform(-4.3f);
            pen.Width=14;g.DrawLine(pen,56,-95,141,-261);
            using(var cup=new GraphicsPath())
            using(var coffee=new LinearGradientBrush(new Point(0,-151),new Point(0,225),Hex("#592b1b"),Hex("#fbd694"))){
                cup.AddLines(new[]{new Point(-157,-145),new Point(157,-145),new Point(120,216)});
                cup.AddBezier(120,216,48,244,-48,244,-120,216);
                cup.CloseFigure();
                g.FillPath(coffee,cup);pen.Width=8;g.DrawPath(pen,cup);
            }
            using(var rim=new SolidBrush(Hex("#733a27")))g.FillEllipse(rim,-157,-171,314,52);
            using(var ice=new SolidBrush(Color.FromArgb(180,paper)))for(int i=0;i<4;i++){
                var m=g.Save();g.TranslateTransform(-111+i*71,-142+i%2*20);g.RotateTransform(i*31-24);
                g.FillRectangle(ice,-26,-24,52,48);g.Restore(m);
            }
            g.DrawEllipse(pen,-157,-171,314,52);
            g.FillEllipse(dark,-77,-33,154,154);g.FillEllipse(ivory,-51,-7,102,102);g.FillEllipse(dark,-24,-19,86,86);
            g.Restore(saved);
            Label(g,art.S("product"),1115,53,paper);
            Label(g,art.S("offer"),1208,65,sun);
        }
    }
    static void Landscape(Graphics g,Row art){
        var c=art.A("colors");
        if(c.Length!=6)throw new InvalidDataException();
        var colors=Array.ConvertAll(c,v=>Hex((string)v));
        using(var sky=new LinearGradientBrush(new Point(0,0),new Point(0,310),colors[0],colors[1]))
        using(var lake=new LinearGradientBrush(new Point(0,310),new Point(0,512),colors[1],colors[5]))
        using(var sun=new SolidBrush(colors[2]))
        using(var rear=new SolidBrush(colors[3]))
        using(var front=new SolidBrush(colors[4])){
            g.FillRectangle(sky,0,0,512,310);
            g.FillEllipse(sun,Number(art,"x",310)-73,Number(art,"y",240)-73,146,146);
            g.FillPolygon(rear,new[]{new Point(0,152),new Point(106,224),new Point(181,218),new Point(305,278),new Point(428,192),new Point(512,125),new Point(512,320),new Point(0,320)});
            g.FillPolygon(front,new[]{new Point(0,186),new Point(243,306),new Point(382,279),new Point(512,188),new Point(512,320),new Point(0,320)});
            g.FillRectangle(lake,0,310,512,202);
            var rnd=new Random(132);
            using(var pen=new Pen(Color.FromArgb(110,colors[2]),2))for(int i=0;i<270;i++){
                int y=rnd.Next(315,497),x=Number(art,"x",310)+rnd.Next(-70,70);
                g.DrawLine(pen,x,y,x+rnd.Next(5,30),y);
            }
        }
    }
    public static Bitmap Render(Row result) {
        var poster=result.R("poster");
        var b=poster!=null?new Bitmap(1080,1350):new Bitmap(512,512);
        try{
            using(var g=Graphics.FromImage(b)){
                g.SmoothingMode=SmoothingMode.AntiAlias;
                g.TextRenderingHint=System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                if(poster!=null)Coffee(g,poster);else Landscape(g,result.R("landscape"));
            }
            return b;
        }catch{b.Dispose();throw;}
    }
}
