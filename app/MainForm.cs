using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Text;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace NotesOmega
{
    class MainForm : Form
    {
        const string AppHost = "https://app.notesomega.example/";
        const string FilesHost = "files.notesomega.example";
        readonly HostConfig cfg;
        Store store;
        readonly WebView2 web;
        readonly List<string> startFiles;
        WebAssets assets;
        NotifyIcon tray;
        bool uiReady, reallyExit, closing, startHidden;
        Task io = Task.CompletedTask;
        Size normal;
        bool fixing, wasMin;
        FormWindowState lastState = FormWindowState.Normal;

        bool En => (cfg.Lang != "" ? cfg.Lang : System.Globalization.CultureInfo.CurrentUICulture.TwoLetterISOLanguageName) != "pl"; // zanim jest wybór: język Windows
        string L(string pl, string en) => En ? en : pl;

        public MainForm(HostConfig cfg, List<string> files, bool hidden)
        {
            this.cfg = cfg; startFiles = files; startHidden = hidden && cfg.Tray;
            Text = "NotesOmega";
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            MinimumSize = new Size(520, 380);
            BackColor = ParseColor(cfg.Back);
            StartPosition = FormStartPosition.Manual;
            var b = new Rectangle(cfg.X, cfg.Y, Math.Max(cfg.W, 520), Math.Max(cfg.H, 380));
            if (cfg.X == int.MinValue || !Screen.AllScreens.Any(s => { var r = Rectangle.Intersect(s.WorkingArea, b); return r.Width > 120 && r.Height > 60; }))
            {
                var wa = Screen.PrimaryScreen.WorkingArea;
                b.Width = Math.Min(b.Width, wa.Width); b.Height = Math.Min(b.Height, wa.Height);
                b.X = wa.X + (wa.Width - b.Width) / 2; b.Y = wa.Y + (wa.Height - b.Height) / 2;
            }
            Bounds = b; normal = b.Size;
            if (cfg.Maximized) lastState = FormWindowState.Maximized;
            TopMost = cfg.Top;
            if (cfg.Maximized) WindowState = FormWindowState.Maximized;
            web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            Controls.Add(web);
            if (startHidden) { ShowInTaskbar = false; Opacity = 0; }
        }

        static Color ParseColor(string s) { try { return ColorTranslator.FromHtml(s); } catch { return Color.FromArgb(38, 39, 43); } }

        protected override async void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try { store = new Store(cfg.DataDir); }
            catch (Exception ex)
            {
                MessageBox.Show(this, L("Nie mogę otworzyć folderu z notatkami:\n", "Cannot open the notes folder:\n") + cfg.DataDir + "\n\n" + ex.Message, "NotesOmega", MessageBoxButtons.OK, MessageBoxIcon.Error);
                using (var d = new FolderBrowserDialog { Description = L("Wskaż folder na notatki", "Choose a notes folder") })
                {
                    if (d.ShowDialog(this) != DialogResult.OK) { reallyExit = true; Close(); return; }
                    cfg.DataDir = d.SelectedPath; store = new Store(cfg.DataDir); cfg.Save();
                }
            }
            SetupTray();
            RegisterHotkey();
            try { await InitWeb(); }
            catch (WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show(this, L("Brakuje składnika Microsoft Edge WebView2 (zwykle jest już w Windows). Otworzyć stronę pobierania?", "Microsoft Edge WebView2 is missing. Open the download page?"), "NotesOmega", MessageBoxButtons.YesNo) == DialogResult.Yes)
                    Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");
                reallyExit = true; Close();
            }
            catch (Exception ex)
            {
                Program.LogError(ex);
                MessageBox.Show(this, ex.Message, "NotesOmega", MessageBoxButtons.OK, MessageBoxIcon.Error);
                reallyExit = true; Close();
            }
        }

        async Task InitWeb()
        {
            var bin = Path.Combine(HostConfig.Home, "bin");
            var loader = Path.Combine(bin, "WebView2Loader.dll");
            var data = Program.Resource("WebView2Loader.dll");
            if (!File.Exists(loader) || new FileInfo(loader).Length != data.Length) { Directory.CreateDirectory(bin); File.WriteAllBytes(loader, data); }
            CoreWebView2Environment.SetLoaderDllFolderPath(bin);
            var opt = new CoreWebView2EnvironmentOptions("--disable-background-networking --disable-features=msSmartScreenProtection,Translate") { Language = En ? "en-US" : "pl" };
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(HostConfig.Home, "webview"), opt);
            await web.EnsureCoreWebView2Async(env);
            var core = web.CoreWebView2;
            var s = core.Settings;
            s.AreDevToolsEnabled = false; s.IsStatusBarEnabled = false; s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsZoomControlEnabled = false; s.IsPinchZoomEnabled = false; s.IsSwipeNavigationEnabled = false;
            s.IsGeneralAutofillEnabled = false; s.IsPasswordAutosaveEnabled = false;
            assets = new WebAssets();
            core.AddWebResourceRequestedFilter(AppHost + "*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (o, a) =>
            {
                var path = new Uri(a.Request.Uri).AbsolutePath.TrimStart('/');
                if (path == "") path = "index.html";
                var body = assets.Get(path);
                a.Response = body == null
                    ? env.CreateWebResourceResponse(null, 404, "Not Found", "")
                    : env.CreateWebResourceResponse(new MemoryStream(body), 200, "OK", "Content-Type: " + WebAssets.Mime(path) + "\nCache-Control: no-cache");
            };
            core.SetVirtualHostNameToFolderMapping(FilesHost, store.Files, CoreWebView2HostResourceAccessKind.Allow);
            core.NavigationStarting += (o, a) => { if (!a.Uri.StartsWith(AppHost)) { a.Cancel = true; OpenUrl(a.Uri); } };
            core.FrameNavigationStarting += (o, a) => { if (!(a.Uri.StartsWith("https://" + FilesHost + "/") || a.Uri.StartsWith("about:") || a.Uri.StartsWith("chrome-extension:"))) a.Cancel = true; };
            core.NewWindowRequested += (o, a) => { a.Handled = true; OpenUrl(a.Uri); };
            core.DownloadStarting += (o, a) => a.Cancel = true;
            core.PermissionRequested += (o, a) => a.State = a.PermissionKind == CoreWebView2PermissionKind.ClipboardRead ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
            core.WebMessageReceived += OnMessage;
            core.ProcessFailed += (o, a) =>
            {
                Program.LogError(new Exception("WebView2: " + a.ProcessFailedKind));
                if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited || a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                    BeginInvoke((Action)(() => { try { core.Reload(); } catch { } }));
                else if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) { reallyExit = true; Application.Restart(); }
            };
            core.Navigate(AppHost + "index.html");
        }

        static void OpenUrl(string u)
        {
            if (Uri.TryCreate(u, UriKind.Absolute, out var x) && (x.Scheme == "http" || x.Scheme == "https" || x.Scheme == "mailto") && !x.Host.EndsWith("notesomega.example"))
                try { Process.Start(new ProcessStartInfo(x.AbsoluteUri) { UseShellExecute = true }); } catch { }
        }

        // ---------- komunikacja z interfejsem ----------
        void Emit(string ev, object data = null)
        {
            if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(Json.Str(new Dictionary<string, object> { { "ev", ev }, { "data", data } }));
        }
        void Reply(object id, object result, string err)
        {
            Action a = () => { if (web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(Json.Str(new Dictionary<string, object> { { "id", id }, { "r", result }, { "err", err } })); };
            if (IsDisposed) return;
            try { if (InvokeRequired) BeginInvoke(a); else a(); } catch (InvalidOperationException) { }
        }

        async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(AppHost)) return;
            object id = null;
            try
            {
                var d = (Dictionary<string, object>)Json.Parse(e.WebMessageAsJson);
                id = d["id"];
                var a = (object[])d["a"];
                var m = (string)d["m"];
                List<string> paths = null;
                if (m == "drop.paths") paths = e.AdditionalObjects.OfType<CoreWebView2File>().Select(f => f.Path).ToList();
                object r;
                if (Ui(m, a, paths, out var uiResult)) r = uiResult is Task<object> t ? await t : uiResult;
                else r = await Queue(() => Io(m, a, paths));
                Reply(id, r, null);
            }
            catch (Exception ex)
            {
                if (ex is AggregateException ag) ex = ag.InnerException;
                Reply(id, null, ex.Message);
            }
        }

        /// Operacje na dysku idą po kolei w tle, żeby okno nigdy nie czekało.
        Task<object> Queue(Func<object> f)
        {
            var t = io.ContinueWith(_ => f(), TaskScheduler.Default);
            io = t.ContinueWith(x => { var ignored = x.Exception; }, TaskScheduler.Default);
            return t;
        }

        static string S(object[] a, int i) => i < a.Length ? a[i] as string : null;
        static bool B(object[] a, int i) => i < a.Length && Equals(a[i], true);
        static List<string> Ls(object o) => ((object[])o).Cast<string>().ToList();

        object Io(string m, object[] a, List<string> dropped)
        {
            switch (m)
            {
                case "boot":
                    return new Dictionary<string, object> {
                        {"settings", store.ReadDoc("settings")}, {"index", store.ReadDoc("index")}, {"layouts", store.ReadDoc("layouts")},
                        {"session", store.ReadDoc("session")}, {"drafts", store.ReadDoc("drafts")}, {"dataDir", store.Root}, {"portable", HostConfig.Portable},
                        {"max", cfg.Maximized}, {"top", cfg.Top}, {"tray", cfg.Tray}, {"hotkey", cfg.Hotkey}, {"files", startFiles.ToArray()},
                        {"version", Application.ProductVersion}, {"home", HostConfig.Home}, {"docs", Docs}
                    };
                case "doc.write": store.WriteDoc(S(a, 0), S(a, 1)); return true;
                case "doc.quarantine": store.Quarantine(S(a, 0)); return true;
                case "note.read": return store.ReadNote(S(a, 0));
                case "note.write": store.WriteNote(S(a, 0), S(a, 1), S(a, 2), B(a, 3)); return true;
                case "note.purge": store.Purge(Ls(a[0])); return true;
                case "note.all": return store.AllNotes();
                case "note.search": return store.Search(S(a, 0));
                case "history.list": return store.ListHistory(S(a, 0));
                case "history.read": return store.ReadHistory(S(a, 0), S(a, 1));
                case "file.read": return Store.ReadText(S(a, 0), S(a, 1));
                case "file.write": return Store.WriteText(S(a, 0), S(a, 1), S(a, 2), S(a, 3));
                case "file.stat": return Ls(a[0]).Select(p => { try { return Store.StatFile(p); } catch { return null; } }).ToArray();
                case "att.paths":
                    return Ls(a[0]).Where(p => !string.IsNullOrEmpty(p)).Select(store.AddPath).ToArray();
                case "att.bytes": return store.AddBytes(S(a, 0), Convert.FromBase64String(S(a, 1)));
                case "path.sizes": return Store.PathSizes(Ls(a[0]));
                case "att.dedupe": return store.Dedupe(Convert.ToInt64(a[0]));
                case "pack.write": return store.ExportNotes(Ls(a[0]), S(a, 1), S(a, 2));
                case "pack.list": return store.ListPack(S(a, 0));
                case "pack.read": return store.ReadPack(S(a, 0), Ls(a[1]));
                case "att.base64": return Convert.ToBase64String(File.ReadAllBytes(store.Resolve(S(a, 0))));
                case "att.thumbPut": Thumbs.Put(store.Resolve(S(a, 0)), Convert.FromBase64String(S(a, 1))); return true;
                case "att.path": return store.Resolve(S(a, 0));
                case "att.stats": return store.Stats();
                case "att.unused": return store.Unused(B(a, 0));
                case "att.copyTo":
                    {
                        var dir = S(a, 1); Directory.CreateDirectory(dir);
                        var used = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        return Ls(a[0]).Select(src =>
                        {
                            var p = store.Resolve(src); string n = Path.GetFileName(p), b = Path.GetFileNameWithoutExtension(n); int i = 2;
                            while (!used.Add(n)) n = b + "-" + i++ + Path.GetExtension(p);
                            File.Copy(p, Path.Combine(dir, n), true); return n;
                        }).ToArray();
                    }
                case "text.write": File.WriteAllText(S(a, 0), S(a, 1), new System.Text.UTF8Encoding(false)); return true;
            }
            throw new ArgumentException("Unknown: " + m);
        }

        /// Metody wymagające wątku okna. Zwraca false, jeśli to metoda dyskowa.
        bool Ui(string m, object[] a, List<string> dropped, out object r)
        {
            r = true;
            switch (m)
            {
                case "mem.trim": TrimMemory(); return true;
                case "att.thumb": r = Thumbs.Get(store.Resolve(S(a, 0))); return true;
                case "ready":
                    Task.Run(() => Thumbs.Clean(store.Files));
                    uiReady = true; web.DefaultBackgroundColor = BackColor;
                    if (startHidden) HideToTray();
                    return true;
                case "win.min": WindowState = FormWindowState.Minimized; return true;
                case "win.max": WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized; return true;
                case "win.close": Close(); return true;
                case "win.top": TopMost = cfg.Top = B(a, 0); cfg.Save(); return true;
                // Przesuwanie okna (HTCAPTION) albo zmiana wysokości od góry (HTTOP) - dalej prowadzi to sam Windows.
                case "win.grab": { var hit = (IntPtr)(B(a, 0) ? 12 : 2); BeginInvoke((Action)(() => { ReleaseCapture(); PostMessage(Handle, 0xA1, hit, IntPtr.Zero); })); return true; }
                case "win.back":
                    cfg.Back = S(a, 0); BackColor = ParseColor(cfg.Back); cfg.Lang = S(a, 1); cfg.Save(); SetupTray(); return true;
                case "win.focus": Reveal(); return true;
                case "exit": reallyExit = true; BeginInvoke((Action)Close); return true;
                case "exit.cancel": closing = quitFromTray = false; return true;
                case "url": OpenUrl(S(a, 0)); return true;
                case "fonts": using (var f = new InstalledFontCollection()) r = f.Families.Select(x => x.Name).Where(x => x != "").ToArray(); return true;
                case "zoom": web.ZoomFactor = Math.Max(0.6, Math.Min(2, Convert.ToDouble(a[0]))); return true;
                case "tray": cfg.Tray = B(a, 0); cfg.Save(); SetupTray(); return true;
                case "hotkey": cfg.Hotkey = S(a, 0) ?? ""; cfg.Save(); r = RegisterHotkey(); return true;

                case "open.dialog":
                    using (var d = new OpenFileDialog { Multiselect = !B(a, 1), Title = "NotesOmega", Filter = S(a, 0) ?? L("Wszystkie pliki", "All files") + "|*.*", InitialDirectory = Docs })
                        r = d.ShowDialog(this) == DialogResult.OK ? d.FileNames : new string[0];
                    return true;
                case "save.dialog":
                    using (var d = new SaveFileDialog { FileName = CleanName(S(a, 0)), Filter = S(a, 1) ?? L("Wszystkie pliki", "All files") + "|*.*", InitialDirectory = Directory.Exists(S(a, 2)) ? S(a, 2) : Docs, AddExtension = true })
                        r = d.ShowDialog(this) == DialogResult.OK ? d.FileName : null;
                    return true;
                case "folder.dialog": r = FolderPicker.Pick(this, Directory.Exists(S(a, 0)) ? S(a, 0) : Docs, L("Wybierz folder", "Choose a folder")); return true;
                case "att.open":
                    Process.Start(new ProcessStartInfo(store.Resolve(S(a, 0))) { UseShellExecute = true }); return true;
                case "att.reveal": Explore(store.Resolve(S(a, 0))); return true;
                case "path.reveal": Explore(S(a, 0)); return true;
                case "att.export":
                    {
                        var src = store.Resolve(S(a, 0)); var ext = Path.GetExtension(src);
                        using (var d = new SaveFileDialog { FileName = string.IsNullOrEmpty(S(a, 1)) ? Path.GetFileName(src) : CleanName(S(a, 1)), Filter = (ext == "" ? "" : "*" + ext + "|*" + ext + "|") + L("Wszystkie pliki", "All files") + "|*.*" })
                            if (d.ShowDialog(this) == DialogResult.OK) File.Copy(src, d.FileName, true); else r = false;
                        return true;
                    }
                case "att.copy":
                    {
                        var src = store.Resolve(S(a, 0)); var data = new DataObject();
                        data.SetFileDropList(new System.Collections.Specialized.StringCollection { src });
                        if (B(a, 1)) try { using (var img = Image.FromFile(src)) data.SetImage(new Bitmap(img)); } catch { }
                        Clipboard.SetDataObject(data, true); return true;
                    }
                case "clip.paths": r = Clipboard.ContainsFileDropList() ? Clipboard.GetFileDropList().Cast<string>().ToArray() : new string[0]; return true;
                case "drop.paths": r = dropped; return true;
                case "att.fetch": r = Fetch(S(a, 0)); return true;
                case "pdf": r = Pdf(S(a, 0)); return true;
                case "backup": { var p = S(a, 0); r = Queue(() => { store.Backup(p); return true; }); return true; }
                case "restore": { var p = S(a, 0); r = Queue(() => store.Restore(p)); return true; }
                case "data.reveal": Process.Start("explorer.exe", "\"" + store.Root + "\""); return true;
                case "data.change":
                    using (var d = new FolderBrowserDialog { Description = L("Wskaż folder na notatki. Obecne notatki zostaną tam skopiowane, jeśli folder jest pusty.", "Choose the notes folder. Current notes are copied there if it is empty."), SelectedPath = store.Root })
                    {
                        if (d.ShowDialog(this) != DialogResult.OK || Same(d.SelectedPath, store.Root)) { r = null; return true; }
                        var dst = d.SelectedPath;
                        if (dst.StartsWith(store.Root.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase)) throw new Exception(L("Nowy folder nie może leżeć wewnątrz obecnego.", "The new folder cannot be inside the current one."));
                        // Niepusty folder, który nie jest nasz: zakładamy w nim podfolder.
                        if (Directory.EnumerateFileSystemEntries(dst).Any() && !File.Exists(Path.Combine(dst, "index.json"))) dst = Path.Combine(dst, "NotesOmega");
                        r = Queue(() =>
                        {
                            if (!File.Exists(Path.Combine(dst, "index.json"))) CopyDir(store.Root, dst);
                            return dst;
                        });
                        return true;
                    }
                case "data.switch": cfg.DataDir = S(a, 0); cfg.Save(); reallyExit = true; BeginInvoke((Action)Restart); return true;
                case "restart": reallyExit = true; BeginInvoke((Action)Restart); return true;
                case "shell.get": r = new Dictionary<string, object> { { "menu", ShellMenu(null) }, { "auto", AutoStart(null) } }; return true;
                case "shell.menu": r = ShellMenu(B(a, 0)); return true;
                case "shell.auto": r = AutoStart(B(a, 0)); return true;
            }
            r = null;
            return false;
        }

        void Restart()
        {
            // Nowa kopia startuje dopiero po zwolnieniu blokady przez tę.
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 2 127.0.0.1 >nul & start \"\" \"" + Application.ExecutablePath + "\"") { CreateNoWindow = true, UseShellExecute = false });
            Close();
        }
        static bool Same(string a, string b) => string.Equals(Path.GetFullPath(a).TrimEnd('\\'), Path.GetFullPath(b).TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        static void CopyDir(string a, string b)
        {
            Directory.CreateDirectory(b);
            foreach (var f in Directory.GetFiles(a)) File.Copy(f, Path.Combine(b, Path.GetFileName(f)), false);
            foreach (var d in Directory.GetDirectories(a)) CopyDir(d, Path.Combine(b, Path.GetFileName(d)));
        }
        /// Bez wskazanego folderu Windows otwiera okno tam, skąd wystartował program, czyli czasem w System32.
        static string Docs => Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        static string CleanName(string n) => string.Concat((n ?? "").Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '_' : c)).Trim();
        static void Explore(string p) { if (File.Exists(p)) Process.Start("explorer.exe", "/select,\"" + p + "\""); }

        /// Obrazek z wklejonej strony zapisujemy lokalnie, żeby nie zniknął z notatki.
        async Task<object> Fetch(string url)
        {
            var u = new Uri(url);
            if (u.Scheme != "http" && u.Scheme != "https") throw new ArgumentException("url");
            System.Net.ServicePointManager.SecurityProtocol = System.Net.SecurityProtocolType.Tls12 | (System.Net.SecurityProtocolType)12288;
            using (var c = new HttpClient { Timeout = TimeSpan.FromSeconds(20), MaxResponseContentBufferSize = 25 * 1024 * 1024 })
            {
                c.DefaultRequestHeaders.UserAgent.ParseAdd("Mozilla/5.0 (Windows NT 10.0; Win64; x64)");
                using (var resp = await c.GetAsync(u))
                {
                    resp.EnsureSuccessStatusCode();
                    var type = resp.Content.Headers.ContentType?.MediaType ?? "";
                    if (!type.StartsWith("image/")) throw new Exception("not an image");
                    var data = await resp.Content.ReadAsByteArrayAsync();
                    var name = Path.GetFileName(Uri.UnescapeDataString(u.AbsolutePath));
                    if (string.IsNullOrEmpty(Path.GetExtension(name))) name = (name == "" ? "obraz" : name) + "." + type.Substring(6).Split('+')[0].Replace("jpeg", "jpg");
                    return await Queue(() => store.AddBytes(name, data));
                }
            }
        }

        async Task<object> Pdf(string path)
        {
            var ps = web.CoreWebView2.Environment.CreatePrintSettings();
            ps.ShouldPrintBackgrounds = true; ps.ShouldPrintHeaderAndFooter = false;
            ps.PageWidth = 8.27; ps.PageHeight = 11.69;
            ps.MarginTop = ps.MarginBottom = 0.6; ps.MarginLeft = ps.MarginRight = 0.65;
            // Marginesy strony biorą kolor tła kontrolki, więc na czas wydruku jest białe.
            web.DefaultBackgroundColor = Color.White;
            try { return await web.CoreWebView2.PrintToPdfAsync(path, ps); }
            finally { web.DefaultBackgroundColor = BackColor; }
        }

        // ---------- integracja z Windows (tylko konto użytkownika, odwracalna) ----------
        const string MenuKey = @"Software\Classes\*\shell\NotesOmega", AppKey = @"Software\Classes\Applications\NotesOmega.exe", RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        bool ShellMenu(bool? set)
        {
            var exe = Application.ExecutablePath;
            if (set == true)
            {
                using (var k = Registry.CurrentUser.CreateSubKey(MenuKey)) { k.SetValue("", L("Otwórz w NotesOmega", "Open in NotesOmega")); k.SetValue("Icon", exe); }
                using (var k = Registry.CurrentUser.CreateSubKey(MenuKey + @"\command")) k.SetValue("", "\"" + exe + "\" \"%1\"");
                using (var k = Registry.CurrentUser.CreateSubKey(AppKey + @"\shell\open\command")) k.SetValue("", "\"" + exe + "\" \"%1\"");
            }
            else if (set == false) { Registry.CurrentUser.DeleteSubKeyTree(MenuKey, false); Registry.CurrentUser.DeleteSubKeyTree(AppKey, false); }
            using (var k = Registry.CurrentUser.OpenSubKey(MenuKey)) return k != null;
        }
        bool AutoStart(bool? set)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (set == true) k.SetValue("NotesOmega", "\"" + Application.ExecutablePath + "\" --tray");
                else if (set == false) k.DeleteValue("NotesOmega", false);
                return k.GetValue("NotesOmega") != null;
            }
        }

        void SetupTray()
        {
            if (!cfg.Tray) { if (tray != null) { tray.Visible = false; tray.Dispose(); tray = null; } return; }
            if (tray == null)
            {
                tray = new NotifyIcon { Icon = Icon, Text = "NotesOmega", Visible = true };
                tray.MouseClick += (s, e) => { if (e.Button == MouseButtons.Left) Reveal(); };
            }
            var menu = new ContextMenuStrip();
            menu.Items.Add(L("Otwórz", "Open"), null, (s, e) => Reveal());
            menu.Items.Add(L("Szybka notatka", "Quick note"), null, (s, e) => { Reveal(); Emit("quick"); });
            menu.Items.Add(L("Zakończ", "Quit"), null, (s, e) => { quitFromTray = true; Close(); });
            tray.ContextMenuStrip = menu;
        }
        bool quitFromTray; DateTime closingAt;
        void HideToTray()
        {
            startHidden = false; Hide(); Opacity = 1; ShowInTaskbar = true;
            Memory(true);
        }
        /// Po filmie przeglądarka długo trzyma bufory; krótkie przejście w tryb oszczędny od razu je zwalnia.
        async void TrimMemory() { if (!Visible) return; Memory(true); await Task.Delay(1500); if (!IsDisposed && Visible) Memory(false); }
        void Memory(bool low)
        {
            try { if (web.CoreWebView2 != null) web.CoreWebView2.MemoryUsageTargetLevel = low ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal; } catch { }
        }
        void Reveal()
        {
            Show(); Opacity = 1; ShowInTaskbar = true;
            if (WindowState == FormWindowState.Minimized) WindowState = lastState;
            Memory(false); Activate(); SetForegroundWindow(Handle); web.Focus();
        }
        public void OpenFromOutside(List<string> files)
        {
            Reveal();
            if (files.Count == 0) return;
            if (uiReady) Emit("open", files); else startFiles.AddRange(files);
        }

        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
        [DllImport("user32.dll")] static extern bool ReleaseCapture();
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
        [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr h, ref MARGINS m);
        [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int s);
        [StructLayout(LayoutKind.Sequential)] struct MARGINS { public int L, R, T, B; }
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }

        bool RegisterHotkey()
        {
            UnregisterHotKey(Handle, 1);
            if (string.IsNullOrEmpty(cfg.Hotkey)) return true;
            uint mod = 0x4000, vk = 0;
            foreach (var p in cfg.Hotkey.Split('+'))
                switch (p)
                {
                    case "Ctrl": mod |= 2; break; case "Alt": mod |= 1; break; case "Shift": mod |= 4; break; case "Win": mod |= 8; break;
                    default:
                        if (p.Length == 1 && char.IsDigit(p[0])) vk = p[0];
                        else if (Enum.TryParse<Keys>(p, true, out var k)) vk = (uint)k;
                        break;
                }
            return vk != 0 && RegisterHotKey(Handle, 1, mod, vk);
        }

        // ---------- okno bez paska tytułu, z zachowanym cieniem, przyciąganiem i zmianą rozmiaru ----------
        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            var m = new MARGINS { T = 1 }; DwmExtendFrameIntoClientArea(Handle, ref m);
            int dark = 1; DwmSetWindowAttribute(Handle, 20, ref dark, 4);
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, 0x27); // FRAMECHANGED
        }
        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x83 && m.WParam != IntPtr.Zero) // WM_NCCALCSIZE
            {
                var before = Marshal.PtrToStructure<RECT>(m.LParam);
                base.WndProc(ref m);
                var r = Marshal.PtrToStructure<RECT>(m.LParam);
                r.Top = IsZoomed(Handle) ? before.Top + (r.Bottom < before.Bottom ? before.Bottom - r.Bottom : 0) : before.Top;
                Marshal.StructureToPtr(r, m.LParam, false);
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == 0x312) { Reveal(); Emit("quick"); return; } // WM_HOTKEY
            base.WndProc(ref m);
        }

        protected override void OnResize(EventArgs e)
        {
            base.OnResize(e);
            // WinForms dolicza do przywracanego okna wysokość paska tytułu, którego tu nie ma - pilnujemy rozmiaru sami.
            if (WindowState == FormWindowState.Normal && IsHandleCreated)
            {
                if (lastState != FormWindowState.Normal || wasMin) { fixing = true; BeginInvoke((Action)(() => { fixing = false; if (WindowState == FormWindowState.Normal) Size = normal; })); }
                else if (!fixing) normal = Size;
            }
            wasMin = WindowState == FormWindowState.Minimized;
            if (WindowState != FormWindowState.Minimized)
            {
                if (WindowState != lastState) { lastState = WindowState; Emit("max", WindowState == FormWindowState.Maximized); Memory(false); }
            }
            else Memory(true);
        }
        protected override void OnActivated(EventArgs e) { base.OnActivated(e); if (uiReady) { web.Focus(); Memory(false); Emit("focus", true); } }
        protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); if (uiReady) Emit("focus", false); }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (store != null)
            {
                cfg.Maximized = WindowState == FormWindowState.Maximized || (WindowState == FormWindowState.Minimized && lastState == FormWindowState.Maximized);
                var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                if (b.Width > 200 && Visible) { cfg.X = b.X; cfg.Y = b.Y; cfg.W = normal.Width; cfg.H = normal.Height; }
                try { cfg.Save(); } catch { }
            }
            bool user = e.CloseReason == CloseReason.UserClosing;
            if (!reallyExit && uiReady && user && cfg.Tray && !quitFromTray) { e.Cancel = true; Emit("flush"); HideToTray(); return; }
            if (!reallyExit && uiReady)
            {
                // Najpierw interfejs dopisuje wszystko na dysk, potem sam prosi o zamknięcie.
                if (!closing) { closing = true; closingAt = DateTime.Now; Emit("closing"); }
                else if ((DateTime.Now - closingAt).TotalSeconds > 5) user = false; // interfejs nie odpowiada - nie blokuj zamykania
                if (user) { e.Cancel = true; return; }
                // Wylogowanie lub zamykanie systemu: czekamy chwilę na zapis.
                var end = DateTime.Now.AddSeconds(4);
                while (!reallyExit && DateTime.Now < end) { Application.DoEvents(); System.Threading.Thread.Sleep(10); }
            }
            try { io.Wait(4000); } catch { }
            if (tray != null) tray.Visible = false;
            base.OnFormClosing(e);
        }
        protected override void OnHandleDestroyed(EventArgs e) { UnregisterHotKey(Handle, 1); base.OnHandleDestroyed(e); }
    }
}
