using System.Text.Json.Nodes;
using System.Text.Json;
using System.Text.RegularExpressions;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
namespace CarePlus.Mvc.Services;

public sealed class UserDataService(CarePlusDbContext db, FinancialProjectionService financial,AppointmentsService appointments,ScheduledRequestTimeService scheduledRequests)
{
    public async Task<JsonObject> BootstrapAsync(int userId, CancellationToken token, bool admin = false)
    {
        await scheduledRequests.ExpireDuePendingAsync(token);
        // Category is an optional additive column in older installations.
        var hasCategory = await PharmacySchema.HasMedicineCategoryAsync(db, token);
        var snapshot = hasCategory ? SnapshotSql : SnapshotSql
            .Replace("pm.Category category", "CAST(NULL AS nvarchar(80)) category")
            .Replace(",pm.Category,", ",");
        if (await CareRequestDetails.HasColumnAsync(db, token))
            snapshot = snapshot.Replace("c.DurationHours duration", "JSON_QUERY(c.DetailsJson) requestDetails,c.DurationHours duration");
        var result = await ReadAsync(snapshot, userId, token, admin) as JsonObject ?? new JsonObject();
        if (result["users"] is JsonArray users)
            foreach (var user in users.OfType<JsonObject>()) {
                if (user.Remove("profileDetails", out var details) && details is JsonObject fields)
                    foreach (var field in fields)
                        if (field.Key != "createdAt") user[field.Key] = field.Value?.DeepClone();
                if (user.Remove("registeredDoctorSpecialty", out var specialty) && !string.IsNullOrWhiteSpace(specialty?.ToString()))
                    user["specialty"] = specialty?.DeepClone();
            }
        result["orders"] = userId > 0 ? await OrdersAsync(userId, token, admin) : new JsonArray();
        if (admin && result["orders"] is JsonArray orders)
        {
            var storeCount = orders.Count(o => o?["source"]?.ToString() == "store-checkout");
            var pharmacyCount = orders.Count(o => o?["source"]?.ToString() == "pharmacy-order");
            result["orderCounts"] = new JsonObject { ["store"] = storeCount, ["pharmacy"] = pharmacyCount, ["total"] = storeCount + pharmacyCount };
        }
        result["doctorProfiles"]=JsonSerializer.SerializeToNode((await appointments.SearchDoctorsAsync(null,null,token)).Select(d=>new {doctorId=d.DoctorID.ToString(),name=d.DoctorName,specialty=d.SpecialtyName,workplace=d.ClinicName,address=d.ClinicAddress,fee=d.ConsultationFee}));
        var products = await db.Products.AsNoTracking().Where(p => admin || p.IsActive).OrderByDescending(p => p.ProductId).ToListAsync(token);
        result["products"] = JsonSerializer.SerializeToNode(products.Select(StoreService.ProductRecord));
        result["categories"] = JsonSerializer.SerializeToNode(await db.Categories.AsNoTracking().OrderBy(c => c.CategoryName).Select(c => new {id = c.CategoryId.ToString(), name = c.CategoryName}).ToListAsync(token));
        var applications=await (from a in db.Set<ProfessionalApplication>().AsNoTracking() join r in db.Roles on a.RequestedRoleID equals r.RoleId where admin || a.UserID==userId select new {id=a.ApplicationID.ToString(),userId=a.UserID.ToString(),role=r.RoleName.ToLower(),status=a.Status,licenseNumber=a.LicenseNumber,licenseExpiry=a.LicenseExpiresAt,reviewReason=a.ReviewReason,university=a.UniversityName,graduationYear=a.GraduationYear,createdAt=a.CreatedAt,submittedAt=a.SubmittedAt}).ToListAsync(token);
        result["professionalApplications"]=JsonSerializer.SerializeToNode(applications);
        var appIds=applications.Select(a=>int.Parse(a.id)).ToArray();
        var documents=await db.Set<Document>().AsNoTracking().Where(d=>appIds.Contains(d.ApplicationID)).ToListAsync(token);
        var profiles=await db.UserProfiles.AsNoTracking().Where(p=>admin || p.UserId==userId).ToDictionaryAsync(p=>p.UserId,p=>p.Details,token);
        var renewals=new JsonArray();
        foreach(var application in result["professionalApplications"]!.AsArray().OfType<JsonObject>()) {
            var owner=int.Parse(application["userId"]!.ToString());
            var metadata=profiles.TryGetValue(owner,out var json) ? JsonNode.Parse(json)?["professionalApplicationDetails"]?.AsObject() : null;
            if(metadata is not null) foreach(var field in metadata) if(application[field.Key] is null && field.Key!="documents") application[field.Key]=field.Value?.DeepClone();
            var docs=new JsonObject();
            foreach(var doc in documents.Where(d=>d.ApplicationID.ToString()==application["id"]!.ToString())) {
                docs[doc.DocumentType]=new JsonObject { ["id"]=doc.DocumentID.ToString(),["name"]=metadata?["documents"]?[doc.DocumentType]?["name"]?.ToString()??doc.DocumentType,["type"]=metadata?["documents"]?[doc.DocumentType]?["type"]?.ToString()??"application/octet-stream"};
            }
            application["documents"]=docs;
            var user=result["users"]?.AsArray().FirstOrDefault(u=>u?["id"]?.ToString()==owner.ToString());
            var id = int.Parse(application["id"]!.ToString());
            var role = application["role"]?.ToString();
            var status = application["status"]?.ToString();
            // Existing installations store renewals in the same table as initial
            // verification. A preceding approval identifies a subsequent submission.
            if (user?["role"]?.ToString().ToLowerInvariant() == role && status != "Draft" &&
                applications.Any(a => a.userId == owner.ToString() && a.role == role && a.status == "Approved" && int.Parse(a.id) < id))
            {
                var renewal = application.DeepClone().AsObject();
                if (status == "Pending Verification" || status == "Additional Documents Required") renewal["status"] = "Pending";
                var licenseDoc = documents.Where(d => d.ApplicationID == id && d.DocumentType == "renewedLicense").OrderByDescending(d => d.DocumentID).FirstOrDefault()
                    ?? documents.Where(d => d.ApplicationID == id && d.DocumentType == (role == "pharmacy" ? "pharmacyLicense" : "practiceLicense"))
                        .OrderByDescending(d => d.DocumentID).FirstOrDefault();
                if (licenseDoc is not null) renewal["document"] = new JsonObject { ["id"] = licenseDoc.DocumentID.ToString(), ["name"] = "Renewed license" };
                renewals.Add(renewal);
            }
        }
        result["licenseRenewals"]=renewals;
        var own=result["users"]?.AsArray().FirstOrDefault(u=>u?["id"]?.ToString()==userId.ToString());
        var ownRole=own?["role"]?.ToString().ToLowerInvariant()??"customer";
        if(ownRole=="patient") ownRole="customer";
        if(result["notifications"] is JsonArray notifications) foreach(var notification in notifications.OfType<JsonObject>()) {
            if (notification["message"] is JsonValue notificationMessage)
                notification["message"] = NabdaNotificationService.DisplayMessage(notificationMessage.ToString());
            notification["recipientRole"]=ownRole;
            notification["recipientId"]=userId.ToString();
            var title=notification["title"]?.ToString().ToLowerInvariant()??"";
            var category=title.Contains("contact")?"contact":title.Contains("invoice")?"invoice":title.Contains("appointment")?"appointment":title.Contains("pharmacy")?"pharmacy":title.Contains("store")?"store":title.Contains("care request")?"care":title.Contains("application")||title.Contains("professional")?"professional":"";
            notification["category"]=category;
            var recordId=notification["appointmentId"]?.ToString()??notification["careRequestId"]?.ToString()??notification["orderId"]?.ToString()??notification["recordId"]?.ToString();
            var invoiceMatch=Regex.Match($"{title} {notification["message"]?.ToString()}",@"INV-(\d+)",RegexOptions.IgnoreCase);
            var invoiceQuery=invoiceMatch.Success&&int.TryParse(invoiceMatch.Groups[1].Value,out var invoicePaymentId)?"&paymentId="+invoicePaymentId:"";
            var recordQuery=string.IsNullOrWhiteSpace(recordId)?category=="invoice"?invoiceQuery:"":category switch {"appointment"=>"&appointmentId="+Uri.EscapeDataString(recordId),"care"=>"&requestId="+Uri.EscapeDataString(recordId),"pharmacy" or "store"=>"&orderId="+Uri.EscapeDataString(recordId),_=>""};
            var link=ownRole switch {
                "admin" when category=="contact" => "/Admin/ContactMessages/Index",
                "admin" when category=="professional" => "/Admin/Dashboard/Index?page=doctors",
                "admin" when category=="appointment" => "/Admin/Dashboard/Index?page=appointments",
                "admin" when category=="pharmacy" => "/Admin/Dashboard/Index?page=pharmacies",
                "admin" when category=="store" => "/Admin/Orders/Index",
                "admin" when category=="care" => "/Admin/Dashboard/Index?page=care-requests",
                "admin" => "/Admin/Dashboard/Index",
                "doctor" when category=="appointment" => "/Doctor/Dashboard/Index?page=appointments"+recordQuery,
                "doctor" => "/Doctor/Dashboard/Index",
                "nurse" when category=="care" => "/Nurse/Dashboard/Index?page=requests"+recordQuery,
                "nurse" => "/Nurse/Dashboard/Index",
                "pharmacy" when category=="pharmacy" => "/Pharmacy/Dashboard/Index?page=orders"+recordQuery,
                "pharmacy" => "/Pharmacy/Dashboard/Index",
                _ when category=="invoice" => "/Patient/Profile/Index?tab=invoices"+recordQuery,
                _ when category=="contact" => "/Contact/Index#contact-inbox",
                _ when category is "pharmacy" or "store" => "/Patient/Profile/Index?tab=orders"+recordQuery,
                _ when category=="appointment" => "/Patient/Profile/Index?tab=appointments"+recordQuery,
                _ when category=="care" => "/Patient/Profile/Index?tab=care"+recordQuery,
                _ => "/Notifications/Index"
            };
            notification["recordType"]=category switch {"appointment"=>"appointment","care"=>"careRequest","pharmacy" or "store"=>"order","invoice"=>"invoice",_=>category};
            notification["link"]=link;
        }
        await financial.ApplyAsync(result,token);
        return result;
    }

    public async Task<JsonArray> OrdersAsync(int userId, CancellationToken token, bool admin = false)
    {
        var result = new JsonArray();
        foreach (var sql in new[] {StoreOrdersSql, PharmacyOrdersSql})
            if (await ReadAsync(sql, userId, token, admin) is JsonArray rows)
                foreach (var row in rows) result.Add(row?.DeepClone());
        return result;
    }
    private async Task<JsonNode?> ReadAsync(string sql, int userId, CancellationToken token, bool admin)
    {
        var command = "SELECT (" + sql + ") AS [Value]"; // sql is exclusively one of the private constants below.
        var value = await db.Database.SqlQueryRaw<string>(command, new SqlParameter("uid", userId), new SqlParameter("admin",admin)).ToListAsync(token);
        return JsonNode.Parse(value.FirstOrDefault() ?? "{}");
    }
    private const string SnapshotSql = """
SELECT
      JSON_QUERY((SELECT CAST(u.UserID AS VARCHAR) id,u.FullName name,
        CASE WHEN @admin=1 OR u.UserID=@uid THEN CONVERT(varchar(33),u.CreatedAt,126)+'Z' END createdAt,
        CASE WHEN (u.UserID=@uid OR @admin=1) THEN u.Email END email,CASE WHEN (u.UserID=@uid OR @admin=1) THEN u.Phone END phone,
        CASE WHEN r.RoleName='Patient' THEN 'Customer' ELSE r.RoleName END role,
        CASE WHEN u.IsActive=1 THEN 'Active' ELSE 'Inactive' END status,CASE WHEN u.IsActive=1 THEN 'Active' ELSE 'Inactive' END accountStatus,COALESCE(a.Status,'Approved') approvalStatus,
        JSON_QUERY(CASE WHEN (u.UserID=@uid OR @admin=1) THEN up.Details END) profileDetails,
        CASE WHEN (u.UserID=@uid OR @admin=1) THEN addr.City END city,
        CASE WHEN u.UserID=@uid AND addr.City IS NOT NULL THEN CONCAT(addr.Area,', ',addr.Street,', ',addr.BuildingNumber) END address,
        CAST(d.DoctorID AS VARCHAR) doctorId,ds.SpecialtyName registeredDoctorSpecialty,CAST(n.NurseID AS VARCHAR) nurseId,CAST(p.PharmacyID AS VARCHAR) pharmacyId,
        CONVERT(VARCHAR(10),a.LicenseExpiresAt,23) licenseExpiry
        FROM dbo.[User] u JOIN dbo.[Role] r ON r.RoleID=u.RoleID
        LEFT JOIN dbo.CarePlusUserProfile up ON up.UserID=u.UserID
        OUTER APPLY(SELECT TOP 1 City,Area,Street,BuildingNumber FROM dbo.Address WHERE UserID=u.UserID ORDER BY IsDefault DESC,AddressID DESC)addr
        LEFT JOIN dbo.DoctorProfile d ON d.UserID=u.UserID LEFT JOIN dbo.Specialty ds ON ds.SpecialtyID=d.SpecialtyID LEFT JOIN dbo.NurseProfile n ON n.UserID=u.UserID
        LEFT JOIN dbo.Pharmacy p ON p.UserID=u.UserID
        OUTER APPLY(SELECT TOP 1 Status,LicenseExpiresAt FROM dbo.ProfessionalApplication WHERE UserID=u.UserID ORDER BY CASE WHEN Status='Approved' THEN 0 ELSE 1 END,ApplicationID DESC)a
        WHERE (u.IsActive=1 OR @admin=1) AND (@admin=1 OR u.UserID=@uid OR r.RoleName IN ('Doctor','Nurse','Pharmacy'))
          AND (@admin=1 OR u.UserID=@uid OR a.Status IS NULL OR a.Status='Approved') FOR JSON PATH)) users,
      JSON_QUERY((SELECT CAST(DoctorID AS VARCHAR) doctorId,DayOfWeek day,CONVERT(VARCHAR(5),StartTime,108) start,
        CONVERT(VARCHAR(5),EndTime,108) [end],CONVERT(VARCHAR(5),BreakStart,108) breakStart,
        CONVERT(VARCHAR(5),BreakEnd,108) breakEnd FROM dbo.DoctorSchedule FOR JSON PATH)) doctorSchedules,
      JSON_QUERY((SELECT CAST(DoctorID AS VARCHAR) doctorId,CONVERT(VARCHAR(10),StartAt,23) date FROM dbo.DoctorTimeOff FOR JSON PATH)) doctorHolidays,
      JSON_QUERY((SELECT CAST(n.NurseID AS VARCHAR) nurseId,u.FullName name,n.ServiceArea area,n.HourlyRate hourlyRate
        FROM dbo.NurseProfile n JOIN dbo.[User] u ON u.UserID=n.UserID WHERE u.IsActive=1 AND n.IsAvailable=1 FOR JSON PATH)) nurseProfiles,
      JSON_QUERY((SELECT CAST(NurseID AS VARCHAR) nurseId,DayOfWeek day,CONVERT(VARCHAR(5),StartTime,108) start,
        CONVERT(VARCHAR(5),EndTime,108) [end] FROM dbo.NurseSchedule FOR JSON PATH)) nurseSchedules,
      JSON_QUERY((SELECT CAST(p.PharmacyID AS VARCHAR) id,p.PharmacyName name,p.AddressText address,
        COALESCE(JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.area'),p.AddressText) area,
        p.IsOpen [open],CASE WHEN p.IsActive=1 AND u.IsActive=1 THEN 'Active' ELSE 'Inactive' END status,u.Phone phone,u.Email email,p.Latitude latitude,p.Longitude longitude,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.responsiblePharmacist') responsiblePharmacist,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.licenseNumber') licenseNumber,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.location') location,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.openingHours') openingHours,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.hours') hours,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.distance') distance,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.description') description,
        CONVERT(bit,CASE WHEN JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.emergencyAvailable') IN ('true','1') THEN 1 ELSE 0 END) emergencyAvailable,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.createdAt') createdAt,
        JSON_VALUE(pharmacyProfile.Details,'$.pharmacyProfile.updatedAt') updatedAt,
        JSON_QUERY((SELECT CAST(pm.PharmacyMedicineID AS VARCHAR) id,m.MedicineName name,pm.Category category,pm.UnitPrice price,
          SUM(b.QuantityAvailable) quantity,MIN(CONVERT(VARCHAR(10),b.ExpiresAt,23)) expiry,
          CAST(CASE WHEN pm.IsListed=1 AND SUM(CASE WHEN b.ExpiresAt>=CAST(SYSUTCDATETIME() AS DATE) THEN b.QuantityAvailable ELSE 0 END)>0 THEN 1 ELSE 0 END AS BIT) available,pm.IsListed listed FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
          JOIN dbo.InventoryBatch b ON b.PharmacyMedicineID=pm.PharmacyMedicineID AND (b.ExpiresAt>=CAST(SYSUTCDATETIME() AS DATE) OR p.UserID=@uid OR @admin=1)
          WHERE pm.PharmacyID=p.PharmacyID AND (pm.IsListed=1 OR p.UserID=@uid OR @admin=1) AND m.IsActive=1
          GROUP BY pm.PharmacyMedicineID,m.MedicineName,pm.Category,pm.UnitPrice,pm.IsListed HAVING SUM(b.QuantityAvailable)>0 OR p.UserID=@uid OR @admin=1 FOR JSON PATH)) inventory
        FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID LEFT JOIN dbo.CarePlusUserProfile pharmacyProfile ON pharmacyProfile.UserID=p.UserID WHERE @admin=1 OR (p.IsActive=1 AND u.IsActive=1) FOR JSON PATH)) pharmacies,
      JSON_QUERY((SELECT CAST(a.AppointmentID AS VARCHAR) id,CAST(a.PatientUserID AS VARCHAR) userId,
        CAST(a.PatientUserID AS VARCHAR) bookingUserId,CAST(a.DoctorID AS VARCHAR) doctorId,
        doctor.FullName doctor,COALESCE((SELECT TOP (1) NULLIF(LTRIM(RTRIM(log.Details)),'') FROM dbo.ActivityLog log WHERE log.TargetType='Appointment' AND log.TargetID=a.AppointmentID AND log.Action='Appointment Patient' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC),patient.FullName) patient,patient.Email email,patient.Phone phone,s.SpecialtyName specialty,COALESCE(NULLIF(LTRIM(RTRIM(d.ClinicAddress)),''),NULLIF(LTRIM(RTRIM(d.ClinicName)),'')) area,
        CONVERT(VARCHAR(10),a.StartsAt,23) date,CONVERT(VARCHAR(5),a.StartsAt,108) time,
        CASE WHEN a.Status='Pending' THEN 'Requested' ELSE a.Status END status,a.ConsultationFee consultationFee,a.DepositAmount depositAmount,
        a.ConsultationFee-a.DepositAmount remainingBalance,'Pending' paymentStatus,'user-booking' source,
        a.CreatedAt createdAt,a.PaymentDueAt paymentDueAt,
        (SELECT TOP (1) log.Details FROM dbo.ActivityLog log WHERE log.TargetType='Appointment' AND log.TargetID=a.AppointmentID AND log.Action='Appointment Rejected' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC) rejectionReason,
        (SELECT TOP (1) log.Details FROM dbo.ActivityLog log WHERE log.TargetType='Appointment' AND log.TargetID=a.AppointmentID AND log.Action='Appointment Cancelled' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC) cancelReason
        FROM dbo.Appointment a JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
        JOIN dbo.[User] doctor ON doctor.UserID=d.UserID JOIN dbo.[User] patient ON patient.UserID=a.PatientUserID
        JOIN dbo.Specialty s ON s.SpecialtyID=d.SpecialtyID WHERE (a.PatientUserID=@uid OR @admin=1 OR EXISTS(SELECT 1 FROM dbo.DoctorProfile own WHERE own.DoctorID=a.DoctorID AND own.UserID=@uid)) FOR JSON PATH)) appointments,
      JSON_QUERY((SELECT CAST(c.CareRequestID AS VARCHAR) id,CAST(c.PatientUserID AS VARCHAR) userId,
        u.FullName client,u.Email email,u.Phone phone,c.ElderlyName elderlyName,c.VisitAddressSnapshot address,
        s.ServiceName service,CONVERT(VARCHAR(10),c.PreferredStartAt,23) date,CONVERT(VARCHAR(5),c.PreferredStartAt,108) time,
        c.DurationHours duration,c.QuotedTotal totalPrice,c.Status status,CAST(c.PreferredNurseID AS VARCHAR) assignedNurseId,
        (SELECT nu.FullName FROM dbo.NurseProfile np JOIN dbo.[User] nu ON nu.UserID=np.UserID WHERE np.NurseID=c.PreferredNurseID) assignedNurseName,
        'Unpaid' paymentStatus,c.CreatedAt createdAt,
        (SELECT TOP (1) log.Details FROM dbo.ActivityLog log WHERE log.TargetType='CareRequest' AND log.TargetID=c.CareRequestID AND log.Action='Care request Rejected' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC) rejectionReason,
        (SELECT TOP (1) log.Details FROM dbo.ActivityLog log WHERE log.TargetType='CareRequest' AND log.TargetID=c.CareRequestID AND log.Action='Care request Cancelled' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC) cancelReason,
        (SELECT MAX(a.DepositDueAt) FROM dbo.CareAssignment a WHERE a.CareRequestID=c.CareRequestID AND a.Decision='Accepted') depositDueAt,'user-request' source
        FROM dbo.CareRequest c JOIN dbo.CareService s ON s.CareServiceID=c.CareServiceID
        JOIN dbo.[User] u ON u.UserID=c.PatientUserID WHERE (c.PatientUserID=@uid OR @admin=1 OR EXISTS(SELECT 1 FROM dbo.NurseProfile own WHERE own.NurseID=c.PreferredNurseID AND own.UserID=@uid)) FOR JSON PATH)) careRequests,
      JSON_QUERY((SELECT CAST(NotificationID AS VARCHAR) id,CAST(UserID AS VARCHAR) recipientId,'customer' recipientRole,
        Title title,Message message,CreatedAt createdAt,CASE WHEN IsRead=1 THEN CreatedAt END readAt
        FROM dbo.Notification WHERE UserID=@uid FOR JSON PATH)) notifications
      FOR JSON PATH,WITHOUT_ARRAY_WRAPPER
""";
    private const string StoreOrdersSql = """
SELECT CAST(o.StoreOrderID AS VARCHAR) numericId,CONCAT('s-',o.StoreOrderID) id,
          CONCAT('CP-',UPPER('s'),'-',o.StoreOrderID) reference,CAST(o.PatientUserID AS VARCHAR) userId,
          customer.FullName customerName,customer.Phone deliveryPhone,
          o.TotalAmount total,o.Status status,o.DeliveryStatus deliveryStatus,o.DeliveryAddressSnapshot deliveryAddress,
           'store-checkout' source,
           CASE WHEN EXISTS(SELECT 1 FROM dbo.Payment payment WHERE payment.StoreOrderID=o.StoreOrderID AND payment.Status='Succeeded') THEN 'Paid' ELSE 'Pending' END paymentStatus,
           o.CreatedAt placedAt,o.CreatedAt createdAt,
          JSON_QUERY((SELECT p.ProductName name,i.Quantity quantity,i.UnitPriceAtOrder price
            FROM dbo.StoreOrderItem i JOIN dbo.Product p ON p.ProductID=i.ProductID WHERE i.StoreOrderID=o.StoreOrderID FOR JSON PATH)) items
          FROM dbo.StoreOrder o JOIN dbo.[User] customer ON customer.UserID=o.PatientUserID
          WHERE (o.PatientUserID=@uid OR @admin=1) FOR JSON PATH
""";
    private const string PharmacyOrdersSql = """
SELECT CAST(o.PharmacyOrderID AS VARCHAR) numericId,CONCAT('p-',o.PharmacyOrderID) id,
          CONCAT('CP-',UPPER('p'),'-',o.PharmacyOrderID) reference,CAST(o.PatientUserID AS VARCHAR) userId,
          customer.FullName customerName,customer.Phone deliveryPhone,CASE WHEN @admin=1 THEN customer.Email END customerEmail,
          o.TotalAmount total,o.Status status,o.DeliveryStatus deliveryStatus,o.DeliveryAddressSnapshot deliveryAddress,
          (SELECT TOP (1) log.Details FROM dbo.ActivityLog log WHERE log.TargetType='PharmacyOrder' AND log.TargetID=o.PharmacyOrderID AND log.Action='Pharmacy order Rejected' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC) rejectionReason,
          (SELECT TOP (1) log.Details FROM dbo.ActivityLog log WHERE log.TargetType='PharmacyOrder' AND log.TargetID=o.PharmacyOrderID AND log.Action='Pharmacy order Cancelled' ORDER BY log.CreatedAt DESC,log.ActivityLogID DESC) cancelReason,
          CAST(o.PharmacyID AS VARCHAR) pharmacyId,(SELECT PharmacyName FROM dbo.Pharmacy WHERE PharmacyID=o.PharmacyID) pharmacyName, 'pharmacy-order' source,'Pending' paymentStatus,o.CreatedAt placedAt,o.CreatedAt createdAt,o.DeliveredAt deliveredAt,o.CancelledAt cancelledAt,
          JSON_QUERY((SELECT p.MedicineName name,i.Quantity quantity,i.UnitPriceAtOrder price
            FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyMedicine pm ON pm.PharmacyMedicineID=i.PharmacyMedicineID JOIN dbo.Medicine p ON p.MedicineID=pm.MedicineID WHERE i.PharmacyOrderID=o.PharmacyOrderID FOR JSON PATH)) items
          FROM dbo.PharmacyOrder o JOIN dbo.[User] customer ON customer.UserID=o.PatientUserID
          WHERE (o.PatientUserID=@uid OR @admin=1 OR EXISTS(SELECT 1 FROM dbo.Pharmacy own WHERE own.PharmacyID=o.PharmacyID AND own.UserID=@uid)) FOR JSON PATH
""";
}
