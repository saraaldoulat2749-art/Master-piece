using CarePlus.Mvc.Services;
using CarePlus.Mvc.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.FileProviders;

static void Check(bool condition,string name) { if (!condition) throw new Exception(name); Console.WriteLine("PASS " + name); }
var today = AIWorkspaceDates.Today;
Check(ReportPeriod.Create("today",null,null).Start == today,"Jordan today");
Check(ReportPeriod.Create("week",null,null).End - ReportPeriod.Create("week",null,null).Start == TimeSpan.FromDays(7),"Week bounds");
Check(ReportPeriod.Create("month",null,null).Start!.Value.Day == 1,"Month bounds");
var custom=ReportPeriod.Create("custom",new DateOnly(2026,1,1),new DateOnly(2026,1,2));
Check(custom.End == new DateTime(2026,1,3) && custom.UtcStart.HasValue,"Inclusive custom range");
try { ReportPeriod.Create("custom",new DateOnly(2026,2,1),new DateOnly(2026,1,1)); throw new Exception("Accepted invalid range"); }
catch (ArgumentException) { Console.WriteLine("PASS invalid range rejected"); }
try { UserActivityReportService.Role("admin"); throw new Exception("Accepted invalid category"); }
catch (ArgumentException) { Console.WriteLine("PASS invalid category rejected"); }
using (var db = new CarePlusDbContext(new DbContextOptionsBuilder<CarePlusDbContext>()
    .UseSqlServer("Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True").Options)) {
    var serviceForQueries = new UserActivityReportService(db,null!);
    var accounts = typeof(UserActivityReportService).GetMethod("Accounts",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance)!;
    foreach (var category in new[]{"doctors","nurses","pharmacies","patients"}) {
        var query=(IQueryable<ReportAccount>)accounts.Invoke(serviceForQueries,new object?[]{category,"test","Pending Verification"})!;
        Check(query.OrderBy(x=>x.Name).ThenBy(x=>x.Id).Skip(20).Take(20).ToQueryString().Contains("SELECT"),"SQL translation " + category);
    }
    var care=typeof(UserActivityReportService).GetMethod("CareQuery",System.Reflection.BindingFlags.NonPublic|System.Reflection.BindingFlags.Instance)!;
    Check(((IQueryable)care.Invoke(serviceForQueries,null)!).ToQueryString().Contains("SELECT"),"SQL translation care history");
}
var env = new TestEnvironment {WebRootPath=Path.Combine(Directory.GetCurrentDirectory(),"wwwroot")};
var service = new UserActivityPdfService(env);
async IAsyncEnumerable<UserActivityReport> Reports(bool ar) {
    for (int i=0;i<2;i++) {
        yield return new("doctors",new ReportAccount {Id=i+1,Name=ar?"د. أحمد":"Dr Ahmad",Email="test@example.test",Active=true,Registered=DateTime.UtcNow},
            "all",DateTime.UtcNow,new() {{ar?"صافي الأرباح":"Net earnings","24.00 JOD"}},
            [new ReportTable(ar?"سجل المواعيد":"Appointments",["ID",ar?"الحالة":"Status"],
                Enumerable.Range(1,90).Select(n=>new[]{n.ToString(),ar?"مكتمل":"Completed"}).ToList())]);
    }
    await Task.CompletedTask;
}
foreach(var ar in new[]{false,true}) {
    var bytes=await service.CreateAsync(Reports(ar),"doctors","all",ar,CancellationToken.None);
    Check(bytes.Length>1000 && System.Text.Encoding.ASCII.GetString(bytes,0,5)=="%PDF-","PDF generation " + (ar?"Arabic":"English"));
    if(Environment.GetEnvironmentVariable("NABDA_TEST_PDF_DIR") is string dir)
        File.WriteAllBytes(Path.Combine(dir,ar?"nabda-ar-test.pdf":"nabda-en-test.pdf"),bytes);
}
sealed class TestEnvironment : IWebHostEnvironment {
    public string ApplicationName {get;set;}="";
    public string EnvironmentName {get;set;}="Testing";
    public string ContentRootPath {get;set;}=Directory.GetCurrentDirectory();
    public IFileProvider ContentRootFileProvider {get;set;}=new NullFileProvider();
    public string WebRootPath {get;set;}="";
    public IFileProvider WebRootFileProvider {get;set;}=new NullFileProvider();
}
