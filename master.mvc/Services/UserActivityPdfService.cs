using CarePlus.Mvc.Services;
using iTextSharp.text;
using iTextSharp.text.pdf;

namespace CarePlus.Mvc.Services;

public sealed class UserActivityPdfService(IWebHostEnvironment env)
{
    private sealed class PageNumbers : PdfPageEventHelper
    {
        public override void OnEndPage(PdfWriter writer, Document document)
        {
            var font = BaseFont.CreateFont(BaseFont.HELVETICA, BaseFont.CP1252, false);
            var canvas = writer.DirectContent;
            canvas.BeginText(); canvas.SetFontAndSize(font,9);
            canvas.ShowTextAligned(Element.ALIGN_CENTER, $"Nabda  |  {writer.PageNumber}",document.PageSize.Width/2,20,0);
            canvas.EndText();
        }
    }
    private static string FontPath()
    {
        var configured = Environment.GetEnvironmentVariable("NABDA_REPORT_FONT");
        var windows = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Fonts),"arial.ttf");
        var paths = new[] {configured,windows,"/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"};
        return paths.FirstOrDefault(p => !string.IsNullOrEmpty(p) && File.Exists(p))
            ?? throw new InvalidOperationException("Configure NABDA_REPORT_FONT with an Arabic-capable TrueType font.");
    }
    public async Task<byte[]> CreateAsync(IAsyncEnumerable<UserActivityReport> reports, string category, string period, bool ar, CancellationToken ct)
    {
        using var stream = new MemoryStream();
        using var document = new Document(PageSize.A4,36,36,40,38);
        var writer = PdfWriter.GetInstance(document,stream);
        writer.PageEvent = new PageNumbers();
        var baseFont = BaseFont.CreateFont(FontPath(),BaseFont.IDENTITY_H,BaseFont.EMBEDDED);
        var navy = new BaseColor(18,51,68); var teal = new BaseColor(7,139,149);
        var normal = new Font(baseFont,10,Font.NORMAL,navy);
        var heading = new Font(baseFont,16,Font.BOLD,teal);
        var small = new Font(baseFont,9,Font.NORMAL,navy);
        document.Open();
        string T(string en,string arabic) => ar ? arabic : en;
        var categoryLabel = category.ToLowerInvariant() switch {
            "doctors" => T("Doctors","الأطباء"), "nurses" => T("Nurses","الممرضون"),
            "pharmacies" => T("Pharmacies","الصيدليات"), "patients" => T("Patients","المرضى"), _ => category
        };
        var periodLabel = period switch {
            "all" => T("All time","كل الوقت"), "today" => T("Today","اليوم"),
            "week" => T("This week","هذا الأسبوع"), "month" => T("This month","هذا الشهر"), _ => period
        };
        PdfPCell Cell(string text, Font font, bool header = false) {
            var cell = new PdfPCell(new Phrase(text ?? "—",font)) {
                RunDirection = ar ? PdfWriter.RUN_DIRECTION_RTL : PdfWriter.RUN_DIRECTION_LTR,
                Padding = 7, BorderColor = new BaseColor(220,234,237),
                HorizontalAlignment = ar ? Element.ALIGN_RIGHT : Element.ALIGN_LEFT
            };
            if (header) cell.BackgroundColor = new BaseColor(234,246,247);
            return cell;
        }
        void WriteTable(string[] columns, IEnumerable<string[]> rows) {
            var table = new PdfPTable(columns.Length) { WidthPercentage = 100, SpacingAfter = 12, HeaderRows = 1, RunDirection = ar ? PdfWriter.RUN_DIRECTION_RTL : PdfWriter.RUN_DIRECTION_LTR };
            foreach (var c in columns) table.AddCell(Cell(c,normal,true));
            foreach (var row in rows) for (var i=0;i<columns.Length;i++) table.AddCell(Cell(i<row.Length ? row[i] : "—",small));
            document.Add(table);
        }
        var first = true;
        await foreach (var report in reports.WithCancellation(ct)) {
            if (!first) document.NewPage();
            first = false;
            var logo = Path.Combine(env.WebRootPath,"images","nabda-transparent-logo-v11.png");
            if (File.Exists(logo)) {
                var image = Image.GetInstance(logo); image.ScaleToFit(125,55);
                image.Alignment = ar ? Element.ALIGN_RIGHT : Element.ALIGN_LEFT; document.Add(image);
            }
            WriteTable([T("User activity report","تقرير نشاط المستخدم")], [new[] {$"{report.Account.Name} · #{report.Account.Id}"}]);
            WriteTable([T("Report details","تفاصيل التقرير"),T("Value","القيمة")], [
                new[] {T("Category","الفئة"),categoryLabel},new[] {T("Period","الفترة"),periodLabel},
                new[] {T("Generated (Jordan)","تاريخ الإنشاء بتوقيت الأردن"),TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow,AIWorkspaceDates.Jordan).ToString("yyyy-MM-dd HH:mm")},
                new[] {T("Email","البريد الإلكتروني"),report.Account.Email},
                new[] {T("Registered","تاريخ التسجيل"),report.Account.Registered.ToString("yyyy-MM-dd")},
                new[] {T("Account status","حالة الحساب"),report.Account.Active ? T("Active","نشط") : T("Inactive","غير نشط")},
                new[] {T("Approval","الاعتماد"),UserActivityReportService.Status(report.Account.Approval ?? "—",ar)}]);
            if (report.Summary.Count > 0) WriteTable([T("Summary","الملخص"),T("Value","القيمة")],report.Summary.Select(x => new[] {x.Key,x.Value}));
            foreach (var table in report.Tables) {
                ct.ThrowIfCancellationRequested();
                var title = new PdfPTable(1) {WidthPercentage=100}; title.AddCell(Cell(table.Title,heading,true)); document.Add(title);
                if (table.Rows.Count == 0) document.Add(new Paragraph(T("No records in this period.","لا توجد سجلات في هذه الفترة."),normal));
                else WriteTable(table.Columns,table.Rows);
            }
        }
        if (first) document.Add(new Paragraph(T("No matching accounts.","لا توجد حسابات مطابقة."),normal));
        document.Close();
        return stream.ToArray();
    }
}
