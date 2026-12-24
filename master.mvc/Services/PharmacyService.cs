using System.Data;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.DTOs;
using CarePlus.Mvc.Models;
using Microsoft.EntityFrameworkCore;

namespace CarePlus.Mvc.Services;

public sealed class PharmacyService(CarePlusDbContext db,WorkflowAccessService access,Microsoft.Extensions.Options.IOptions<PharmacyDeliveryOptions> delivery)
{
    public async Task<int> CreateOrderAsync(int patient,JsonElement data,CancellationToken token)
    {
        var pharmacyId=WorkflowInput.Number(data,"pharmacyId");var address=WorkflowInput.Text(data,"deliveryAddress").Trim();
        var lat=data.TryGetProperty("deliveryLatitude",out var latJson) && latJson.TryGetDecimal(out var latValue) ? latValue : (decimal?)null;
        var lon=data.TryGetProperty("deliveryLongitude",out var lonJson) && lonJson.TryGetDecimal(out var lonValue) ? lonValue : (decimal?)null;
        if(lat is < -90 or > 90 || lon is < -180 or > 180) throw new ArgumentException("Choose a valid delivery location.");
        if(address.Length is <5 or >700 || !data.TryGetProperty("items",out var items) || items.ValueKind!=JsonValueKind.Array || items.GetArrayLength() is <1 or >100) throw new ArgumentException("Choose medicines and enter a valid delivery address.");
        var lines=items.EnumerateArray().Select(item=>new {Id=WorkflowInput.Number(item,"id") is >0 and var id ? id : WorkflowInput.Number(item,"medicineId"),Quantity=WorkflowInput.Number(item,"quantity")}).ToList();
        if(lines.Any(i=>i.Id<=0 || i.Quantity is <1 or >100)||lines.Select(i=>i.Id).Distinct().Count()!=lines.Count) throw new ArgumentException("Choose distinct medicines with quantities from 1 to 100.");
        await using var transaction=db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token) : null;
        var pharmacy=await db.Set<Pharmacy>().FromSqlInterpolated($"SELECT * FROM dbo.Pharmacy WITH(UPDLOCK,HOLDLOCK) WHERE PharmacyID={pharmacyId}").SingleOrDefaultAsync(token);
        if(pharmacy is null || !pharmacy.IsActive || !pharmacy.IsOpen) throw new ArgumentException("This pharmacy is unavailable.");
        await access.EligibleAsync(pharmacy.UserID,DateTime.UtcNow,token);
        if(!lat.HasValue || !lon.HasValue || !pharmacy.Latitude.HasValue || !pharmacy.Longitude.HasValue) throw new ArgumentException("Delivery location is unavailable for this pharmacy or order.");
        var distance=DistanceKm((double)lat.Value,(double)lon.Value,(double)pharmacy.Latitude.Value,(double)pharmacy.Longitude.Value);
        var (category,fee)=distance<=3 ? ("Nearby",delivery.Value.Nearby) : distance<=10 ? ("SameCity",delivery.Value.SameCity) : distance<=20 ? ("Far",delivery.Value.Far) : ("Unavailable",decimal.MinValue);
        if(category=="Unavailable") throw new ArgumentException("This delivery location is outside the supported range.");
        var order=new PharmacyOrder {PatientUserID=patient,PharmacyID=pharmacyId,DeliveryAddressSnapshot=address,DeliveryLatitude=lat,DeliveryLongitude=lon,DeliveryDistanceKm=(decimal)distance,DeliveryCategory=category,DeliveryFee=fee,TotalAmount=fee,Status="Pending",DeliveryStatus="Not Started",CreatedAt=DateTime.UtcNow}; db.Add(order);
        var orderItems=new List<PharmacyOrderItem>(); var today=DateOnly.FromDateTime(DateTime.UtcNow);
        foreach(var line in lines.OrderBy(i=>i.Id)) {
            var medicine=await db.Set<PharmacyMedicine>().SingleOrDefaultAsync(m=>m.PharmacyMedicineID==line.Id && m.PharmacyID==pharmacyId && m.IsListed,token);
            if(medicine is null || !await db.Set<Medicine>().AnyAsync(m=>m.MedicineID==medicine.MedicineID && m.IsActive,token)) throw new ArgumentException("A selected medicine is unavailable.");
            var batches=await db.Set<InventoryBatch>().Where(b=>b.PharmacyMedicineID==line.Id && b.ExpiresAt>=today && b.QuantityAvailable>0).OrderBy(b=>b.ExpiresAt).ThenBy(b=>b.BatchID).ToListAsync(token);
            if(batches.Sum(b=>b.QuantityAvailable)<line.Quantity) throw new ArgumentException("A selected medicine has insufficient stock.");
            var remaining=line.Quantity;
            foreach(var batch in batches) {
                var quantity=Math.Min(remaining,batch.QuantityAvailable);if(quantity==0) break;
                batch.QuantityAvailable-=quantity;remaining-=quantity;
                orderItems.Add(new PharmacyOrderItem {PharmacyMedicineID=line.Id,BatchID=batch.BatchID,Quantity=quantity,UnitPriceAtOrder=medicine.UnitPrice});
            }
            order.TotalAmount+=medicine.UnitPrice*line.Quantity;
        }
        if(order.TotalAmount>9999999999.99m) throw new ArgumentException("The order amount is too large.");
        await db.SaveChangesAsync(token);
        foreach(var line in orderItems) {line.PharmacyOrderID=order.PharmacyOrderID;db.Add(line);}
        access.Notify(pharmacy.UserID,"New pharmacy order","A medicine order requires review.","Pharmacy",order.PharmacyOrderID);await db.SaveChangesAsync(token);if(transaction is not null) await transaction.CommitAsync(token);return order.PharmacyOrderID;
    }

    private static double DistanceKm(double lat1,double lon1,double lat2,double lon2)
    { const double earth=6371.0088; var p=Math.PI/180; var dLat=(lat2-lat1)*p; var dLon=(lon2-lon1)*p; var a=Math.Sin(dLat/2)*Math.Sin(dLat/2)+Math.Cos(lat1*p)*Math.Cos(lat2*p)*Math.Sin(dLon/2)*Math.Sin(dLon/2); return earth*2*Math.Atan2(Math.Sqrt(a),Math.Sqrt(1-a)); }

    public async Task<int> ChangeOrderAsync(int actor,bool admin,int id,StatusRequest request,CancellationToken token)
    {
        var status=WorkflowInput.Status(request.Status) switch {
            "Confirmed" => "Accepted",
            "Preparing for Delivery" => "Preparing",
            "Ready for Pickup" => "Out for Delivery",
            "Delivered" => "Completed",
            var value => value
        };
        await using var transaction=db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token) : null;
        var row=await db.Set<PharmacyOrder>().FromSqlInterpolated($"SELECT * FROM dbo.PharmacyOrder WITH(UPDLOCK,HOLDLOCK) WHERE PharmacyOrderID={id}").SingleOrDefaultAsync(token) ?? throw new ArgumentException("Order not found.");
        var pharmacy=await db.Set<Pharmacy>().SingleAsync(p=>p.PharmacyID==row.PharmacyID,token);
        if(!admin && actor!=pharmacy.UserID && !(actor==row.PatientUserID && status=="Cancelled" && row.Status=="Pending")) throw new UnauthorizedAccessException();
        var currentStatus=row.Status switch {
            "Confirmed" => "Accepted",
            "Preparing for Delivery" => "Preparing",
            "Ready for Pickup" => "Out for Delivery",
            "Delivered" => "Completed",
            var value => value
        };
        var allowed=(currentStatus,status) switch {("Pending","Accepted" or "Rejected" or "Cancelled")=>true,("Accepted","Preparing" or "Cancelled")=>true,("Preparing","Out for Delivery")=>true,("Out for Delivery","Completed")=>true,_=>false};
        if(!allowed) throw new ArgumentException($"This pharmacy order cannot move from '{currentStatus}' to '{status}'.");
        if(status=="Rejected" && string.IsNullOrWhiteSpace(request.Reason)) throw new ArgumentException("Enter a reason for rejecting the order.");
        if(status=="Accepted") await access.EligibleAsync(pharmacy.UserID,DateTime.UtcNow,token);
        if(status is "Rejected" or "Cancelled") {
            var lines=await db.Set<PharmacyOrderItem>().Where(i=>i.PharmacyOrderID==id).ToListAsync(token);
            // Historical orders without BatchID never reserved stock and must not create stock on cancellation.
            foreach(var line in lines.Where(i=>i.BatchID.HasValue)) {var batch=await db.Set<InventoryBatch>().SingleAsync(b=>b.BatchID==line.BatchID,token);batch.QuantityAvailable=checked(batch.QuantityAvailable+line.Quantity);}
            row.CancelledAt=DateTime.UtcNow;row.DeliveryStatus="Cancelled";
        }
        if(status=="Preparing" || status=="Out for Delivery") row.DeliveryStatus=status;
        if(status=="Completed") {row.DeliveryStatus="Delivered";row.DeliveredAt=DateTime.UtcNow;}
        row.Status=status;access.Audit(actor,"Pharmacy order "+status,"PharmacyOrder",id,request.Reason);access.Notify(row.PatientUserID,"Pharmacy order updated",status=="Rejected" ? "Your medicine order was rejected. Reason: "+request.Reason!.Trim() : "Your medicine order is now "+status+".","Pharmacy",id);
        if(pharmacy.UserID!=actor) access.Notify(pharmacy.UserID,"Pharmacy order updated",status=="Cancelled" ? "The customer cancelled a medicine order." : "A medicine order is now "+status+".","Pharmacy",id);
        await db.SaveChangesAsync(token);if(transaction is not null) await transaction.CommitAsync(token);return id;
    }

    public async Task UpdateStockAsync(int actor, bool admin, int pharmacyId, int id, int quantity, CancellationToken token)
    {
        if (quantity is < 0 or > 1000000) throw new ArgumentException("Enter a valid stock quantity.");
        await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, token);
        var pharmacy = await db.Set<Pharmacy>().FromSqlInterpolated($"SELECT * FROM dbo.Pharmacy WITH(UPDLOCK,HOLDLOCK) WHERE PharmacyID={pharmacyId}").SingleOrDefaultAsync(token)
            ?? throw new ArgumentException("Pharmacy not found.");
        if (!admin && pharmacy.UserID != actor) throw new UnauthorizedAccessException();
        await access.EligibleAsync(pharmacy.UserID, DateTime.UtcNow, token);
        if (!await db.Set<PharmacyMedicine>().AnyAsync(m => m.PharmacyMedicineID == id && m.PharmacyID == pharmacyId, token))
            throw new ArgumentException("Medicine not found.");
        var batches = await db.Set<InventoryBatch>().Where(b => b.PharmacyMedicineID == id)
            .OrderBy(b => b.ExpiresAt).ThenBy(b => b.BatchID).ToListAsync(token);
        var difference = quantity - batches.Sum(b => (long)b.QuantityAvailable);
        if (difference > 0)
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            var batch = batches.LastOrDefault(b => b.ExpiresAt >= today)
                ?? throw new ArgumentException("Set a future expiry date in the medicine details before adding stock.");
            batch.QuantityAvailable = checked((int)(batch.QuantityAvailable + difference));
        }
        else if (difference < 0)
        {
            var remaining = -difference;
            foreach (var batch in batches)
            {
                var removed = (int)Math.Min(remaining, batch.QuantityAvailable);
                batch.QuantityAvailable -= removed;
                remaining -= removed;
                if (remaining == 0) break;
            }
        }
        access.Audit(actor, "Inventory adjusted", "PharmacyMedicine", id);
        await db.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
    }

    public async Task<int> InventoryAsync(int actor,bool admin,int pharmacyId,JsonElement data,CancellationToken token,int? id=null)
    {
        var name=WorkflowInput.Text(data,"name").Trim();var category=WorkflowInput.Text(data,"category").Trim();var price=WorkflowInput.Amount(data,"price");var quantity=WorkflowInput.Number(data,"quantity");
        if(!int.TryParse(WorkflowInput.Text(data,"quantity"),out quantity)||!decimal.TryParse(WorkflowInput.Text(data,"price"),System.Globalization.NumberStyles.Number,System.Globalization.CultureInfo.InvariantCulture,out price)) throw new ArgumentException("Enter a valid price and integer quantity.");
        if(name.Length is <2 or >200 || category.Length is <2 or >80 || price<0 || price>100000 || quantity is <0 or >1000000 || !DateOnly.TryParseExact(WorkflowInput.Text(data,"expiry"),"yyyy-MM-dd",out var expiry)||expiry<DateOnly.FromDateTime(DateTime.UtcNow)) throw new ArgumentException("Enter a medicine name, category, price, stock quantity and future expiry date.");
        if (!await PharmacySchema.HasMedicineCategoryAsync(db, token))
            throw new ArgumentException("Medicine categories are unavailable until the pharmacy category schema is installed.");
        await using var transaction=db.Database.CurrentTransaction is null ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable,token) : null;
        var pharmacy=await db.Set<Pharmacy>().SingleOrDefaultAsync(p=>p.PharmacyID==pharmacyId,token) ?? throw new ArgumentException("Pharmacy not found.");
        if(!admin && pharmacy.UserID!=actor) throw new UnauthorizedAccessException();
        await access.EligibleAsync(pharmacy.UserID,DateTime.UtcNow,token);
        var row=id.HasValue ? await db.Set<PharmacyMedicine>().SingleOrDefaultAsync(m=>m.PharmacyMedicineID==id && m.PharmacyID==pharmacyId,token) : null;
        if(id.HasValue && row is null) throw new ArgumentException("Medicine not found.");
        var medicine=await db.Set<Medicine>().FirstOrDefaultAsync(m=>m.MedicineName==name,token);
        if(medicine is null) {medicine=new Medicine {MedicineName=name,IsActive=true};db.Add(medicine);await db.SaveChangesAsync(token);}
        if(row is null) {row=new PharmacyMedicine {PharmacyID=pharmacyId,MedicineID=medicine.MedicineID};db.Add(row);}
        else if(row.MedicineID!=medicine.MedicineID) throw new ArgumentException("Create a new listing to change the medicine identity.");
        row.UnitPrice=price;row.IsListed=WorkflowInput.Text(data,"available","true")!="false";await db.SaveChangesAsync(token);
        await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.PharmacyMedicine SET Category={category} WHERE PharmacyMedicineID={row.PharmacyMedicineID}", token);
        await db.Set<InventoryBatch>().Where(b=>b.PharmacyMedicineID==row.PharmacyMedicineID).ExecuteUpdateAsync(s=>s.SetProperty(b=>b.QuantityAvailable,0),token);
        db.Add(new InventoryBatch {PharmacyMedicineID=row.PharmacyMedicineID,BatchNumber=Guid.NewGuid().ToString("N"),ExpiresAt=expiry,QuantityAvailable=quantity});
        access.Audit(actor,"Inventory adjusted","PharmacyMedicine",row.PharmacyMedicineID);await db.SaveChangesAsync(token);if(transaction is not null) await transaction.CommitAsync(token);return row.PharmacyMedicineID;
    }
}
