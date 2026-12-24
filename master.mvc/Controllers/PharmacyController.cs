using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using System.Text.Json;
using System.Text.Json.Nodes;
using CarePlus.Mvc.Data.Entities;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CarePlus.Mvc.Controllers;

[ApiController]
[Route("api/pharmacy")]
public sealed class PharmacyController(PharmacyService pharmacy, PharmacySearchService search, WorkflowRecordsService records,CarePlus.Mvc.Data.CarePlusDbContext db,Microsoft.Extensions.Options.IOptions<PharmacyDeliveryOptions> delivery,Microsoft.Extensions.Options.IOptions<BookingOptions> booking) : Controller
{
    private int Actor=>int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    [AllowAnonymous,HttpGet("delivery-options")]
    public IActionResult DeliveryOptions()=>Ok(new {ok=true,depositPercent=Math.Clamp(booking.Value.DepositPercent,0m,100m),deliveryFees=new {near=delivery.Value.Nearby,sameCity=delivery.Value.SameCity,far=delivery.Value.Far}});
    [Authorize(Roles="user"),HttpGet("delivery-quote")]
    public async Task<IActionResult> DeliveryQuote([FromQuery] int pharmacyId,[FromQuery] decimal latitude,[FromQuery] decimal longitude,CancellationToken token)
    {
        if(latitude is < -90 or > 90 || longitude is < -180 or > 180) return BadRequest(new {error="Invalid location."});
        var p=await db.Set<CarePlus.Mvc.Models.Pharmacy>().SingleOrDefaultAsync(x=>x.PharmacyID==pharmacyId,token);
        if(p?.Latitude is null || p.Longitude is null) return UnprocessableEntity(new {error="Pharmacy location is not configured."});
        var distance=Distance((double)latitude,(double)longitude,(double)p.Latitude.Value,(double)p.Longitude.Value);
        var quote=distance<=3 ? ("Nearby",delivery.Value.Nearby) : distance<=10 ? ("SameCity",delivery.Value.SameCity) : distance<=20 ? ("Far",delivery.Value.Far) : ("Unavailable",0m);
        if(quote.Item1=="Unavailable") return UnprocessableEntity(new {error="This location is outside the delivery range.",distanceKm=distance});
        return Ok(new {distanceKm=Math.Round(distance,2),category=quote.Item1,deliveryFee=quote.Item2});
    }
    private static double Distance(double a,double b,double c,double d){const double r=6371.0088;var p=Math.PI/180;var x=(c-a)*p;var y=(d-b)*p;var h=Math.Sin(x/2)*Math.Sin(x/2)+Math.Cos(a*p)*Math.Cos(c*p)*Math.Sin(y/2)*Math.Sin(y/2);return r*2*Math.Atan2(Math.Sqrt(h),Math.Sqrt(1-h));}
    [Authorize(Roles="user"),HttpPost("orders")]
    public async Task<IActionResult> Order([FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,record=await records.ChangeAsync(Actor,false,"orders",null,data,token)});

    [Authorize(Roles="user")]
    [HttpGet("search")]
    public async Task<IActionResult> Search([FromQuery] PharmacySearchRequest request, CancellationToken token)
    {
        Response.Headers.CacheControl = "no-store";
        return Ok(await search.SearchAsync(request, token));
    }
    [Authorize, HttpPatch("orders/{id:int}")]
    public async Task<IActionResult> Update(int id,[FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,record=await records.ChangeAsync(Actor,User.IsInRole("admin"),"orders","p-"+id,data,token)});
    [Authorize(Roles="pharmacy,admin"),HttpPost("{pharmacyId:int}/inventory")]
    public async Task<IActionResult> Inventory(int pharmacyId,[FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,id=await pharmacy.InventoryAsync(Actor,User.IsInRole("admin"),pharmacyId,data,token)});
    [Authorize(Roles="pharmacy,admin"),HttpPut("{pharmacyId:int}/inventory/{id:int}")]
    public async Task<IActionResult> Inventory(int pharmacyId,int id,[FromBody] JsonElement data,CancellationToken token)=>Ok(new {ok=true,id=await pharmacy.InventoryAsync(Actor,User.IsInRole("admin"),pharmacyId,data,token,id)});
    [Authorize(Roles="pharmacy,admin"),HttpPatch("{pharmacyId:int}/inventory/{id:int}/stock")]
    public async Task<IActionResult> Stock(int pharmacyId,int id,[FromBody] JsonElement data,CancellationToken token)
    {
        if(data.ValueKind!=JsonValueKind.Object || !data.TryGetProperty("quantity",out var value) || value.ValueKind!=JsonValueKind.Number || !value.TryGetInt32(out var quantity))
            return BadRequest(new {ok=false,error="Enter a valid stock quantity."});
        await pharmacy.UpdateStockAsync(Actor,User.IsInRole("admin"),pharmacyId,id,quantity,token);
        return Ok(new {ok=true});
    }

    [Authorize(Roles="pharmacy,admin"),HttpPut("{id:int}")]
    public async Task<IActionResult> Profile(int id,[FromBody] JsonElement data,CancellationToken token)
    {
        // Administrators manage account status through the dedicated endpoint. Inventory remains a separate operation.
        if(User.IsInRole("admin") && (data.ValueKind!=JsonValueKind.Object || !data.TryGetProperty("inventory",out _) || data.EnumerateObject().Any(p=>p.Name!="inventory")))
            return BadRequest(new {ok=false,error="Use the pharmacy status control to manage this account."});
        await using var transaction=await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,token);
        var row=await Microsoft.EntityFrameworkCore.EntityFrameworkQueryableExtensions.SingleOrDefaultAsync(db.Set<CarePlus.Mvc.Models.Pharmacy>().Where(p=>p.PharmacyID==id),token);
        if(row is null) return NotFound();if(!User.IsInRole("admin")&&row.UserID!=Actor) return StatusCode(403);
        if(data.TryGetProperty("name",out var name)) {if(name.ToString().Trim().Length is <2 or >200) throw new ArgumentException("Enter a valid pharmacy name.");row.PharmacyName=name.ToString().Trim();}
        if(data.TryGetProperty("address",out var address)) {if(address.ToString().Length is <5 or >700) throw new ArgumentException("Enter a valid pharmacy address.");row.AddressText=address.ToString();}
        if(data.TryGetProperty("open",out var open)) row.IsOpen=open.ValueKind==JsonValueKind.True;
        if(data.TryGetProperty("phone",out var phoneValue)) {
            var phone=phoneValue.ToString().Trim();
            if(phone.Length is <7 or >30 || !System.Text.RegularExpressions.Regex.IsMatch(phone,@"^\+?[0-9][0-9\s()\-]{6,28}$")) throw new ArgumentException("Enter a valid pharmacy phone number.");
            var user=await db.Users.SingleAsync(u=>u.UserId==row.UserID,token);user.Phone=phone;
        }
        var profile=await db.UserProfiles.SingleOrDefaultAsync(p=>p.UserId==row.UserID,token);
        if(profile is null) {profile=new UserProfile {UserId=row.UserID};db.UserProfiles.Add(profile);}
        var details=JsonNode.Parse(profile.Details)?.AsObject()??new JsonObject();
        var pharmacyDetails=details["pharmacyProfile"]?.AsObject()??new JsonObject();
        void SaveText(string field,int maximum) {
            if(!data.TryGetProperty(field,out var value)) return;
            var text=value.ToString().Trim();
            if(text.Length>maximum) throw new ArgumentException($"The {field} value is too long.");
            pharmacyDetails[field]=text;
        }
        SaveText("responsiblePharmacist",90);SaveText("licenseNumber",60);SaveText("area",80);SaveText("location",120);
        SaveText("openingHours",80);SaveText("hours",80);SaveText("distance",50);SaveText("description",240);
        if(data.TryGetProperty("emergencyAvailable",out var emergency)) pharmacyDetails["emergencyAvailable"]=emergency.ValueKind==JsonValueKind.True;
        if(pharmacyDetails["createdAt"] is null) pharmacyDetails["createdAt"]=DateTime.UtcNow.ToString("O",System.Globalization.CultureInfo.InvariantCulture);
        pharmacyDetails["updatedAt"]=DateTime.UtcNow.ToString("O",System.Globalization.CultureInfo.InvariantCulture);
        details["pharmacyProfile"]=pharmacyDetails;profile.Details=details.ToJsonString();
        if(data.TryGetProperty("latitude",out var latitude) && data.TryGetProperty("longitude",out var longitude) && latitude.TryGetDecimal(out var lat) && longitude.TryGetDecimal(out var lon)) { if(lat is < -90 or > 90 || lon is < -180 or > 180) throw new ArgumentException("Enter valid coordinates."); row.Latitude=lat; row.Longitude=lon; }
        if(data.TryGetProperty("inventory",out var inventory)) {
            if(inventory.ValueKind!=JsonValueKind.Array || inventory.GetArrayLength()>500) throw new ArgumentException("Inventory is too large.");
            foreach(var item in inventory.EnumerateArray()) {var itemId=WorkflowInput.Number(item,"id");await pharmacy.InventoryAsync(Actor,User.IsInRole("admin"),id,item,token,itemId>0?itemId:null);}
        }
        await db.SaveChangesAsync(token);await transaction.CommitAsync(token);return Ok(new {ok=true});
    }
}
