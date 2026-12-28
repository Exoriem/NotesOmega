using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace NotesOmega
{
    /// Załączniki bez powtórek oraz paczki ZIP z wybranymi notatkami.
    partial class Store
    {
        // Suma kontrolna liczona jest tylko dla plików o tym samym rozmiarze.
        readonly Dictionary<string, string> hashes = new Dictionary<string, string>();
        Dictionary<string, long> sizes;

        static string Hash(string path)
        {
            using (var sha = SHA256.Create())
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 1 << 20))
                return BitConverter.ToString(sha.ComputeHash(fs));
        }
        string StoredHash(string path)
        {
            var fi = new FileInfo(path);
            var key = path + "|" + fi.Length + "|" + fi.LastWriteTimeUtc.Ticks;
            lock (hashes) if (hashes.TryGetValue(key, out var h)) return h;
            var n = Hash(path);
            lock (hashes) hashes[key] = n;
            return n;
        }
        /// Załączniki: jeden plik w każdym folderze o nazwie-kodzie.
        IEnumerable<string> Stored() => Directory.EnumerateDirectories(Files).Where(d => Regex.IsMatch(Path.GetFileName(d), "^[a-z0-9]{6,20}$"))
            .Select(d => Directory.EnumerateFiles(d).FirstOrDefault()).Where(f => f != null);

        // Inne rozszerzenie to inny plik, nawet przy tej samej zawartości (np. .txt i .bat).
        static bool SameExt(string a, string b) => string.Equals(Path.GetExtension(a), Path.GetExtension(b), StringComparison.OrdinalIgnoreCase);
        string FindSame(string src, string name)
        {
            var len = new FileInfo(src).Length;
            if (sizes == null) sizes = Stored().ToDictionary(f => f, f => new FileInfo(f).Length);
            string h = null;
            foreach (var f in sizes.Where(x => x.Value == len).Select(x => x.Key).ToList())
            {
                if (!File.Exists(f) || new FileInfo(f).Length != len) { sizes.Remove(f); continue; }
                if (!SameExt(f, name)) continue;
                if (h == null) h = Hash(src);
                if (StoredHash(f) == h) return f;
            }
            return null;
        }
        /// Ten sam plik dodany drugi raz wskazuje na kopię, która już jest.
        string Put(string src, string name, bool move)
        {
            var same = FindSame(src, SafeName(name));
            if (same != null) { if (move) File.Delete(src); return same; }
            var dst = Path.Combine(NewDir(), SafeName(name));
            if (move) File.Move(src, dst); else File.Copy(src, dst);
            File.SetAttributes(dst, FileAttributes.Normal);
            sizes[dst] = new FileInfo(dst).Length;
            return dst;
        }
        string Temp() => Path.Combine(Root, "dodawanie-" + Guid.NewGuid().ToString("N") + ".tmp");

        public object AddPath(string src)
        {
            var name = Path.GetFileName(src.TrimEnd('\\'));
            if (!Directory.Exists(src)) return Att(Put(src, name, false), name);
            var tmp = Temp(); // folder zapisujemy jako ZIP
            ZipFile.CreateFromDirectory(src, tmp, CompressionLevel.Fastest, true, Encoding.UTF8);
            return Att(Put(tmp, name + ".zip", true), name + ".zip");
        }
        public object AddBytes(string name, byte[] data)
        {
            var tmp = Temp();
            File.WriteAllBytes(tmp, data);
            return Att(Put(tmp, name, true), name);
        }
        static string Src(string path) => "https://files.notesomega.example/" + Path.GetFileName(Path.GetDirectoryName(path)) + "/" + Uri.EscapeDataString(Path.GetFileName(path));
        static object Att(string path, string name) => new Dictionary<string, object> { { "src", Src(path) }, { "name", SafeName(name) }, { "size", new FileInfo(path).Length } };

        public static object PathSizes(IEnumerable<string> paths) => paths.Select(p =>
        {
            try { return Directory.Exists(p) ? new DirectoryInfo(p).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length) : new FileInfo(p).Length; } catch { return 0L; }
        }).ToArray();

        static readonly Regex FullRef = new Regex("https://files\\.notesomega\\.example/([a-z0-9]{6,20})/[^\"\\\\]*", RegexOptions.Compiled);

        /// Łączy powtórki dodane wcześniej: najpierw przepisuje notatki, dopiero potem kasuje zbędne kopie.
        public object Dedupe(long maxBytes)
        {
            int count = 0; long bytes = 0;
            var groups = Stored().GroupBy(f => new FileInfo(f).Length).Where(g => g.Count() > 1).ToList();
            if (maxBytes > 0 && groups.Sum(g => g.Key * g.Count()) > maxBytes) return new Dictionary<string, object> { { "count", 0 }, { "bytes", 0L }, { "skipped", true } };
            var map = new Dictionary<string, string>();
            var drop = new List<string>();
            // Pliki otwarte w kartach zostają na swoim miejscu.
            var open = string.Concat(new[] { "session", "drafts", "layouts" }.Select(n => ReadDoc(n) ?? ""));
            foreach (var g in groups)
                foreach (var same in g.GroupBy(f => StoredHash(f) + Path.GetExtension(f).ToLowerInvariant()).Where(x => x.Count() > 1))
                {
                    var list = same.OrderBy(Directory.GetCreationTimeUtc).ToList();
                    foreach (var f in list.Skip(1))
                    {
                        var code = Path.GetFileName(Path.GetDirectoryName(f));
                        if (open.Contains(code)) continue;
                        map[code] = Src(list[0]); drop.Add(f);
                    }
                }
            if (map.Count > 0)
            {
                foreach (var n in Directory.GetFiles(Notes, "*.json").Concat(Directory.GetFiles(History, "*.json", SearchOption.AllDirectories)))
                {
                    var s = File.ReadAllText(n, Utf8);
                    var r = FullRef.Replace(s, m => map.TryGetValue(m.Groups[1].Value, out var to) ? to : m.Value);
                    if (r != s) AtomicWrite(n, r);
                }
                foreach (var f in drop) { var len = new FileInfo(f).Length; if (DeleteFileDir(Path.GetDirectoryName(f))) { count++; bytes += len; } }
                sizes = null;
            }
            return new Dictionary<string, object> { { "count", count }, { "bytes", bytes } };
        }

        public object ExportNotes(List<string> ids, string zipPath, string index)
        {
            var tmp = zipPath + ".tmp"; int missing = 0;
            try
            {
                using (var fs = new FileStream(tmp, FileMode.Create))
                using (var zip = new ZipArchive(fs, ZipArchiveMode.Create, false, Encoding.UTF8))
                {
                    using (var w = new StreamWriter(zip.CreateEntry("index.json").Open(), Utf8)) w.Write(index);
                    var codes = new HashSet<string>();
                    foreach (var id in ids)
                    {
                        var p = Path.Combine(Notes, Id(id) + ".json");
                        if (!File.Exists(p)) { missing++; continue; }
                        zip.CreateEntryFromFile(p, "notes/" + id + ".json");
                        var t = Path.Combine(Notes, id + ".txt");
                        if (File.Exists(t)) zip.CreateEntryFromFile(t, "notes/" + id + ".txt");
                        codes.UnionWith(Refs(File.ReadAllText(p, Utf8)));
                    }
                    foreach (var c in codes)
                    {
                        var d = Path.Combine(Files, c);
                        if (!Directory.Exists(d)) { missing++; continue; }
                        foreach (var f in Directory.GetFiles(d)) zip.CreateEntryFromFile(f, "files/" + c + "/" + Path.GetFileName(f), CompressionLevel.Fastest);
                    }
                }
                if (File.Exists(zipPath)) File.Delete(zipPath);
                File.Move(tmp, zipPath);
            }
            catch { try { File.Delete(tmp); } catch { } throw; }
            return missing;
        }

        /// Lista notatek z paczki, bez wgrywania czegokolwiek: do okna wyboru.
        public object ListPack(string zipPath)
        {
            using (var zip = ZipFile.Open(zipPath, ZipArchiveMode.Read, Encoding.UTF8))
            {
                var notes = PackNotes(zip).ToList();
                if (notes.Count == 0) throw new InvalidDataException("NOT_A_BACKUP");
                var ix = zip.GetEntry("index.json");
                return new Dictionary<string, object> { { "names", notes.Select(e => e.FullName).ToArray() }, { "notes", notes.Select(ReadEntry).ToArray() }, { "index", ix == null ? null : ReadEntry(ix) } };
            }
        }
        static IEnumerable<ZipArchiveEntry> PackNotes(ZipArchive zip) => zip.Entries.Where(e => Regex.IsMatch(e.FullName, "^notes/[A-Za-z0-9_-]+\\.json$"));

        /// Wczytuje wskazane notatki z paczki. Tylko ich pliki trafiają do magazynu (bez powtórek), a o dodaniu notatek decyduje interfejs.
        public object ReadPack(string zipPath, List<string> names)
        {
            using (var zip = ZipFile.Open(zipPath, ZipArchiveMode.Read, Encoding.UTF8))
            {
                var pick = new HashSet<string>(names);
                var notes = PackNotes(zip).Where(e => pick.Contains(e.FullName)).Select(ReadEntry).ToList();
                var need = new HashSet<string>(notes.SelectMany(Refs));
                var map = new Dictionary<string, string>();
                foreach (var e in zip.Entries)
                {
                    var m = Regex.Match(e.FullName, "^files/([a-z0-9]{6,20})/([^/\\\\]+)$");
                    if (!m.Success || !need.Contains(m.Groups[1].Value) || map.ContainsKey(m.Groups[1].Value)) continue;
                    var tmp = Temp();
                    e.ExtractToFile(tmp);
                    map[m.Groups[1].Value] = Src(Put(tmp, m.Groups[2].Value, true));
                }
                return notes.Select(s => FullRef.Replace(s, m => map.TryGetValue(m.Groups[1].Value, out var to) ? to : m.Value)).ToArray();
            }
        }
        static string ReadEntry(ZipArchiveEntry e) { using (var r = new StreamReader(e.Open(), Utf8)) return r.ReadToEnd(); }
    }
}
