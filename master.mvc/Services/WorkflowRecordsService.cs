using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.DTOs;

namespace CarePlus.Mvc.Services;

public sealed class WorkflowRecordsService(AppointmentsService appointments,CareRequestsService care,PharmacyService pharmacy,UserDataService reads)
{
    public async Task<JsonNode> ChangeAsync(int actor,bool admin,string collection,string? id,JsonElement data,CancellationToken token)
    {
        string recordId;
        if(collection=="appointments") {
            if(id is null || data.TryGetProperty("date",out _)) {
                var doctorId=WorkflowInput.Number(data,"doctorId");
                if(id is not null) {var current=await FindAsync(actor,admin,collection,id,token);doctorId=int.Parse(current["doctorId"]!.ToString());}
                recordId=(await appointments.BookAsync(actor,new(doctorId,WorkflowInput.Text(data,"date"),WorkflowInput.Text(data,"time"),WorkflowInput.Text(data,"patient")),token,id is null ? null : ParseId(id))).ToString();
            } else recordId=(await appointments.ChangeAsync(actor,admin,ParseId(id),new(WorkflowInput.Text(data,"status"),WorkflowInput.Text(data,"rejectionReason",WorkflowInput.Text(data,"cancelReason"))),token)).ToString();
        } else if(collection=="careRequests") {
            if(id is null) recordId=(await care.CreateAsync(actor,new(WorkflowInput.Number(data,"assignedNurseId") is >0 and var nurse ? nurse : WorkflowInput.Number(data,"nurseId"),WorkflowInput.Text(data,"date"),WorkflowInput.Text(data,"time"),WorkflowInput.Amount(data,"duration"),WorkflowInput.Text(data,"elderlyName"),WorkflowInput.Text(data,"address"),WorkflowInput.Text(data,"service")),token,CareRequestDetails.FromInput(data))).ToString();
            else recordId=(await care.ChangeAsync(actor,admin,ParseId(id),new(WorkflowInput.Text(data,"status"),WorkflowInput.Text(data,"rejectionReason",WorkflowInput.Text(data,"cancelReason"))),token)).ToString();
        } else if(collection=="orders") {
            if(id is null) recordId="p-"+await pharmacy.CreateOrderAsync(actor,data,token);
            else if(id.StartsWith("p-",StringComparison.Ordinal)) recordId="p-"+await pharmacy.ChangeOrderAsync(actor,admin,ParseId(id[2..]),new(WorkflowInput.Text(data,"status"),WorkflowInput.Text(data,"reason")),token);
            else throw new ArgumentException("Unknown order type.");
        } else throw new ArgumentException("This workflow is not available.");
        return await FindAsync(actor,admin,collection,recordId,token);
    }
    public async Task<JsonNode> FindAsync(int actor,bool admin,string collection,string id,CancellationToken token)
    {
        var result=await reads.BootstrapAsync(actor,token,admin);
        return result[collection]?.AsArray().FirstOrDefault(r=>r?["id"]?.ToString()==id)?.DeepClone() ?? throw new ArgumentException("Record not found or access denied.");
    }
    private static int ParseId(string id)=>int.TryParse(id,out var value)&&value>0 ? value : throw new ArgumentException("Invalid record identifier.");
}
