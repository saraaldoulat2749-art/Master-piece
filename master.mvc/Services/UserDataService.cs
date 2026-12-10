using System.Text.Json.Nodes;
using System.Text.Json;
using CarePlus.Mvc.Data;
using CarePlus.Mvc.Models;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
namespace CarePlus.Mvc.Services;

public sealed class UserDataService(CarePlusDbContext db, FinancialProjectionService financial,AppointmentsService appointments)
{
    public async Task<JsonObject> BootstrapAsync(int userId, CancellationToken token, bool admin = false)
    {
        var result = await ReadAsync(SnapshotSql, userId, token, admin) as JsonObject ?? new JsonObject();
        if (result["users"] is JsonArray users)
            foreach (var user in users.OfType<JsonObject>()) {
                if (user.Remove("profileDetails", out var details) && details is JsonObject fields)
                    foreach (var field in fields) user[field.Key] = field.Value?.DeepClone();
            }
        result["orders"] = userId > 0 ? await OrdersAsync(userId, token, admin) : new JsonArray();
        result["doctorProfiles"]=JsonSerializer.SerializeToNode((await appointments.SearchDoctorsAsync(null,null,token)).Select(d=>new {doctorId=d.DoctorID.ToString(),name=d.DoctorName,specialty=d.SpecialtyName,workplace=d.ClinicName,address=d.ClinicAddress,fee=d.ConsultationFee}));
        var products = await db.Products.AsNoTracking().Where(p => admin || p.IsActive).OrderByDescending(p => p.ProductId).ToListAsync(token);
        result["products"] = JsonSerializer.SerializeToNode(products.Select(StoreService.ProductRecord));
        result["categories"] = JsonSerializer.SerializeToNode(await db.Categories.AsNoTracking().OrderBy(c => c.CategoryName).Select(c => new {id = c.CategoryId.ToString(), name = c.CategoryName}).ToListAsync(token));
        var applications=await (from a in db.Set<ProfessionalApplication>().AsNoTracking() join r in db.Roles on a.RequestedRoleID equals r.RoleId where admin || a.UserID==userId select new {id=a.ApplicationID.ToString(),userId=a.UserID.ToString(),role=r.RoleName.ToLower(),status=a.Status,licenseNumber=a.LicenseNumber,licenseExpiry=a.LicenseExpiresAt,reviewReason=a.ReviewReason,university=a.UniversityName,graduationYear=a.GraduationYear,submittedAt=a.SubmittedAt}).ToListAsync(token);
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
            if(user?["role"]?.ToString().ToLowerInvariant()==application["role"]?.ToString()) {var renewal=application.DeepClone();if(renewal["status"]?.ToString()=="Pending Verification")renewal["status"]="Pending";renewals.Add(renewal);}
        }
        result["licenseRenewals"]=renewals;
        var own=result["users"]?.AsArray().FirstOrDefault(u=>u?["id"]?.ToString()==userId.ToString());
        var ownRole=own?["role"]?.ToString().ToLowerInvariant()??"customer";
        if(ownRole=="patient") ownRole="customer";
        if(result["notifications"] is JsonArray notifications) foreach(var notification in notifications.OfType<JsonObject>()) {
            notification["recipientRole"]=ownRole;
            notification["recipientId"]=userId.ToString();
            var title=notification["title"]?.ToString().ToLowerInvariant()??"";
            var category=title.Contains("appointment")?"appointment":title.Contains("pharmacy")?"pharmacy":title.Contains("store")?"store":title.Contains("care request")?"care":title.Contains("application")||title.Contains("professional")?"professional":"";
            notification["category"]=category;
            notification["link"]=ownRole switch {
                "admin" => "/Admin/index.html", "doctor" => "/Doctor/index.html", "nurse" => "/Nurse/index.html", "pharmacy" => "/Pharmacy/dashboard.html",
                _ => category is "pharmacy" or "store"?"/Profile/index.html?tab=orders":category=="appointment"?"/Profile/index.html?tab=appointments":category=="care"?"/Profile/index.html":"/shared/notifications.html"
            };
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
        CASE WHEN (u.UserID=@uid OR @admin=1) THEN u.Email END email,CASE WHEN (u.UserID=@uid OR @admin=1) THEN u.Phone END phone,
        CASE WHEN r.RoleName='Patient' THEN 'Customer' ELSE r.RoleName END role,
        CASE WHEN u.IsActive=1 THEN 'Active' ELSE 'Inactive' END status,CASE WHEN u.IsActive=1 THEN 'Active' ELSE 'Inactive' END accountStatus,COALESCE(a.Status,'Approved') approvalStatus,
        JSON_QUERY(CASE WHEN (u.UserID=@uid OR @admin=1) THEN up.Details END) profileDetails,
        CASE WHEN (u.UserID=@uid OR @admin=1) THEN addr.City END city,
        CASE WHEN u.UserID=@uid AND addr.City IS NOT NULL THEN CONCAT(addr.Area,', ',addr.Street,', ',addr.BuildingNumber) END address,
        CAST(d.DoctorID AS VARCHAR) doctorId,CAST(n.NurseID AS VARCHAR) nurseId,CAST(p.PharmacyID AS VARCHAR) pharmacyId,
        CONVERT(VARCHAR(10),a.LicenseExpiresAt,23) licenseExpiry
        FROM dbo.[User] u JOIN dbo.[Role] r ON r.RoleID=u.RoleID
        LEFT JOIN dbo.CarePlusUserProfile up ON up.UserID=u.UserID
        OUTER APPLY(SELECT TOP 1 City,Area,Street,BuildingNumber FROM dbo.Address WHERE UserID=u.UserID ORDER BY IsDefault DESC,AddressID DESC)addr
        LEFT JOIN dbo.DoctorProfile d ON d.UserID=u.UserID LEFT JOIN dbo.NurseProfile n ON n.UserID=u.UserID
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
      JSON_QUERY((SELECT CAST(p.PharmacyID AS VARCHAR) id,p.PharmacyName name,p.AddressText address,p.AddressText area,
        p.IsOpen [open],'Active' status,u.Phone phone,u.Email email,
        JSON_QUERY((SELECT CAST(pm.PharmacyMedicineID AS VARCHAR) id,m.MedicineName name,pm.UnitPrice price,
          SUM(b.QuantityAvailable) quantity,MIN(CONVERT(VARCHAR(10),b.ExpiresAt,23)) expiry,
          CAST(CASE WHEN pm.IsListed=1 AND SUM(CASE WHEN b.ExpiresAt>=CAST(SYSUTCDATETIME() AS DATE) THEN b.QuantityAvailable ELSE 0 END)>0 THEN 1 ELSE 0 END AS BIT) available,pm.IsListed listed FROM dbo.PharmacyMedicine pm JOIN dbo.Medicine m ON m.MedicineID=pm.MedicineID
          JOIN dbo.InventoryBatch b ON b.PharmacyMedicineID=pm.PharmacyMedicineID AND (b.ExpiresAt>=CAST(SYSUTCDATETIME() AS DATE) OR p.UserID=@uid OR @admin=1)
          WHERE pm.PharmacyID=p.PharmacyID AND (pm.IsListed=1 OR p.UserID=@uid OR @admin=1) AND m.IsActive=1
          GROUP BY pm.PharmacyMedicineID,m.MedicineName,pm.UnitPrice,pm.IsListed HAVING SUM(b.QuantityAvailable)>0 OR p.UserID=@uid OR @admin=1 FOR JSON PATH)) inventory
        FROM dbo.Pharmacy p JOIN dbo.[User] u ON u.UserID=p.UserID WHERE p.IsActive=1 AND u.IsActive=1 FOR JSON PATH)) pharmacies,
      JSON_QUERY((SELECT CAST(a.AppointmentID AS VARCHAR) id,CAST(a.PatientUserID AS VARCHAR) userId,
        CAST(a.PatientUserID AS VARCHAR) bookingUserId,CAST(a.DoctorID AS VARCHAR) doctorId,
        doctor.FullName doctor,patient.FullName patient,patient.Email email,patient.Phone phone,s.SpecialtyName specialty,d.ClinicAddress area,
        CONVERT(VARCHAR(10),a.StartsAt,23) date,CONVERT(VARCHAR(5),a.StartsAt,108) time,
        CASE WHEN a.Status='Pending' THEN 'Requested' ELSE a.Status END status,a.ConsultationFee consultationFee,a.DepositAmount depositAmount,
        a.ConsultationFee-a.DepositAmount remainingBalance,'Pending' paymentStatus,'user-booking' source,
        a.CreatedAt createdAt,a.PaymentDueAt paymentDueAt
        FROM dbo.Appointment a JOIN dbo.DoctorProfile d ON d.DoctorID=a.DoctorID
        JOIN dbo.[User] doctor ON doctor.UserID=d.UserID JOIN dbo.[User] patient ON patient.UserID=a.PatientUserID
        JOIN dbo.Specialty s ON s.SpecialtyID=d.SpecialtyID WHERE (a.PatientUserID=@uid OR @admin=1 OR EXISTS(SELECT 1 FROM dbo.DoctorProfile own WHERE own.DoctorID=a.DoctorID AND own.UserID=@uid)) FOR JSON PATH)) appointments,
      JSON_QUERY((SELECT CAST(c.CareRequestID AS VARCHAR) id,CAST(c.PatientUserID AS VARCHAR) userId,
        u.FullName client,u.Email email,u.Phone phone,c.ElderlyName elderlyName,c.VisitAddressSnapshot address,
        s.ServiceName service,CONVERT(VARCHAR(10),c.PreferredStartAt,23) date,CONVERT(VARCHAR(5),c.PreferredStartAt,108) time,
        c.DurationHours duration,c.QuotedTotal totalPrice,c.Status status,CAST(c.PreferredNurseID AS VARCHAR) assignedNurseId,
        'Unpaid' paymentStatus,c.CreatedAt createdAt,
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
          o.TotalAmount total,o.Status status,o.DeliveryStatus deliveryStatus,o.DeliveryAddressSnapshot deliveryAddress,
           'store-checkout' source,'Pending' paymentStatus,o.CreatedAt placedAt,o.CreatedAt createdAt,
          JSON_QUERY((SELECT p.ProductName name,i.Quantity quantity,i.UnitPriceAtOrder price
            FROM dbo.StoreOrderItem i JOIN dbo.Product p ON p.ProductID=i.ProductID WHERE i.StoreOrderID=o.StoreOrderID FOR JSON PATH)) items
          FROM dbo.StoreOrder o WHERE (o.PatientUserID=@uid OR @admin=1) FOR JSON PATH
""";
    private const string PharmacyOrdersSql = """
SELECT CAST(o.PharmacyOrderID AS VARCHAR) numericId,CONCAT('p-',o.PharmacyOrderID) id,
          CONCAT('CP-',UPPER('p'),'-',o.PharmacyOrderID) reference,CAST(o.PatientUserID AS VARCHAR) userId,
          o.TotalAmount total,o.Status status,o.DeliveryStatus deliveryStatus,o.DeliveryAddressSnapshot deliveryAddress,
          CAST(o.PharmacyID AS VARCHAR) pharmacyId,(SELECT PharmacyName FROM dbo.Pharmacy WHERE PharmacyID=o.PharmacyID) pharmacyName, 'pharmacy-order' source,'Pending' paymentStatus,o.CreatedAt placedAt,o.CreatedAt createdAt,
          JSON_QUERY((SELECT p.MedicineName name,i.Quantity quantity,i.UnitPriceAtOrder price
            FROM dbo.PharmacyOrderItem i JOIN dbo.PharmacyMedicine pm ON pm.PharmacyMedicineID=i.PharmacyMedicineID JOIN dbo.Medicine p ON p.MedicineID=pm.MedicineID WHERE i.PharmacyOrderID=o.PharmacyOrderID FOR JSON PATH)) items
          FROM dbo.PharmacyOrder o WHERE (o.PatientUserID=@uid OR @admin=1 OR EXISTS(SELECT 1 FROM dbo.Pharmacy own WHERE own.PharmacyID=o.PharmacyID AND own.UserID=@uid)) FOR JSON PATH
""";
}
