using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace NotesOmega
{
    /// Dane na dysku:
    ///   index.json, settings.json, layouts.json, session.json, drafts.json
    ///   notes/<id>.json  - treść notatki      notes/<id>.txt - sam tekst (wyszukiwarka)
    ///   history/<id>/<czas>.json              files/<kod>/<nazwa pliku> - załączniki
    partial class Store
    {
        public readonly string Root;
        string Notes => Path.Combine(Root, "notes");
        string History => Path.Combine(Root, "history");
        public string Files => Path.Combine(Root, "files");
        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
        static readonly string[] Docs = { "index", "settings", "layouts", "session", "drafts" };
        readonly ConcurrentDictionary<string, string> texts = new ConcurrentDictionary<string, string>();
        bool textsLoaded;

        public Store(string root)
        {
            Root = root;
            foreach (var d in new[] { root, Notes, History, Files }) Directory.CreateDirectory(d);
            foreach (var f in Directory.GetFiles(root, "dodawanie-*.tmp")) try { File.Delete(f); } catch { } // po przerwanym dodawaniu
        }

        public static void AtomicWrite(string path, string content)
        {
            var tmp = path + ".tmp";
            using (var fs = new FileStream(tmp, FileMode.Create, FileAccess.Write))
            {
                var b = Utf8.GetBytes(content);
                fs.Write(b, 0, b.Length);
                fs.Flush(true);
            }
            if (File.Exists(path))
            {
                try { File.Replace(tmp, path, null, true); return; }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                File.Copy(tmp, path, true); File.Delete(tmp);
            }
            else File.Move(tmp, path);
        }

        static string Id(string id)
        {
            if (id == null || !Regex.IsMatch(id, "^[A-Za-z0-9_-]{1,64}$")) throw new ArgumentException("id");
            return id;
        }
        static string ReadOrNull(string p) => File.Exists(p) ? File.ReadAllText(p, Utf8) : null;

        public string ReadDoc(string name)
        {
            if (!Docs.Contains(name)) throw new ArgumentException("name");
            return ReadOrNull(Path.Combine(Root, name + ".json"));
        }
        public void WriteDoc(string name, string json)
        {
            if (!Docs.Contains(name)) throw new ArgumentException("name");
            AtomicWrite(Path.Combine(Root, name + ".json"), json);
        }
        /// Uszkodzony plik zostaje obok jako .uszkodzony - nigdy nie jest kasowany po cichu.
        public void Quarantine(string name)
        {
            if (!Docs.Contains(name)) throw new ArgumentException("name");
            var p = Path.Combine(Root, name + ".json");
            if (File.Exists(p)) File.Copy(p, p + "." + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".uszkodzony", true);
        }

        public string ReadNote(string id) => ReadOrNull(Path.Combine(Notes, Id(id) + ".json"));

        public void WriteNote(string id, string json, string text, bool snapshot)
        {
            var p = Path.Combine(Notes, Id(id) + ".json");
            if (snapshot && File.Exists(p))
            {
                var dir = Path.Combine(History, id);
                var last = Directory.Exists(dir) ? Directory.GetFiles(dir, "*.json").OrderBy(x => x).LastOrDefault() : null;
                if (last == null || (DateTime.Now - Stamp(last)).TotalMinutes >= 10)
                {
                    Directory.CreateDirectory(dir);
                    File.Copy(p, Path.Combine(dir, DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".json"), true);
                    foreach (var old in Directory.GetFiles(dir, "*.json").OrderByDescending(x => x).Skip(40)) File.Delete(old);
                }
            }
            AtomicWrite(p, json);
            File.WriteAllText(Path.Combine(Notes, id + ".txt"), text ?? "", Utf8);
            texts[id] = Fold(text ?? "");
        }
        static DateTime Stamp(string file) =>
            DateTime.TryParseExact(Path.GetFileNameWithoutExtension(file), "yyyyMMdd-HHmmss", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : DateTime.MinValue;

        public object ListHistory(string id)
        {
            var dir = Path.Combine(History, Id(id));
            if (!Directory.Exists(dir)) return new object[0];
            return Directory.GetFiles(dir, "*.json").OrderByDescending(x => x).Select(f => (object)new Dictionary<string, object> {
                {"id", Path.GetFileNameWithoutExtension(f)}, {"time", Stamp(f).ToString("yyyy-MM-ddTHH:mm:ss")}, {"size", new FileInfo(f).Length}
            }).ToArray();
        }
        public string ReadHistory(string id, string ts) => ReadOrNull(Path.Combine(History, Id(id), Id(ts) + ".json"));

        public object[] AllNotes() => Directory.GetFiles(Notes, "*.json").Select(f => (object)File.ReadAllText(f, Utf8)).ToArray();

        static readonly Regex RefRx = new Regex("https://files\\.notesomega\\.example/([a-z0-9]{6,20})/", RegexOptions.Compiled);
        static IEnumerable<string> Refs(string s) => RefRx.Matches(s).Cast<Match>().Select(m => m.Groups[1].Value);

        HashSet<string> UsedFiles()
        {
            var used = new HashSet<string>();
            foreach (var f in Directory.EnumerateFiles(Notes, "*.json").Concat(Directory.EnumerateFiles(History, "*.json", SearchOption.AllDirectories)))
                used.UnionWith(Refs(File.ReadAllText(f, Utf8)));
            return used;
        }

        /// Trwałe usunięcie notatek z kosza razem z załącznikami, których nie używa już żadna inna notatka.
        public void Purge(IEnumerable<string> ids)
        {
            var cand = new HashSet<string>();
            foreach (var id in ids)
            {
                var p = Path.Combine(Notes, Id(id) + ".json");
                if (File.Exists(p)) { cand.UnionWith(Refs(File.ReadAllText(p, Utf8))); File.Delete(p); }
                File.Delete(Path.Combine(Notes, id + ".txt"));
                var h = Path.Combine(History, id);
                if (Directory.Exists(h))
                {
                    foreach (var f in Directory.GetFiles(h, "*.json")) cand.UnionWith(Refs(File.ReadAllText(f, Utf8)));
                    Directory.Delete(h, true);
                }
                texts.TryRemove(id, out _);
            }
            if (cand.Count == 0) return;
            cand.ExceptWith(UsedFiles());
            foreach (var c in cand) DeleteFileDir(Path.Combine(Files, c));
        }
        static bool DeleteFileDir(string d)
        {
            try { if (Directory.Exists(d)) { Directory.Delete(d, true); return true; } } catch (IOException) { } catch (UnauthorizedAccessException) { }
            return false;
        }

        public object Unused(bool delete)
        {
            var used = UsedFiles(); long bytes = 0; int n = 0;
            foreach (var d in Directory.GetDirectories(Files))
            {
                var name = Path.GetFileName(d);
                // Tylko katalogi nazwane jak nasze; świeże (24 h) mogą być jeszcze potrzebne po Ctrl+Z.
                if (!Regex.IsMatch(name, "^[a-z0-9]{6,20}$") || used.Contains(name) || (DateTime.Now - Directory.GetCreationTime(d)).TotalHours < 24) continue;
                var size = Directory.GetFiles(d).Sum(f => new FileInfo(f).Length);
                if (delete && !DeleteFileDir(d)) continue;
                bytes += size; n++;
            }
            return new Dictionary<string, object> { { "count", n }, { "bytes", bytes } };
        }
        public object Stats() => new Dictionary<string, object> {
            {"files", Directory.EnumerateFiles(Files, "*", SearchOption.AllDirectories).Count()},
            {"bytes", new DirectoryInfo(Root).EnumerateFiles("*", SearchOption.AllDirectories).Sum(f => f.Length)}
        };

        // ---- wyszukiwanie ----
        public static string Fold(string s)
        {
            var c = s.ToCharArray();
            for (int i = 0; i < c.Length; i++)
            {
                var ch = c[i];
                if (ch < 128) { if (ch >= 'A' && ch <= 'Z') c[i] = (char)(ch + 32); continue; }
                ch = char.ToLowerInvariant(ch);
                if (ch == 'ł') { c[i] = 'l'; continue; }
                if (ch >= 0xC0 && ch < 0x250) { var n = ch.ToString().Normalize(NormalizationForm.FormD); ch = n[0]; }
                c[i] = ch;
            }
            return new string(c);
        }
        public object Search(string q)
        {
            if (!textsLoaded)
            {
                foreach (var f in Directory.EnumerateFiles(Notes, "*.txt"))
                    texts.TryAdd(Path.GetFileNameWithoutExtension(f), Fold(File.ReadAllText(f, Utf8)));
                textsLoaded = true;
            }
            var words = Fold(q).Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            var res = new List<object>();
            if (words.Length == 0) return res;
            foreach (var kv in texts)
            {
                if (!words.All(w => kv.Value.Contains(w))) continue;
                int at = kv.Value.IndexOf(words[0], StringComparison.Ordinal);
                string full; try { full = File.ReadAllText(Path.Combine(Notes, kv.Key + ".txt"), Utf8); } catch { continue; }
                int from = Math.Min(Math.Max(0, at - 30), full.Length), len = Math.Min(140, full.Length - from);
                res.Add(new Dictionary<string, object> { { "id", kv.Key }, { "snippet", (from > 0 ? "…" : "") + full.Substring(from, len).Replace('\n', ' ') } });
                if (res.Count >= 200) break;
            }
            return res;
        }

        // ---- załączniki ----
        static readonly Random Rnd = new Random();
        string NewDir()
        {
            const string abc = "abcdefghijkmnpqrstuvwxyz23456789";
            while (true)
            {
                string c; lock (Rnd) c = new string(Enumerable.Range(0, 10).Select(_ => abc[Rnd.Next(abc.Length)]).ToArray());
                var d = Path.Combine(Files, c);
                if (!Directory.Exists(d)) { Directory.CreateDirectory(d); return d; }
            }
        }
        static string SafeName(string n)
        {
            n = string.Concat((n ?? "").Select(ch => Path.GetInvalidFileNameChars().Contains(ch) || ch == '%' || ch == '#' ? '_' : ch)).Trim(' ', '.');
            if (n.Length > 120) n = n.Substring(0, 100) + Path.GetExtension(n);
            return n.Length == 0 ? "plik" : n;
        }
        public string Resolve(string src)
        {
            var u = new Uri(src);
            if (u.Host != "files.notesomega.example") throw new ArgumentException("src");
            var p = Path.GetFullPath(Path.Combine(Files, Uri.UnescapeDataString(u.AbsolutePath.TrimStart('/')).Replace('/', '\\')));
            if (!p.StartsWith(Path.GetFullPath(Files) + "\\", StringComparison.OrdinalIgnoreCase)) throw new ArgumentException("src");
            return p;
        }

        // ---- kopia zapasowa ----
        public void Backup(string zipPath)
        {
            var tmp = zipPath + ".tmp";
            using (var fs = new FileStream(tmp, FileMode.Create))
            using (var zip = new ZipArchive(fs, ZipArchiveMode.Create, false, Encoding.UTF8))
                foreach (var f in Directory.EnumerateFiles(Root, "*", SearchOption.AllDirectories))
                {
                    if ((f.EndsWith(".tmp") && !f.StartsWith(Files)) || string.Equals(f, zipPath, StringComparison.OrdinalIgnoreCase)) continue;
                    var rel = f.Substring(Root.TrimEnd('\\').Length + 1).Replace('\\', '/');
                    zip.CreateEntryFromFile(f, rel, rel.StartsWith("files/") ? CompressionLevel.Fastest : CompressionLevel.Optimal);
                }
            if (File.Exists(zipPath)) File.Delete(zipPath);
            File.Move(tmp, zipPath);
        }
        /// Dokłada notatki i pliki z kopii; istniejących nie nadpisuje. Zwraca index.json z kopii i listę dodanych notatek.
        public object Restore(string zipPath)
        {
            var added = new List<object>(); string index = null;
            var baseDir = Path.GetFullPath(Root) + "\\";
            using (var zip = ZipFile.Open(zipPath, ZipArchiveMode.Read, Encoding.UTF8))
            {
                if (!zip.Entries.Any(e => e.FullName.StartsWith("notes/") || e.FullName == "index.json")) throw new InvalidDataException("NOT_A_BACKUP");
                foreach (var e in zip.Entries)
                {
                    var n = e.FullName;
                    if (n == "index.json") { using (var r = new StreamReader(e.Open(), Utf8)) index = r.ReadToEnd(); continue; }
                    if (n.EndsWith("/") || !(n.StartsWith("notes/") || n.StartsWith("history/") || n.StartsWith("files/"))) continue;
                    var dst = Path.GetFullPath(Path.Combine(Root, n));
                    if (!dst.StartsWith(baseDir, StringComparison.OrdinalIgnoreCase) || File.Exists(dst)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(dst));
                    e.ExtractToFile(dst);
                    if (n.StartsWith("notes/") && n.EndsWith(".json")) added.Add(File.ReadAllText(dst, Utf8));
                }
            }
            textsLoaded = false; sizes = null;
            return new Dictionary<string, object> { { "index", index }, { "added", added } };
        }

        // ---- zwykłe pliki tekstowe ----
        public static object ReadText(string path, string forced)
        {
            var fi = new FileInfo(path);
            var r = new Dictionary<string, object> { { "path", fi.FullName }, { "name", fi.Name }, { "size", fi.Length }, { "mtime", Mtime(fi) }, { "readonly", fi.IsReadOnly } };
            if (fi.Length > 50L * 1024 * 1024) { r["tooBig"] = true; return r; }
            byte[] b;
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { b = new byte[fs.Length]; int o = 0, n; while (o < b.Length && (n = fs.Read(b, o, b.Length - o)) > 0) o += n; }
            string enc = forced, text;
            if (enc == null)
            {
                if (b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF) enc = "utf-8-bom";
                else if (b.Length >= 2 && b[0] == 0xFF && b[1] == 0xFE) enc = "utf-16le";
                else if (b.Length >= 2 && b[0] == 0xFE && b[1] == 0xFF) enc = "utf-16be";
                else if (Array.IndexOf(b, (byte)0, 0, Math.Min(b.Length, 8000)) >= 0) { r["binary"] = true; return r; }
                else { try { new UTF8Encoding(false, true).GetCharCount(b); enc = "utf-8"; } catch (DecoderFallbackException) { enc = "windows-1250"; } }
            }
            var e = Enc(enc);
            var pre = e.GetPreamble();
            int skip = pre.Length > 0 && b.Length >= pre.Length && pre.SequenceEqual(b.Take(pre.Length)) ? pre.Length : 0;
            text = e.GetString(b, skip, b.Length - skip);
            int crlf = 0, lf = 0;
            for (int i = 0; i < text.Length; i++) if (text[i] == '\n') { if (i > 0 && text[i - 1] == '\r') crlf++; else lf++; }
            r["encoding"] = enc; r["eol"] = crlf + lf == 0 || crlf >= lf ? "CRLF" : "LF";
            r["text"] = text.Replace("\r\n", "\n").Replace('\r', '\n');
            return r;
        }
        static Encoding Enc(string n)
        {
            switch (n)
            {
                case "utf-8": return new UTF8Encoding(false);
                case "utf-8-bom": return new UTF8Encoding(true);
                case "utf-16le": return new UnicodeEncoding(false, true);
                case "utf-16be": return new UnicodeEncoding(true, true);
                case "windows-1250": return Encoding.GetEncoding(1250);
                case "windows-1252": return Encoding.GetEncoding(1252);
                case "iso-8859-2": return Encoding.GetEncoding(28592);
                default: throw new ArgumentException("encoding");
            }
        }
        static string Mtime(FileInfo f) => f.LastWriteTimeUtc.Ticks.ToString();
        public static object StatFile(string p) { var f = new FileInfo(p); return f.Exists ? Mtime(f) : null; }

        public static object WriteText(string path, string text, string enc, string eol)
        {
            if (eol == "CRLF") text = text.Replace("\n", "\r\n");
            var e = Enc(enc);
            var body = e.GetBytes(text);
            // Znaki spoza starego kodowania zamieniłyby się w "?" - wtedy zapisujemy w UTF-8.
            if (e.GetString(body) != text) { enc = "utf-8"; e = Enc(enc); body = e.GetBytes(text); }
            var data = e.GetPreamble().Concat(body).ToArray();
            var tmp = path + ".~nomega";
            if (File.Exists(path))
            {
                // File.Replace zachowuje uprawnienia i atrybuty oryginału.
                try { File.WriteAllBytes(tmp, data); File.Replace(tmp, path, null, true); }
                catch (Exception x) when (x is IOException || x is UnauthorizedAccessException || x is PlatformNotSupportedException)
                {
                    try { File.WriteAllBytes(path, data); } finally { try { File.Delete(tmp); } catch { } }
                }
            }
            else File.WriteAllBytes(path, data);
            return new Dictionary<string, object> { { "path", path }, { "name", Path.GetFileName(path) }, { "mtime", Mtime(new FileInfo(path)) }, { "encoding", enc } };
        }
    }
}
