using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace NotesOmega
{
    /// Zwykłe okno Windows do wskazania folderu (FolderBrowserDialog pokazuje stare, małe drzewko).
    static class FolderPicker
    {
        public static string Pick(IWin32Window owner, string start, string title)
        {
            var d = (IFileDialog)new FileOpenDialogCom();
            try
            {
                d.GetOptions(out var o);
                d.SetOptions(o | 0x20 | 0x40 | 0x8); // same foldery, tylko z dysku, bez zmiany bieżącego katalogu
                if (title != null) d.SetTitle(title);
                if (Directory.Exists(start))
                {
                    var iid = typeof(IShellItem).GUID;
                    if (SHCreateItemFromParsingName(Path.GetFullPath(start), IntPtr.Zero, ref iid, out var item) == 0) d.SetFolder(item);
                }
                var hr = d.Show(owner.Handle);
                if (hr == unchecked((int)0x800704C7)) return null; // anulowano
                if (hr != 0) Marshal.ThrowExceptionForHR(hr);
                d.GetResult(out var r);
                r.GetDisplayName(0x80058000, out var path);
                return path;
            }
            finally { Marshal.FinalReleaseComObject(d); }
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        static extern int SHCreateItemFromParsingName(string path, IntPtr ctx, ref Guid iid, out IShellItem item);

        [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
        class FileOpenDialogCom { }

        [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IShellItem
        {
            void BindToHandler(IntPtr ctx, ref Guid handler, ref Guid iid, out IntPtr r);
            void GetParent(out IShellItem parent);
            void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
        }

        // Kolejność metod musi się zgadzać z definicją w Windows; nieużywane są tylko po to.
        [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IFileDialog
        {
            [PreserveSig] int Show(IntPtr owner);
            void SetFileTypes(uint n, IntPtr types);
            void SetFileTypeIndex(uint i);
            void GetFileTypeIndex(out uint i);
            void Advise(IntPtr events, out uint cookie);
            void Unadvise(uint cookie);
            void SetOptions(uint o);
            void GetOptions(out uint o);
            void SetDefaultFolder(IShellItem item);
            void SetFolder(IShellItem item);
            void GetFolder(out IShellItem item);
            void GetCurrentSelection(out IShellItem item);
            void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
            void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
            void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
            void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetResult(out IShellItem item);
        }
    }
}
