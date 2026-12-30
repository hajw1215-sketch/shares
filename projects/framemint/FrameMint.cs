using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

// A standalone WinForms app. Only the image explicitly opened by its user is read.
sealed class FrameMint : Form {
    Bitmap source, result;
    PictureBox preview = new PictureBox();
    Label size = new Label();
    ComboBox width = new ComboBox();
    TrackBar pad = new TrackBar();
    int palette;
    static readonly int[,] colors = {{0xB8FFE4,0x7580FF},{0xFFDA96,0xED6592},{0xC6CEFF,0x9D60E2},{0x304452,0x17212C}};
    static Color Hex(int rgb) {return Color.FromArgb(rgb >> 16, rgb >> 8 & 255, rgb & 255);}
    static Font Face(float points, bool bold) { return new Font("Segoe UI",points,bold?FontStyle.Bold:FontStyle.Regular); }
    static GraphicsPath Round(Rectangle rect,int r) {
        var path = new GraphicsPath();
        int d = Math.Max(2,Math.Min(Math.Min(rect.Width,rect.Height),r*2));
        path.AddArc(rect.Left,rect.Top,d,d,180,90);
        path.AddArc(rect.Right-d,rect.Top,d,d,270,90);
        path.AddArc(rect.Right-d,rect.Bottom-d,d,d,0,90);
        path.AddArc(rect.Left,rect.Bottom-d,d,d,90,90);
        path.CloseFigure(); return path;
    }
    static Bitmap Sample() {
        var b=new Bitmap(1600,900);
        using(var g=Graphics.FromImage(b))
        using(var bg=new LinearGradientBrush(new Rectangle(0,0,1600,900),Hex(0x152031),Hex(0x181934),20f))
        using(var sky=new LinearGradientBrush(new Rectangle(0,0,1600,900),Hex(0x95FFDD),Hex(0x7070EF),65f))
        using(var ink=new SolidBrush(Hex(0x9BF3D5)))
        using(var small=Face(25,true))
        using(var large=Face(87,true)) {
            g.SmoothingMode=SmoothingMode.AntiAlias; g.FillRectangle(bg,0,0,1600,900);
            for(int i=0;i<22;i++){
                using(var pen=new Pen(sky,8))g.DrawEllipse(pen,845+i*14,80+i*31,690-i*9,670-i*20);
            }
            g.DrawString("S H A R E S     /     S T U D I O",small,ink,90,86);
            g.DrawString("Good ideas\ntravel.",large,Brushes.White,82,238);
            g.DrawString("01     —     Built on Windows",small,ink,92,735);
        }
        return b;
    }
    public static Bitmap Render(Bitmap image,int canvas,int padding,int index) {
        int w=LayoutRule.Content(canvas,padding);
        int h=(int)((long)w*image.Height/image.Width);
        if(w<2 || h<2 || h+2*padding>8192)throw new ArgumentException("Choose a smaller output width or another aspect ratio.");
        Bitmap b=new Bitmap(canvas,h+padding*2);
        using(var g=Graphics.FromImage(b))
        using(var bg=new LinearGradientBrush(new Rectangle(0,0,b.Width,b.Height),Hex(colors[index,0]),Hex(colors[index,1]),42f)){
            g.SmoothingMode=SmoothingMode.AntiAlias;g.InterpolationMode=InterpolationMode.HighQualityBicubic;
            g.FillRectangle(bg,0,0,b.Width,b.Height);
            int r=Math.Min(padding/3,canvas/50);
            var rect=new Rectangle(padding,padding,w,h);
            for(int i=12;i>0;i--){
                int spread=padding*i/30;
                var shadow=Rectangle.Inflate(rect,spread,spread);shadow.Offset(0,padding/6);
                using(var path=Round(shadow,r+spread))
                using(var brush=new SolidBrush(Color.FromArgb(6,14,20,48))) g.FillPath(brush,path);
            }
            using(var path=Round(rect,r)){
                if(padding>0)g.SetClip(path);
                g.DrawImage(image,rect,new Rectangle(0,0,image.Width,image.Height),GraphicsUnit.Pixel);
            }
        }
        return b;
    }
    Button Add(FlowLayoutPanel panel,string caption, Action action,bool primary){
        var btn=new Button{Text=caption,Width=194,Height=43,FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,
           ForeColor=primary?BackColor:ForeColor,BackColor=primary?Hex(0x9BF3D5):Hex(0x293447),Margin=new Padding(6,12,0,4)};
        btn.FlatAppearance.BorderSize=0;btn.Click+=delegate{action();};panel.Controls.Add(btn);return btn;
    }
    void UpdateImage(){
        if(source==null)return;
        if(result!=null){preview.Image=null;result.Dispose();result=null;}
        try{
            result=Render(source,(int)width.SelectedItem,pad.Value,palette);
            preview.Image=result;size.Text=result.Width+" × "+result.Height+"   /   "+pad.Value+" px";
        }catch(ArgumentException e){size.Text=e.Message;}
    }
    void OpenImage(){
        using(var d=new OpenFileDialog{Filter="Image (*.png, *.jpg, *.jpeg)|*.png;*.jpg;*.jpeg"}){
            if(d.ShowDialog(this)!=DialogResult.OK)return;
            try{
                if(new FileInfo(d.FileName).Length>24*1024*1024)throw new IOException();
                using(var img=Image.FromFile(d.FileName)){
                    if((long)img.Width*img.Height>32000000)throw new IOException();
                    var next=new Bitmap(img);source.Dispose();source=next;
                }
                UpdateImage();
            }catch{MessageBox.Show(this,"Select a PNG or JPEG under 24 MiB and 32 MP.");}
        }
    }
    void SaveImage(){
        if(result==null)return;
        using(var d=new SaveFileDialog{Filter="PNG|*.png",FileName="FrameMint.png",OverwritePrompt=true}){
            if(d.ShowDialog(this)==DialogResult.OK)try{result.Save(d.FileName,ImageFormat.Png);}catch{MessageBox.Show(this,"Could not save the PNG.");}
        }
    }
    public FrameMint(){
        Text="FrameMint   /   ShareS"; BackColor=Hex(0x131B28);ForeColor=Color.White;Font=Face(11,false);
        StartPosition=FormStartPosition.CenterScreen;MinimumSize=new Size(720,520);ClientSize=new Size(1060,640);
        var panel=new FlowLayoutPanel{Dock=DockStyle.Left,Width=250,Padding=new Padding(20,20,0,10),FlowDirection=FlowDirection.TopDown,WrapContents=false,AutoScroll=true};
        panel.Controls.Add(new Label{Text="FrameMint",Font=Face(21,true),Height=52,Width=196});
        panel.Controls.Add(new Label{Text="S H A R E S    /    01",ForeColor=Hex(0x9BF3D5),Height=38,Width=194});
        Add(panel,"Open image",OpenImage,false);
        panel.Controls.Add(new Label{Text="Output width",Margin=new Padding(6,18,0,4),Width=190});
        width.DropDownStyle=ComboBoxStyle.DropDownList;width.Width=194;width.Items.AddRange(new object[]{720,1080,1280,1920,2560,3840});width.SelectedIndex=3;
        panel.Controls.Add(width);
        panel.Controls.Add(new Label{Text="Padding",Margin=new Padding(6,18,0,4)});
        pad.Maximum=200;pad.Value=96;pad.Width=194;pad.TickFrequency=20;panel.Controls.Add(pad);
        Add(panel,"Next gradient",delegate{palette=(palette+1)%4;UpdateImage();},false);
        Add(panel,"Export PNG",SaveImage,true);
        size.Width=192;size.Height=78;size.ForeColor=Hex(0xB2BED4);size.Margin=new Padding(6,14,0,4);panel.Controls.Add(size);
        var stage=new Panel{Dock=DockStyle.Fill,BackColor=Hex(0x0D131D),Padding=new Padding(25)};
        preview.Dock=DockStyle.Fill;preview.SizeMode=PictureBoxSizeMode.Zoom;stage.Controls.Add(preview);
        Controls.Add(stage);Controls.Add(panel);
        source=Sample();width.SelectedIndexChanged+=delegate{UpdateImage();};pad.ValueChanged+=delegate{UpdateImage();};
        UpdateImage();
    }
    protected override void Dispose(bool disposing){
        if(disposing){if(source!=null)source.Dispose();if(result!=null)result.Dispose();}
        base.Dispose(disposing);
    }
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();
        using(var form=new FrameMint()){
            if(args.Length==1 && args[0]=="--verify"){
                form.Show();form.Refresh();
                int count=LayoutRule.Check();
                if(form.result==null)return 80;
                using(var stream=new FileStream("sample.png",FileMode.CreateNew))form.result.Save(stream,ImageFormat.Png);
                using(var png=new Bitmap("sample.png")){
                    if(count==16 && (png.Width!=1920||png.Height!=1164||png.GetPixel(48,500)==png.GetPixel(900,500)))return 81;
                }
                form.width.SelectedIndex=1;
                if(count==16 && form.result.Height!=691)return 82;
                form.Close();return 16-count;
            }
            Application.Run(form);
            return 0;
        }
    }
}
