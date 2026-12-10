using System.Net;
using System.Text;
using System.Text.Json;
using CarePlus.Mvc.Services;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

static class JoPaccChecks
{
    public static async Task<int> Run()
    {
        var count=0;
        void Check(bool value,string name){if(!value)throw new Exception(name);count++;}
        var handler=new FakeSandbox();
        var options=new JoPaccOptions{Enabled=true};
        var service=new JoPaccPaymentService(new HttpClient(handler),Options.Create(options),NullLogger<JoPaccPaymentService>.Instance);
        var first=await service.InitiateAsync(42,12m,"CP-SBX-42",default);
        await service.InitiateAsync(42,12m,"CP-SBX-42",default);
        Check(handler.Keys.Count==2&&handler.Keys.Distinct().Count()==1,"Retry must retain idempotency key");
        Check(first.Status=="Accepted"&&first.MessageId=="test-message"&&first.InstructionId=="test-instruction","Parse accepted instruction without inventing settlement");
        using(var payload=JsonDocument.Parse(handler.Payload!)){
            var amount=payload.RootElement.GetProperty("instructionsInfo")[0].GetProperty("trxAmount");
            Check(amount.GetProperty("amount").GetDecimal()==12m&&amount.GetProperty("currency").GetString()=="JOD","Server amount and JOD preserved");
        }
        await service.StatusAsync(42,"test-message",default);
        Check(handler.Url!.EndsWith("/test-message")&&handler.Method==HttpMethod.Get,"Status uses stored message reference");
        options.BaseUrl="https://example.com";
        try{await service.InitiateAsync(42,12m,"CP-SBX-42",default);throw new Exception("External host allowed");}catch(InvalidOperationException){count++;}
        options.BaseUrl=new JoPaccOptions().BaseUrl;options.InitiationPath="https://example.com/test";
        try{await service.InitiateAsync(42,12m,"CP-SBX-42",default);throw new Exception("Absolute path allowed");}catch(InvalidOperationException){count++;}
        options.InitiationPath=new JoPaccOptions().InitiationPath;
        try{await service.InitiateAsync(42,12m,"forged",default);throw new Exception("Forged endToEnd allowed");}catch(ArgumentException){count++;}
        handler.Status=HttpStatusCode.BadGateway;
        try{await service.InitiateAsync(42,12m,"CP-SBX-42",default);throw new Exception("Gateway failure ignored");}catch(HttpRequestException ex){Check(!ex.Message.Contains("private-error"),"Raw errors must not escape transport");}
        handler.Status=HttpStatusCode.OK;handler.Body="{\"totalResult\":\"Accepted\"}";
        try{await service.InitiateAsync(42,12m,"CP-SBX-42",default);throw new Exception("Incomplete reply allowed");}catch(JsonException){count++;}
        options.Enabled=false;
        try{await service.InitiateAsync(42,12m,"CP-SBX-42",default);throw new Exception("Disabled service called");}catch(InvalidOperationException){count++;}
        Console.WriteLine($"PASS: {count} JoPACC fake-handler checks (no internet)");
        if(Environment.GetEnvironmentVariable("CAREPLUS_JOPACC_TESTDB")=="1")
        {
            var dbOptions=new DbContextOptionsBuilder<CarePlusDbContext>().UseSqlServer("Server=localhost;Database=CarePlusSystemDB_Test;Integrated Security=True;TrustServerCertificate=True").Options;
            await using var db=new CarePlusDbContext(dbOptions);
            var row=new CareRequest{PatientUserID=1,PreferredNurseID=1,CareServiceID=1,ElderlyName="JoPACC isolated test",VisitAddressSnapshot="Test database only",PreferredStartAt=DateTime.Today.AddDays(12).AddHours(10),DurationHours=3,QuotedTotal=60,Status="Accepted",CreatedAt=DateTime.UtcNow};
            db.Add(row);await db.SaveChangesAsync();
            try
            {
                handler=new FakeSandbox();options=new JoPaccOptions{Enabled=true};
                var checkout=new SandboxCheckoutService(db,new FinancialProjectionService(db),new JoPaccPaymentService(new HttpClient(handler),Options.Create(options),NullLogger<JoPaccPaymentService>.Instance),Options.Create(options),NullLogger<SandboxCheckoutService>.Instance);
                var started=await checkout.StartAsync(1,"care",row.CareRequestID,default);
                Check(started.Amount==12m&&!started.SettlementVerified,"SQL care price and commission control deposit");
                var persisted=await db.Set<Payment>().SingleAsync(p=>p.PaymentID==started.PaymentId);
                Check(persisted.GatewayMessageId=="test-message"&&persisted.GatewayEndToEnd=="CP-SBX-"+persisted.PaymentID&&persisted.Status=="Pending"&&persisted.PaidAt==null,"SQL persists references but Accepted never marks paid");
                var retry=await checkout.StartAsync(1,"care",row.CareRequestID,default);
                Check(retry.PaymentId==started.PaymentId&&handler.Keys.Count==1,"Double click reuses SQL Payment without repeat initiation");
                await checkout.StatusAsync(1,started.PaymentId!.Value,default);
                Check(row.Status=="Accepted"&&persisted.Status=="Pending","Status lookup does not confirm booking");
                try{await checkout.StartAsync(2,"care",row.CareRequestID,default);throw new Exception("Other account allowed");}catch(UnauthorizedAccessException){count++;}
                try{await checkout.StatusAsync(2,started.PaymentId.Value,default);throw new Exception("Other account status allowed");}catch(UnauthorizedAccessException){count++;}
                options.Enabled=false;
                var simulated=await checkout.StartAsync(1,"care",row.CareRequestID,default);
                Check(simulated.Mode=="Simulated"&&!simulated.SettlementVerified,"Disabled Sandbox is explicit simulation");
                await db.Set<Payment>().Where(p=>p.PaymentID==started.PaymentId).ExecuteDeleteAsync();db.ChangeTracker.Clear();
                options.Enabled=true;handler.Status=HttpStatusCode.BadGateway;
                var offline=await checkout.StartAsync(1,"care",row.CareRequestID,default);
                var pending=await db.Set<Payment>().SingleAsync(p=>p.PaymentID==offline.PaymentId);
                Check(offline.Mode=="Simulated"&&pending.Status=="Pending"&&pending.GatewayStatus=="ConnectionUnverified","Gateway failure keeps pending record and shows Simulated");
                handler.Status=HttpStatusCode.OK;
                var recovered=await checkout.StartAsync(1,"care",row.CareRequestID,default);
                Check(recovered.PaymentId==offline.PaymentId&&handler.Keys[^1]==handler.Keys[^2],"Network retry uses the same persisted payment and key");
                await db.Set<CareRequest>().Where(c=>c.CareRequestID==row.CareRequestID).ExecuteUpdateAsync(s=>s.SetProperty(c=>c.QuotedTotal,65));
                db.ChangeTracker.Clear();
                try{await checkout.StartAsync(1,"care",row.CareRequestID,default);throw new Exception("Changed price reused old instruction");}catch(ArgumentException){count++;}
                Console.WriteLine("PASS: 10 SQL checkout checks on CarePlusSystemDB_Test only (gateway is fake, not live)");
            }
            finally
            {
                await db.Set<Payment>().Where(p=>p.CareRequestID==row.CareRequestID).ExecuteDeleteAsync();
                await db.Set<CareRequest>().Where(p=>p.CareRequestID==row.CareRequestID).ExecuteDeleteAsync();
                Check(!await db.Set<CareRequest>().AnyAsync(p=>p.ElderlyName=="JoPACC isolated test"),"SQL fixture cleanup");
                Console.WriteLine("RemainingJoPaccFixtures = 0");
            }
        }
        if(Environment.GetEnvironmentVariable("CAREPLUS_JOPACC_LIVE")=="1")
        {
            options=new JoPaccOptions{Enabled=true};
            using var http=new HttpClient(new HttpClientHandler{AllowAutoRedirect=false}){Timeout=TimeSpan.FromSeconds(25)};
            var live=new JoPaccPaymentService(http,Options.Create(options),NullLogger<JoPaccPaymentService>.Instance);
            try{var reply=await live.InitiateAsync(9000001,1m,"CP-SBX-9000001",default);Console.WriteLine("LIVE SANDBOX: "+JsonSerializer.Serialize(reply));}
            catch(Exception ex){Console.WriteLine("LIVE SANDBOX FAILED: "+ex.GetType().Name+": "+ex.Message);}
        }
        return count;
    }
    sealed class FakeSandbox:HttpMessageHandler
    {
        public List<string> Keys=new();public string? Payload,Url;public HttpMethod? Method;
        public HttpStatusCode Status=HttpStatusCode.OK;
        public string Body="{\"messageId\":\"test-message\",\"totalResult\":\"Accepted\",\"instructionsInfo\":[{\"instructionId\":\"test-instruction\"}]}";
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,CancellationToken token)
        {
            Url=request.RequestUri!.ToString();Method=request.Method;
            if(request.Headers.TryGetValues("x-idempotency-key",out var keys))Keys.Add(keys.Single());
            if(request.Content is not null)Payload=await request.Content.ReadAsStringAsync(token);
            return new HttpResponseMessage(Status){Content=new StringContent(Status==HttpStatusCode.OK?Body:"private-error",Encoding.UTF8,"application/json")};
        }
    }
}
