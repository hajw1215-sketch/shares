using System;
using System.IO;
using System.Runtime.InteropServices;

internal static class Shortcuts {
    internal static bool Owned(string file,string exe) {
        if (!File.Exists(file)) return false;
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic item = shell.CreateShortcut(file);
        string target = item.TargetPath;
        Marshal.FinalReleaseComObject(item);
        Marshal.FinalReleaseComObject(shell);
        return String.Equals(target,exe,StringComparison.OrdinalIgnoreCase);
    }
    // Only this previously shipped portable Inbox may be migrated in place.
    // Do not redirect unrelated shortcuts, including lookalike files.
    internal static string PriorInbox(string link,string app) {
        if (!File.Exists(link)||Owned(link,app)) return app;
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic item=shell.CreateShortcut(link);
        string target,args;
        try{target=item.TargetPath;args=item.Arguments;}
        finally{Marshal.FinalReleaseComObject(item);Marshal.FinalReleaseComObject(shell);}
        if(String.Equals(Path.GetFileName(target),"ShareS-Inbox.exe",StringComparison.OrdinalIgnoreCase)
          &&args=="--startup"&&Path.IsPathRooted(target)&&!target.StartsWith(@"\\")
          &&new DriveInfo(Path.GetPathRoot(target)).DriveType==DriveType.Fixed&&File.Exists(target)&&new FileInfo(target).Length==52040){
            using(var stream=File.OpenRead(target))
            using(var sha=System.Security.Cryptography.SHA256.Create()){
                if(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","")==
                   "CC5304BE9E41B3FDCD88687C2B7EB7BFA427696BA16A786E5A5A76EE00A4356F")return target;
            }
        }
        throw new InvalidOperationException("startup-conflict");
    }
    internal static void CheckShortcut(string file,string exe) {
        if (File.Exists(file) && !Owned(file,exe)) throw new IOException("A shortcut for another application already exists at " + file);
    }
    internal static void Shortcut(string file,string exe,string args,string previous=null) {
        if (previous==null || !Owned(file,previous)) CheckShortcut(file,exe);
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        dynamic item = shell.CreateShortcut(file);
        item.TargetPath = exe;
        item.Arguments = args;
        item.WorkingDirectory = Path.GetDirectoryName(exe);
        item.Save();
        Marshal.FinalReleaseComObject(item);
        Marshal.FinalReleaseComObject(shell);
    }

}
