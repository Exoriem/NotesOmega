using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;

namespace NotesOmega
{
    /// Miniatury filmów. Robi je Windows, bez wczytywania filmu do przeglądarki, a gotowe leżą w folderze "thumbs".
    static class Thumbs
    {
        static readonly SemaphoreSlim One = new SemaphoreSlim(1);
        static string Dir => Path.Combine(HostConfig.Home, "thumbs");
        /// Każdy załącznik ma własny folder o losowej nazwie, więc jego nazwa wystarcza za klucz.
        static string Cached(string file) => Path.Combine(Dir, Path.GetFileName(Path.GetDirectoryName(file)) + ".jpg");

        public static async Task<object> Get(string file)
        {
            await One.WaitAsync();
            try
            {
                return await Task.Run<object>(() =>
                {
                    if (!File.Exists(file)) return new Dictionary<string, object> { { "missing", true } };
                    var c = Cached(file);
                    if (!File.Exists(c) || File.GetLastWriteTimeUtc(c) < File.GetLastWriteTimeUtc(file))
                    {
                        byte[] made = null;
                        var t = new Thread(() => { try { made = Make(file); } catch { } }) { IsBackground = true };
                        t.SetApartmentState(ApartmentState.STA); t.Start();
                        if (!t.Join(8000) || made == null) return null;
                        try { Directory.CreateDirectory(Dir); File.WriteAllBytes(c, made); } catch { }
                        return Pack(made);
                    }
                    return Pack(File.ReadAllBytes(c));
                });
            }
            finally { One.Release(); }
        }
        /// Miniatura zrobiona przez interfejs, gdy Windows nie zna formatu.
        public static void Put(string file, byte[] jpg) { if (!File.Exists(file)) return; Directory.CreateDirectory(Dir); File.WriteAllBytes(Cached(file), jpg); }
        /// Usuwa miniatury filmów, których już nie ma.
        public static void Clean(string files)
        {
            try { if (Directory.Exists(Dir)) foreach (var f in Directory.GetFiles(Dir, "*.jpg")) if (!Directory.Exists(Path.Combine(files, Path.GetFileNameWithoutExtension(f)))) File.Delete(f); } catch { }
        }

        static object Pack(byte[] b)
        {
            using (var im = Image.FromStream(new MemoryStream(b)))
                return new Dictionary<string, object> { { "url", "data:image/jpeg;base64," + Convert.ToBase64String(b) }, { "w", im.Width }, { "h", im.Height } };
        }
        static byte[] Make(string file)
        {
            var iid = typeof(IShellItemImageFactory).GUID;
            SHCreateItemFromParsingName(file, IntPtr.Zero, ref iid, out var f);
            var hb = IntPtr.Zero;
            try
            {
                if (f.GetImage(new SIZE { cx = 720, cy = 720 }, 0x1 | 0x8, out hb) != 0 || hb == IntPtr.Zero) return null; // tylko prawdziwa miniatura, nie ikona
                using (var bmp = Image.FromHbitmap(hb))
                using (var ms = new MemoryStream())
                using (var q = new EncoderParameters(1))
                {
                    q.Param[0] = new EncoderParameter(System.Drawing.Imaging.Encoder.Quality, 84L);
                    bmp.Save(ms, ImageCodecInfo.GetImageEncoders().First(x => x.MimeType == "image/jpeg"), q);
                    return ms.ToArray();
                }
            }
            finally { if (hb != IntPtr.Zero) DeleteObject(hb); Marshal.ReleaseComObject(f); }
        }

        [StructLayout(LayoutKind.Sequential)] struct SIZE { public int cx, cy; }
        [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItemImageFactory { [PreserveSig] int GetImage(SIZE size, int flags, out IntPtr hbm); }
        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        static extern void SHCreateItemFromParsingName(string path, IntPtr bc, ref Guid iid, out IShellItemImageFactory item);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr h);
    }
}
