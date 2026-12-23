using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.IO.Pipes;
using System.Linq;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace NotesOmega
{
    static class Program
    {
        [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);

        [STAThread]
        static int Main(string[] args)
        {
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                var name = new AssemblyName(e.Name).Name + ".dll";
                var data = Resource(name);
                return data == null ? null : Assembly.Load(data);
            };
            return Run(args);
        }

        public static byte[] Resource(string name)
        {
            using (var st = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
            {
                if (st == null) return null;
                var buf = new byte[st.Length];
                int off = 0, n;
                while (off < buf.Length && (n = st.Read(buf, off, buf.Length - off)) > 0) off += n;
                return buf;
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        static int Run(string[] args)
        {
            var cfg = HostConfig.Load();
            var files = args.Where(a => !a.StartsWith("--")).Select(a => { try { return Path.GetFullPath(a); } catch { return null; } })
                            .Where(a => a != null).ToList();
            var hidden = args.Contains("--tray");

            // Jedna kopia programu na folder konfiguracji: kolejne uruchomienie tylko przekazuje pliki.
            string key;
            using (var md5 = MD5.Create())
                key = "NotesOmega-" + BitConverter.ToString(md5.ComputeHash(Encoding.UTF8.GetBytes(HostConfig.Home.ToLowerInvariant()))).Replace("-", "").Substring(0, 12);
            bool first;
            using (var mutex = new Mutex(true, key, out first))
            {
                if (!first)
                {
                    try
                    {
                        AllowSetForegroundWindow(-1);
                        using (var pipe = new NamedPipeClientStream(".", key, PipeDirection.Out))
                        {
                            pipe.Connect(3000);
                            var b = Encoding.UTF8.GetBytes(string.Join("\n", files));
                            pipe.Write(b, 0, b.Length);
                        }
                    }
                    catch { }
                    return 0;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.ThreadException += (s, e) => LogError(e.Exception);
                using (var form = new MainForm(cfg, files, hidden))
                {
                    var th = new Thread(() => PipeLoop(key, form)) { IsBackground = true };
                    th.Start();
                    Application.Run(form);
                }
                GC.KeepAlive(mutex);
            }
            return 0;
        }

        static void PipeLoop(string key, MainForm form)
        {
            while (true)
            {
                try
                {
                    using (var pipe = new NamedPipeServerStream(key, PipeDirection.In, 1))
                    {
                        pipe.WaitForConnection();
                        using (var r = new StreamReader(pipe, Encoding.UTF8))
                        {
                            var list = r.ReadToEnd().Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries).ToList();
                            form.BeginInvoke((Action)(() => form.OpenFromOutside(list)));
                        }
                    }
                }
                catch { Thread.Sleep(200); }
            }
        }

        public static void LogError(Exception ex)
        {
            try { File.AppendAllText(Path.Combine(HostConfig.Home, "error.log"), DateTime.Now.ToString("s") + " " + ex + "\r\n"); } catch { }
        }
    }

    /// Ustawienia potrzebne jeszcze zanim wystartuje interfejs.
    class HostConfig
    {
        public static readonly string Home = FindHome();
        public static bool Portable;
        public string DataDir;
        public int X = int.MinValue, Y, W = 1240, H = 800;
        public bool Maximized, Tray, Top;
        public string Back = "#26272b";
        public string Lang = "";
        public string Hotkey = "Win+Alt+N";

        static string FindHome()
        {
            var side = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "NotesOmega-dane");
            if (Directory.Exists(side)) { Portable = true; return side; }
            var d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NotesOmega");
            Directory.CreateDirectory(d);
            return d;
        }

        static string DefaultData => Portable ? Path.Combine(Home, "Notatki")
            : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "NotesOmega");

        public static HostConfig Load()
        {
            var c = new HostConfig();
            try
            {
                var d = Json.Parse(File.ReadAllText(Path.Combine(Home, "host.json"))) as Dictionary<string, object>;
                Func<string, object> g = k => d.TryGetValue(k, out var v) ? v : null;
                c.DataDir = g("dataDir") as string;
                if (g("x") != null) { c.X = Convert.ToInt32(g("x")); c.Y = Convert.ToInt32(g("y")); c.W = Convert.ToInt32(g("w")); c.H = Convert.ToInt32(g("h")); }
                c.Maximized = Equals(g("max"), true); c.Tray = Equals(g("tray"), true); c.Top = Equals(g("top"), true);
                c.Back = g("back") as string ?? c.Back; c.Lang = g("lang") as string ?? ""; c.Hotkey = g("hotkey") as string ?? c.Hotkey;
            }
            catch { }
            if (string.IsNullOrEmpty(c.DataDir) || Portable) c.DataDir = DefaultData;
            return c;
        }

        public void Save()
        {
            var d = new Dictionary<string, object> {
                {"dataDir", DataDir}, {"x", X}, {"y", Y}, {"w", W}, {"h", H}, {"max", Maximized}, {"tray", Tray}, {"top", Top}, {"back", Back}, {"lang", Lang}, {"hotkey", Hotkey}
            };
            if (X == int.MinValue) d.Remove("x");
            Store.AtomicWrite(Path.Combine(Home, "host.json"), Json.Str(d));
        }
    }

    static class Json
    {
        static System.Web.Script.Serialization.JavaScriptSerializer S() =>
            new System.Web.Script.Serialization.JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 500 };
        public static object Parse(string s) => S().DeserializeObject(s);
        public static string Str(object o) => S().Serialize(o);
    }

    /// Interfejs spakowany w EXE.
    class WebAssets
    {
        readonly ZipArchive zip = new ZipArchive(new MemoryStream(Program.Resource("web.zip")), ZipArchiveMode.Read);
        public byte[] Get(string path)
        {
            var e = zip.GetEntry(path) ?? zip.GetEntry(path.Replace('/', '\\'));
            if (e == null) return null;
            using (var s = e.Open()) using (var m = new MemoryStream((int)e.Length)) { s.CopyTo(m); return m.ToArray(); }
        }
        public static string Mime(string p)
        {
            switch (Path.GetExtension(p).ToLowerInvariant())
            {
                case ".html": return "text/html; charset=utf-8";
                case ".js": return "text/javascript; charset=utf-8";
                case ".css": return "text/css; charset=utf-8";
                case ".svg": return "image/svg+xml";
                case ".png": return "image/png";
                default: return "application/octet-stream";
            }
        }
    }
}
