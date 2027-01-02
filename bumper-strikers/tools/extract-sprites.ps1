param()
Add-Type -AssemblyName System.Drawing

$csharp = @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class SpriteCutter {
    // Converts RGB (0..255) to HSV (h: 0..360, s: 0..1, v: 0..1)
    static void RgbToHsv(byte r, byte g, byte b, out float h, out float s, out float v) {
        float rf = r / 255f, gf = g / 255f, bf = b / 255f;
        float mx = Math.Max(rf, Math.Max(gf, bf));
        float mn = Math.Min(rf, Math.Min(gf, bf));
        float d = mx - mn;
        v = mx;
        s = mx < 1e-5f ? 0f : d / mx;
        if (d < 1e-5f) { h = 0f; return; }
        if (mx == rf) h = 60f * (((gf - bf) / d) % 6f);
        else if (mx == gf) h = 60f * (((bf - rf) / d) + 2f);
        else h = 60f * (((rf - gf) / d) + 4f);
        if (h < 0f) h += 360f;
    }

    static void HsvToRgb(float h, float s, float v, out byte r, out byte g, out byte b) {
        float c = v * s;
        float x = c * (1f - Math.Abs(((h / 60f) % 2f) - 1f));
        float m = v - c;
        float rf = 0, gf = 0, bf = 0;
        if (h < 60f)      { rf = c; gf = x; bf = 0; }
        else if (h < 120f){ rf = x; gf = c; bf = 0; }
        else if (h < 180f){ rf = 0; gf = c; bf = x; }
        else if (h < 240f){ rf = 0; gf = x; bf = c; }
        else if (h < 300f){ rf = x; gf = 0; bf = c; }
        else              { rf = c; gf = 0; bf = x; }
        r = (byte)Math.Max(0, Math.Min(255, (int)Math.Round((rf + m) * 255f)));
        g = (byte)Math.Max(0, Math.Min(255, (int)Math.Round((gf + m) * 255f)));
        b = (byte)Math.Max(0, Math.Min(255, (int)Math.Round((bf + m) * 255f)));
    }

    // Flood-fill chroma magenta (#FF00FF) cutout + spill suppression + auto-crop + resize
    public static void CutMagentaSprite(string srcPath, string outBluePath, string outCoralPath, int targetHeight) {
        using (var srcBmp = new Bitmap(srcPath))
        using (var bmp = new Bitmap(srcBmp.Width, srcBmp.Height, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(bmp)) g.DrawImage(srcBmp, 0, 0, srcBmp.Width, srcBmp.Height);
            int w = bmp.Width, h = bmp.Height;
            var rect = new Rectangle(0, 0, w, h);
            var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
            byte[] px = new byte[w * h * 4];
            Marshal.Copy(data.Scan0, px, 0, px.Length);

            // Compute magenta-ness for every pixel: high R, high B, low G
            bool[] isBg = new bool[w * h];
            var q = new Queue<int>();

            Func<int, bool> isMagenta = (idx) => {
                int p = idx * 4;
                int b = px[p], g = px[p + 1], r = px[p + 2];
                int minRB = Math.Min(r, b);
                int excess = minRB - g;
                return excess > 48 && r > 120 && b > 120 && Math.Abs(r - b) < 95;
            };

            // Seed BFS from entire border
            for (int x = 0; x < w; x++) {
                int t = x, bt = (h - 1) * w + x;
                if (isMagenta(t))  { isBg[t] = true;  q.Enqueue(t); }
                if (isMagenta(bt)) { isBg[bt] = true; q.Enqueue(bt); }
            }
            for (int y = 1; y < h - 1; y++) {
                int l = y * w, r = y * w + (w - 1);
                if (isMagenta(l)) { isBg[l] = true; q.Enqueue(l); }
                if (isMagenta(r)) { isBg[r] = true; q.Enqueue(r); }
            }

            int[] dx = { 1, -1, 0, 0 };
            int[] dy = { 0, 0, 1, -1 };
            while (q.Count > 0) {
                int cur = q.Dequeue();
                int cx = cur % w, cy = cur / w;
                for (int d = 0; d < 4; d++) {
                    int nx = cx + dx[d], ny = cy + dy[d];
                    if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                    int ni = ny * w + nx;
                    if (!isBg[ni] && isMagenta(ni)) {
                        isBg[ni] = true;
                        q.Enqueue(ni);
                    }
                }
            }

            // Remove border-connected AND any trapped interior pure-magenta pockets (e.g. armpit holes!)
            for (int i = 0; i < w * h; i++) {
                if (!isBg[i] && isMagenta(i)) {
                    isBg[i] = true;
                }
            }

            // Soft alpha + magenta edge despill on pixels adjacent to background
            for (int i = 0; i < w * h; i++) {
                int p = i * 4;
                if (isBg[i]) {
                    px[p + 3] = 0;
                    continue;
                }
                int cx = i % w, cy = i / w;
                int bgNeighbors = 0;
                for (int oy = -2; oy <= 2; oy++) {
                    for (int ox = -2; ox <= 2; ox++) {
                        int nx = cx + ox, ny = cy + oy;
                        if (nx >= 0 && nx < w && ny >= 0 && ny < h && isBg[ny * w + nx]) bgNeighbors++;
                    }
                }
                if (bgNeighbors > 0) {
                    int b = px[p], g = px[p + 1], r = px[p + 2];
                    int minRB = Math.Min(r, b);
                    int spill = minRB - g;
                    if (spill > 10) {
                        // Despill magenta fringe cleanly & feather edge alpha
                        float t = Math.Min(1f, Math.Max(0f, (spill - 10f) / 70f));
                        int newA = (int)Math.Round(255f * (1f - t * 0.92f));
                        px[p + 3] = (byte)Math.Max(0, Math.Min(255, newA));
                        // Clamp excess magenta toward neutral luminance
                        int cap = g + 12;
                        if (r > cap && b > cap) {
                            int avg = (r + g + b) / 3;
                            px[p + 2] = (byte)Math.Min(r, (r + avg) / 2);
                            px[p]     = (byte)Math.Min(b, (b + avg) / 2);
                        }
                    }
                }
            }

            Marshal.Copy(px, 0, data.Scan0, px.Length);
            bmp.UnlockBits(data);
            SaveCroppedAndCoral(bmp, outBluePath, outCoralPath, targetHeight, false);
        }
    }

    // Extract Rueda #10 cleanly from Target B lineup sheet (keep only largest connected component, circular ball removal!)
    public static void CutRuedaFromLineup(string lineupPath, string outBluePath, string outCoralPath, int targetHeight) {
        using (var full = new Bitmap(lineupPath)) {
            int cx0 = (int)(full.Width * 0.505);
            int cy0 = (int)(full.Height * 0.08);
            int cw  = (int)(full.Width * 0.205);
            int ch  = (int)(full.Height * 0.835);
            using (var bmp = new Bitmap(cw, ch, PixelFormat.Format32bppArgb)) {
                using (var g = Graphics.FromImage(bmp)) {
                    g.DrawImage(full, new Rectangle(0, 0, cw, ch), new Rectangle(cx0, cy0, cw, ch), GraphicsUnit.Pixel);
                }
                int w = bmp.Width, h = bmp.Height;
                var rect = new Rectangle(0, 0, w, h);
                var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
                byte[] px = new byte[w * h * 4];
                Marshal.Copy(data.Scan0, px, 0, px.Length);

                // Surgically erase ONLY the circular floating soccer ball above his finger
                float ballCx = w * 0.16f, ballCy = h * 0.145f, ballR = w * 0.21f;
                for (int y = 0; y < h; y++) {
                    for (int x = 0; x < w; x++) {
                        float dx = x - ballCx, dy = y - ballCy;
                        if (dx * dx + dy * dy <= ballR * ballR) {
                            px[(y * w + x) * 4 + 3] = 0;
                        }
                    }
                }

                // Border-connected BFS for pale blue/white sky + bottom grass (keeps white/yellow cleats intact!)
                bool[] isBg = new bool[w * h];
                var qBg = new Queue<int>();
                Func<int, bool> isSky = (idx) => {
                    int p = idx * 4;
                    if (px[p + 3] == 0) return true;
                    byte b = px[p], g = px[p + 1], r = px[p + 2];
                    int cy = idx / w;
                    float hue, sat, val;
                    RgbToHsv(r, g, b, out hue, out sat, out val);
                    // Sky & pale horizon mist (blue channel noticeably >= red, low sat)
                    if (val > 0.72f && sat < 0.34f && b >= r - 2) return true;
                    // Bottom grass strip ONLY (true green hues, NOT bright yellow cleats hue < 64)
                    if (cy > h * 0.85f && hue >= 68f && hue <= 150f && sat > 0.28f && val < 0.82f) return true;
                    return false;
                };
                for (int x = 0; x < w; x++) {
                    int t = x, bt = (h - 1) * w + x;
                    if (isSky(t))  { isBg[t] = true;  qBg.Enqueue(t); }
                    if (isSky(bt)) { isBg[bt] = true; qBg.Enqueue(bt); }
                }
                for (int y = 1; y < h - 1; y++) {
                    int l = y * w, r = y * w + (w - 1);
                    if (isSky(l)) { isBg[l] = true; qBg.Enqueue(l); }
                    if (isSky(r)) { isBg[r] = true; qBg.Enqueue(r); }
                }
                int[] dx4 = { 1, -1, 0, 0 };
                int[] dy4 = { 0, 0, 1, -1 };
                while (qBg.Count > 0) {
                    int cur = qBg.Dequeue();
                    int cx = cur % w, cy = cur / w;
                    for (int d = 0; d < 4; d++) {
                        int nx = cx + dx4[d], ny = cy + dy4[d];
                        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                        int ni = ny * w + nx;
                        if (!isBg[ni] && isSky(ni)) { isBg[ni] = true; qBg.Enqueue(ni); }
                    }
                }
                // Also clear small enclosed sky pockets (under arm-on-hip & between calves/ankles!)
                for (int y = (int)(h * 0.42); y < (int)(h * 0.94); y++) {
                    for (int x = (int)(w * 0.25); x < (int)(w * 0.88); x++) {
                        int idx = y * w + x;
                        if (!isBg[idx] && isSky(idx)) isBg[idx] = true;
                    }
                }

                // Keep ONLY the largest connected foreground component
                int[] comp = new int[w * h];
                int bestId = 0, bestSize = 0, curId = 0;
                var q = new Queue<int>();
                for (int i = 0; i < w * h; i++) {
                    if (isBg[i] || comp[i] != 0) continue;
                    curId++;
                    int cnt = 0;
                    comp[i] = curId;
                    q.Enqueue(i);
                    while (q.Count > 0) {
                        int cur = q.Dequeue();
                        cnt++;
                        int cx = cur % w, cy = cur / w;
                        for (int d = 0; d < 4; d++) {
                            int nx = cx + dx4[d], ny = cy + dy4[d];
                            if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
                            int ni = ny * w + nx;
                            if (!isBg[ni] && comp[ni] == 0) {
                                comp[ni] = curId;
                                q.Enqueue(ni);
                            }
                        }
                    }
                    if (cnt > bestSize) { bestSize = cnt; bestId = curId; }
                }

                for (int i = 0; i < w * h; i++) {
                    if (comp[i] != bestId) px[i * 4 + 3] = 0;
                }
                Marshal.Copy(px, 0, data.Scan0, px.Length);
                bmp.UnlockBits(data);
                SaveCroppedAndCoral(bmp, outBluePath, outCoralPath, targetHeight, true);
            }
        }
    }

    static void SaveCroppedAndCoral(Bitmap bmp, string outBluePath, string outCoralPath, int targetHeight, bool shiftTealToBlueFirst) {
        int w = bmp.Width, h = bmp.Height;
        int minX = w, minY = h, maxX = 0, maxY = 0;
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                if (bmp.GetPixel(x, y).A > 35) {
                    if (x < minX) minX = x;
                    if (y < minY) minY = y;
                    if (x > maxX) maxX = x;
                    if (y > maxY) maxY = y;
                }
            }
        }
        int pad = 8;
        minX = Math.Max(0, minX - pad);
        minY = Math.Max(0, minY - pad);
        maxX = Math.Min(w - 1, maxX + pad);
        maxY = Math.Min(h - 1, maxY + pad);
        int cw = Math.Max(1, maxX - minX + 1);
        int ch = Math.Max(1, maxY - minY + 1);

        int outH = targetHeight;
        int outW = Math.Max(1, (int)Math.Round(cw * (outH / (double)ch)));

        using (var resized = new Bitmap(outW, outH, PixelFormat.Format32bppArgb)) {
            using (var g = Graphics.FromImage(resized)) {
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.DrawImage(bmp, new Rectangle(0, 0, outW, outH), new Rectangle(minX, minY, cw, ch), GraphicsUnit.Pixel);
            }

            if (shiftTealToBlueFirst) {
                RecolorRange(resized, 150f, 205f, 214f, 1.08f); // Shift Rueda's teal jersey to Royal Blue!
            }
            resized.Save(outBluePath, ImageFormat.Png);

            using (var coral = (Bitmap)resized.Clone()) {
                // Shift ONLY Blue / Cyan / Teal kit pixels cleanly to vibrant Coral Red (leaves warm skin, hair, gold trim untouched!)
                RecolorRange(coral, 165f, 255f, 4f, 1.06f);
                coral.Save(outCoralPath, ImageFormat.Png);
            }
        }
    }

    static void RecolorRange(Bitmap bmp, float hMin, float hMax, float targetHue, float satBoost) {
        int w = bmp.Width, h = bmp.Height;
        var rect = new Rectangle(0, 0, w, h);
        var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        byte[] px = new byte[w * h * 4];
        Marshal.Copy(data.Scan0, px, 0, px.Length);
        for (int i = 0; i < w * h; i++) {
            int p = i * 4;
            if (px[p + 3] < 10) continue;
            float hue, sat, val;
            RgbToHsv(px[p + 2], px[p + 1], px[p], out hue, out sat, out val);
            if (hue >= hMin && hue <= hMax && sat > 0.18f) {
                float newSat = Math.Min(1f, sat * satBoost);
                byte nr, ng, nb;
                HsvToRgb(targetHue, newSat, val, out nr, out ng, out nb);
                px[p + 2] = nr;
                px[p + 1] = ng;
                px[p]     = nb;
            }
        }
        Marshal.Copy(px, 0, data.Scan0, px.Length);
        bmp.UnlockBits(data);
    }

    // Extract Pixar-quality pre-rendered Soccer Ball cleanly from Target B lineup!
    public static void CutBallFromLineup(string lineupPath, string outBallPath, int size) {
        using (var full = new Bitmap(lineupPath)) {
            // Tight circular crop right inside ball silhouette (zero blue sky rim or fingertip!)
            int bSize = (int)(full.Height * 0.123);
            int bx0 = (int)(full.Width * 0.531) - bSize / 2;
            int by0 = (int)(full.Height * 0.193) - bSize / 2;
            using (var bmp = new Bitmap(size, size, PixelFormat.Format32bppArgb)) {
                using (var g = Graphics.FromImage(bmp)) {
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.SmoothingMode = SmoothingMode.HighQuality;
                    var path = new GraphicsPath();
                    path.AddEllipse(2, 2, size - 4, size - 4);
                    g.SetClip(path);
                    g.DrawImage(full, new Rectangle(0, 0, size, size), new Rectangle(bx0, by0, bSize, bSize), GraphicsUnit.Pixel);
                }
                bmp.Save(outBallPath, ImageFormat.Png);
            }
        }
    }

    // Create subtle Ice Arena & Sunset Beach stadium pitch variants preserving Clash Royale shading!
    public static void MakeStadiumVariants(string meadowPath, string peakPath, string canyonPath) {
        using (var src = new Bitmap(meadowPath)) {
            Console.WriteLine("STADIUM_SIZE=" + src.Width + "x" + src.Height);
            using (var ice = (Bitmap)src.Clone())
            using (var beach = (Bitmap)src.Clone()) {
                TintGrass(ice, 198f, 0.32f, 1.24f);     // Frosty sunlit alpine ice pitch
                TintGrass(beach, 40f, 0.72f, 1.18f);    // Warm golden sunset beach sand pitch
                ice.Save(peakPath, ImageFormat.Jpeg);
                beach.Save(canyonPath, ImageFormat.Jpeg);
            }
        }
    }

    static void TintGrass(Bitmap bmp, float targetHue, float satScale, float valScale) {
        int w = bmp.Width, h = bmp.Height;
        var rect = new Rectangle(0, 0, w, h);
        var data = bmp.LockBits(rect, ImageLockMode.ReadWrite, PixelFormat.Format32bppArgb);
        byte[] px = new byte[w * h * 4];
        Marshal.Copy(data.Scan0, px, 0, px.Length);
        for (int i = 0; i < w * h; i++) {
            int p = i * 4;
            float hue, sat, val;
            RgbToHsv(px[p + 2], px[p + 1], px[p], out hue, out sat, out val);
            // Target only grass-green hues inside the pitch region
            int cy = i / w;
            if (cy > h * 0.25f && hue >= 50f && hue <= 145f && sat > 0.18f) {
                byte nr, ng, nb;
                HsvToRgb(targetHue, Math.Min(1f, sat * satScale), Math.Min(1f, val * valScale), out nr, out ng, out nb);
                px[p + 2] = nr; px[p + 1] = ng; px[p] = nb;
            }
        }
        Marshal.Copy(px, 0, data.Scan0, px.Length);
        bmp.UnlockBits(data);
    }
}
"@

Add-Type -TypeDefinition $csharp -ReferencedAssemblies System.Drawing

$art = "C:\Users\Sushobhan\AppData\Roaming\orca\agy-sessions\e1b913adc1d93601d94bf0383daa1924\brain\be657c31-de2f-40aa-abd9-037a6c0823ae"
$pub = "C:\Users\Sushobhan\orca\swarm-strikers\bumper-strikers\apps\client\public\assets"
$spr = "$pub\sprites"
$sta = "$pub\stadium"
New-Item -ItemType Directory -Force -Path $spr, $sta | Out-Null

Copy-Item "$art\arena_background_plate_1798653618260.jpg" "$sta\stadium-meadow.jpg" -Force
[SpriteCutter]::MakeStadiumVariants("$sta\stadium-meadow.jpg", "$sta\stadium-peak.jpg", "$sta\stadium-canyon.jpg")

[SpriteCutter]::CutMagentaSprite("$art\neva_blue_striker_sprite_1798653619322.jpg", "$spr\neva-blue.png", "$spr\neva-coral.png", 380)
[SpriteCutter]::CutMagentaSprite("$art\bram_blue_enforcer_sprite_1798653618352.jpg", "$spr\bram-blue.png", "$spr\bram-coral.png", 400)
[SpriteCutter]::CutMagentaSprite("$art\kaz_keeper_sprite_1798653617598.jpg", "$spr\kaz-blue.png", "$spr\kaz-coral.png", 380)
[SpriteCutter]::CutRuedaFromLineup("$art\concept_b_characters_1798650323598.jpg", "$spr\rueda-blue.png", "$spr\rueda-coral.png", 380)
[SpriteCutter]::CutBallFromLineup("$art\concept_b_characters_1798650323598.jpg", "$spr\ball.png", 128)

Get-ChildItem $spr | Select-Object Name, Length
